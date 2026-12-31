// Turns the source models in assets-src/models into the files the game loads
// from public/models, and assets-src/images into public/images. Never edit those
// outputs by hand: change the source or the settings
// below, then run `pnpm optimize` in this folder. Name one or more files to
// rebuild only those, such as `pnpm optimize maze/maze.glb sky.png`. Without
// names, outputs that no longer have a source are deleted as well.
import fs from "node:fs/promises";
import path from "node:path";
import { NodeIO, Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  draco,
  listTextureSlots,
  mergeDocuments,
  prune,
  simplifyPrimitive,
  unpartition,
  weldPrimitive,
} from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const SOURCE = path.resolve(import.meta.dirname, "../assets-src/models");
const OUTPUT = path.resolve(import.meta.dirname, "../public/models");

// color: longest side of colour textures. detail: same for normal, roughness
// and similar maps, where lower resolution is hard to notice.
const DEFAULTS = { color: 1024, detail: 512 };

const SETTINGS = {
  "corridor/corridor.glb": {
    detail: 1024,
    // src/world/corridor-looks.ts replaces these colours at runtime
    dropColorTextures: true,
  },
  // Merging the 290 hedge meshes was measured and is slower: three.js can then
  // no longer skip the ones that are off screen.
  "maze/maze.glb": { color: 1254 },
  "maze/overlook-hotel.glb": { color: 4096 },
  "token-room/stains.glb": { color: 2048 },
  // Seen up close, and its scratches are fine lines
  "room-key.glb": { detail: 1024 },
  "lamp-chandelier.glb": {
    triangles: { "*": 12000 },
    // One mesh with one material, so its pale glass is told from the dark metal
    // by brightness. src/world/lamp.ts finds the glass by the material's name.
    glowMask: { material: "Material_0", rename: "lamp_glass", from: 140, to: 185 },
  },
  "token-room/old-table.glb": { triangles: { "*": 5000 } },
  "token-room/vintage-lamp.glb": { triangles: { "*": 5000 } },
  "statue-room/room.glb": {
    triangles: { "Floor lamp model": 8000 },
  },
  "token-room/room.glb": {
    triangles: {
      // Branches on the floor. Stored as loose triangles, so rebuild normals.
      "Object_10.001": 5000,
      Object_17: 5000,
      Object_30: 5000,
      Object_41: 5000,
      Object_7: 5000,
      candle_candlewax_tex_0: 5000,
      chamberstick_Low_chamberstick_tex_0: 7000,
      Chair_Chair_0: 9000,
      body_mat_a_0: 9000,
    },
    rebuildNormals: ["Object_10.001", "Object_17", "Object_30", "Object_41"],
  },
};

// The statue pieces embed identical textures, so they ship as one file.
// Pieces are picked by name, with the second argument of assets.model().
const MERGED = {
  "statue-room/statue.glb": {
    parts: ["statue-head", "statue-torso", "statue-legs", "statue-bottom"],
    settings: {
      color: 2048,
      detail: 1024,
      triangles: {
        "statue-head-mesh": 12000,
        "statue-torso-mesh": 13000,
        "statue-legs-mesh": 5000,
        "statue-bottom-mesh": 6000,
      },
    },
  },
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "draco3d.decoder": await draco3d.createDecoderModule(),
  "draco3d.encoder": await draco3d.createEncoderModule(),
});
await MeshoptSimplifier.ready;

// The branches are split into thousands of small texture patches, which the
// simplifier normally refuses to merge across.
const seamlessSimplifier = {
  ...MeshoptSimplifier,
  simplify: (indices, positions, stride, target, error, flags = []) =>
    MeshoptSimplifier.simplify(indices, positions, stride, target, error, [
      ...flags,
      "Permissive",
    ]),
};

const triangleCount = (prim) =>
  (prim.getIndices() ?? prim.getAttribute("POSITION")).getCount() / 3;

function rebuildNormals(document, prim) {
  const position = prim.getAttribute("POSITION");
  const indices = prim.getIndices().getArray();
  const count = position.getCount();

  // Add up face normals per position, so that UV seams stay smooth
  const sums = new Map();
  const keys = [];
  for (let i = 0; i < count; i++) {
    keys[i] = position
      .getElement(i, [])
      .map((v) => v.toFixed(5))
      .join();
    if (!sums.has(keys[i])) sums.set(keys[i], [0, 0, 0]);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => position.getElement(indices[i + k], []));
    const u = b.map((v, k) => v - a[k]);
    const w = c.map((v, k) => v - a[k]);
    const face = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    for (let k = 0; k < 3; k++) {
      const sum = sums.get(keys[indices[i + k]]);
      face.forEach((v, axis) => (sum[axis] += v));
    }
  }

  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const sum = sums.get(keys[i]);
    const length = Math.hypot(...sum) || 1;
    sum.forEach((v, axis) => (normals[i * 3 + axis] = v / length));
  }
  prim.setAttribute(
    "NORMAL",
    document
      .createAccessor()
      .setType("VEC3")
      .setArray(normals)
      .setBuffer(position.getBuffer()),
  );
}

function reduceTriangles(document, settings) {
  for (const node of document.getRoot().listNodes()) {
    const target = settings.triangles[node.getName()] ?? settings.triangles["*"];
    if (!target || !node.getMesh()) continue;

    for (const prim of node.getMesh().listPrimitives()) {
      const before = triangleCount(prim);
      if (before <= target) continue;
      const rebuild = settings.rebuildNormals?.includes(node.getName());
      if (rebuild) {
        prim.setAttribute("NORMAL", null);
        prim.setAttribute("TANGENT", null);
      }
      weldPrimitive(prim);
      simplifyPrimitive(prim, {
        simplifier: rebuild ? seamlessSimplifier : MeshoptSimplifier,
        ratio: target / before,
        error: 0.02,
      });
      if (rebuild) rebuildNormals(document, prim);
      console.log(
        `    ${node.getName()}: ${before | 0} -> ${triangleCount(prim) | 0} triangles`,
      );
    }
  }
}

function removeTransmission(document) {
  // Real glass makes three.js draw the whole scene twice. These materials are
  // see-through (alpha blended) without it.
  for (const material of document.getRoot().listMaterials()) {
    material.setExtension("KHR_materials_transmission", null);
  }
}

/** Let only the light parts of a material's texture glow. */
async function addGlowMask(document, { material: name, rename, from, to }) {
  const material = document
    .getRoot()
    .listMaterials()
    .find((candidate) => candidate.getName() === name);
  const image = await sharp(material.getBaseColorTexture().getImage())
    .greyscale()
    .linear(255 / (to - from), (-255 * from) / (to - from))
    .png()
    .toBuffer();
  const mask = document.createTexture("glow").setImage(image).setMimeType("image/png");
  material.setName(rename).setEmissiveTexture(mask).setEmissiveFactor([1, 1, 1]);
}

async function shrinkTextures(document, { color, detail }) {
  await Promise.all(
    document
      .getRoot()
      .listTextures()
      .map(async (texture) => {
        const slots = listTextureSlots(texture);
        const isColor = slots.some((slot) => /baseColor|emissive/.test(slot));
        const limit = isColor ? color : detail;
        const [width, height] = texture.getSize();
        const fits = Math.max(width, height) <= limit;
        if (fits && texture.getMimeType() === "image/webp") return;

        const image = await sharp(texture.getImage())
          .resize(limit, limit, { fit: "inside", withoutEnlargement: true })
          .webp({ quality: isColor ? 85 : 90, effort: 5 })
          .toBuffer();
        texture.setImage(image).setMimeType("image/webp").setURI("");
      }),
  );
  const { EXTTextureWebP } = await import("@gltf-transform/extensions");
  document.createExtension(EXTTextureWebP).setRequired(true);
}

async function optimize(document, output, overrides = {}) {
  const settings = { ...DEFAULTS, ...overrides };
  removeTransmission(document);
  if (settings.dropColorTextures) {
    for (const material of document.getRoot().listMaterials()) {
      material.setBaseColorTexture(null);
    }
  }
  if (settings.triangles) reduceTriangles(document, settings);
  if (settings.glowMask) await addGlowMask(document, settings.glowMask);

  await document.transform(dedup());
  // keepAttributes: some textures are only added at runtime and need the UVs
  await document.transform(prune({ keepAttributes: true }), unpartition());
  await shrinkTextures(document, settings);

  const triangles = document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((sum, prim) => sum + triangleCount(prim), 0);
  if (triangles > 2000) {
    await document.transform(
      draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }),
    );
  }

  const target = path.join(OUTPUT, output);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await io.write(target, document);
  return (await fs.stat(target)).size;
}

const report = (name, before, after) =>
  console.log(
    `${name}: ${(before / 1e6).toFixed(2)} -> ${(after / 1e6).toFixed(2)} MB`,
  );
const sizeOf = async (file) => (await fs.stat(path.join(SOURCE, file))).size;

const mergedSources = new Set(
  Object.entries(MERGED).flatMap(([output, { parts }]) =>
    parts.map((part) => `${path.posix.dirname(output)}/${part}.glb`),
  ),
);

const IMAGES = path.resolve(import.meta.dirname, "../assets-src/images");
const IMAGE_OUTPUT = path.resolve(import.meta.dirname, "../public/images");

const list = async (folder) =>
  (await fs.readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((file) => file.replaceAll("\\", "/"));
const files = (await list(SOURCE)).filter((file) => file.endsWith(".glb"));
const images = await list(IMAGES);
const imageOutput = (file) =>
  path.posix.join(path.posix.dirname(file), `${path.parse(file).name}.webp`);

const requested = process.argv.slice(2).map((file) => file.replaceAll("\\", "/"));
const known = new Set([...files, ...images, ...Object.keys(MERGED)]);
const unknown = requested.filter((file) => !known.has(file));
if (unknown.length > 0) {
  console.error(`Not in assets-src/models or assets-src/images: ${unknown.join(", ")}`);
  process.exit(1);
}
const isWanted = (...names) =>
  requested.length === 0 || names.some((name) => requested.includes(name));

// Before building: on Windows and macOS, a file renamed only in letter case would
// otherwise be written under its old name, and then be deleted as a leftover
if (requested.length === 0) {
  await removeLeftovers(OUTPUT, [
    ...files.filter((file) => !mergedSources.has(file)),
    ...Object.keys(MERGED),
  ]);
  await removeLeftovers(IMAGE_OUTPUT, images.map(imageOutput));
}

for (const file of files) {
  if (mergedSources.has(file) || !isWanted(file)) continue;
  const document = await io.read(path.join(SOURCE, file));
  report(file, await sizeOf(file), await optimize(document, file, SETTINGS[file]));
}

for (const [output, { parts, settings }] of Object.entries(MERGED)) {
  const partFiles = parts.map((part) => `${path.posix.dirname(output)}/${part}.glb`);
  if (!isWanted(output, ...partFiles)) continue;
  const document = new Document();
  const scene = document.createScene();
  let before = 0;
  for (const [index, file] of partFiles.entries()) {
    before += await sizeOf(file);
    const source = await io.read(path.join(SOURCE, file));
    const sourceScene = source.getRoot().listScenes()[0];
    const copies = mergeDocuments(document, source);
    const group = document.createNode(parts[index]);
    const copiedScene = copies.get(sourceScene);
    for (const child of copiedScene.listChildren()) group.addChild(child);
    copiedScene.dispose();
    scene.addChild(group);
  }
  document.getRoot().setDefaultScene(scene);
  report(output, before, await optimize(document, output, settings));
}

for (const file of images) {
  if (!isWanted(file)) continue;
  const target = path.join(IMAGE_OUTPUT, imageOutput(file));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await sharp(path.join(IMAGES, file)).webp({ quality: 88, effort: 5 }).toFile(target);
  const [before, after] = await Promise.all(
    [path.join(IMAGES, file), target].map((f) => fs.stat(f)),
  );
  report(file, before.size, after.size);
}

/** Delete outputs whose source was removed or renamed. */
async function removeLeftovers(folder, expected) {
  await fs.mkdir(folder, { recursive: true });
  for (const file of await list(folder)) {
    if (expected.includes(file)) continue;
    await fs.rm(path.join(folder, file));
    console.log(`${file}: deleted, it has no source any more`);
  }
}
