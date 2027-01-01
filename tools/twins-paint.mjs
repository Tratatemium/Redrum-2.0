// Repairs the picture on the twins: skin had been painted on their hair and hair
// on their skin, and seams cut through their lips. Reads the untouched model in
// assets-src/twins-original and writes assets-src/models/corridor/twins.glb. Run
// it with `node twins-paint.mjs`, then `pnpm optimize corridor/twins.glb`.
//
// Each repair looks at a head from one side, paints in that view, and puts the
// result back on the model. Positions are in centimetres: across from the middle
// of that twin, and up from the floor.
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

const ASSETS = path.resolve(import.meta.dirname, "../assets-src");
const SOURCE = path.join(ASSETS, "twins-original/twins.glb");
const TARGET = path.join(ASSETS, "models/corridor/twins.glb");

/** The middle of each twin. Left and right are as the player sees them. */
const LEFT = -19;
const RIGHT = 19;
/** Towards the sides of their faces, in radians. */
const SIDE = 0.75;

/** Where the hair steps forward from the face at the temple, from top to bottom. */
const LEFT_TEMPLE = [[2, 121], [1.9, 120], [1.6, 117], [1.55, 115], [1.45, 113], [1.1, 111.8]]; // prettier-ignore
const RIGHT_TEMPLE = [[-2.1, 121], [-2, 120], [-1.75, 117], [-1.6, 115], [-1.45, 113.5], [-1, 112]]; // prettier-ignore

/**
 * area: what to paint. copy: take it from this far away. mirror: take it from the
 * other side of this line instead, moved by `copy`, and from twin `of`. skin: fill
 * it smoothly with the skin found in this area. edge: darken it towards this line.
 */
const REPAIRS = [
  // Pale streaks and gaps in the fringes
  { twin: LEFT, yaw: 0, area: box(-3.7, 121.5, -1.7, 126.2), copy: [-2, 0.1] },
  { twin: LEFT, yaw: 0, area: box(-1.9, 121.5, 1.2, 124.2), copy: [3, -0.5] },
  { twin: RIGHT, yaw: 0, area: box(1.7, 121.6, 3.7, 126.8), copy: [2, 0] },
  { twin: RIGHT, yaw: 0, area: box(-1.4, 121.3, 1.8, 123.6), copy: [-2.6, -0.5] },
  // Specks of skin and dress in the hair
  { twin: LEFT, yaw: -SIDE, area: box(-4.6, 117.5, -2.6, 120.6), copy: [-2.4, 0] },
  { twin: LEFT, yaw: 0, area: box(-16, 114.5, -14, 116.5), copy: [2.2, 0.5] },
  { twin: RIGHT, yaw: SIDE, area: box(5, 114, 8.6, 116), copy: [0, 2.4] },
  { twin: RIGHT, yaw: -SIDE, area: box(-4.8, 112.8, -2.8, 114.4), copy: [0, 2] },
  // Hair smeared over the temples, and skin on the hair beside them
  {
    twin: LEFT,
    yaw: SIDE,
    area: [...LEFT_TEMPLE.slice(1), [-0.6, 111.8], [-0.9, 120.1]],
    skin: box(-2.6, 112.5, -0.9, 118.2),
    edge: LEFT_TEMPLE,
  },
  {
    twin: LEFT,
    yaw: SIDE,
    area: [...LEFT_TEMPLE, [2.6, 111.8], [3, 121]],
    copy: [1.6, 0],
  },
  {
    twin: RIGHT,
    yaw: -SIDE,
    area: [...RIGHT_TEMPLE.slice(1), [0.6, 112], [0.4, 120]],
    skin: box(0.3, 112.5, 2, 118),
    edge: RIGHT_TEMPLE,
  },
  {
    twin: RIGHT,
    yaw: -SIDE,
    area: [...RIGHT_TEMPLE, [-2.4, 112], [-3.1, 121]],
    copy: [-1.6, 0],
  },
  // Half of the left twin's mouth is whole. It makes the other half, and her sister's.
  { twin: LEFT, yaw: 0, area: box(-1.2, 111.7, 2, 115), mirror: -1.2, copy: [0, 0] },
  {
    twin: RIGHT,
    yaw: 0,
    area: box(-1.9, 111.9, 4, 115),
    mirror: 0,
    copy: [-0.15, 0.15],
    of: LEFT,
  },
  // A seam across the cheek
  {
    twin: RIGHT,
    yaw: -SIDE,
    area: box(1.1, 112.3, 4.2, 115.5),
    skin: box(0.3, 112.5, 3.4, 118),
  },
];

/** How far paint fades into what is around it, in cm. */
const FEATHER = 0.3;
/** Pixels per cm in the views. */
const DETAIL = 60;

function box(left, bottom, right, top) {
  return [[left, bottom], [right, bottom], [right, top], [left, top]]; // prettier-ignore
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SOURCE);
const primitive = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const texture = primitive.getMaterial().getBaseColorTexture();
const { data: pixels, info } = await sharp(texture.getImage())
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const SIZE = info.width;
const positions = primitive.getAttribute("POSITION").getArray();
const uvs = primitive.getAttribute("TEXCOORD_0").getArray();
const indices = primitive.getIndices().getArray();

/** The model's triangles, in cm and in pixels of the picture. */
const triangles = [];
for (let i = 0; i < indices.length; i += 3) {
  const corners = [...indices.slice(i, i + 3)];
  const points = corners.map((c) =>
    [...positions.slice(c * 3, c * 3 + 3)].map((v) => v * 100),
  );
  const on = corners.map((c) => [uvs[c * 2] * SIZE, uvs[c * 2 + 1] * SIZE]);
  triangles.push({ points, on, head: Math.max(...points.map((p) => p[1])) > 108 });
}

/** Calls `visit(x, y, weights, inside)` for each pixel of a triangle and `margin` around it. */
function rasterise([a, b, c], width, height, margin, visit) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (Math.abs(area) < 1e-9) return;
  const sides = [
    [b, c],
    [c, a],
    [a, b],
  ].map(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1]) / Math.abs(area));
  const xs = [a[0], b[0], c[0]];
  const ys = [a[1], b[1], c[1]];
  const x1 = Math.min(width - 1, Math.ceil(Math.max(...xs) + margin));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys) + margin));
  for (let y = Math.max(0, Math.floor(Math.min(...ys) - margin)); y <= y1; y++) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs) - margin)); x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const wb = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
      const wc = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
      const weights = [1 - wb - wc, wb, wc];
      if (weights.some((w, i) => w < -margin * sides[i])) continue;
      visit(x, y, weights, Math.min(...weights) >= -1e-6);
    }
  }
}

const blend = (values, weights) =>
  values[0].map((_, i) => values.reduce((sum, v, k) => sum + v[i] * weights[k], 0));

/** Which triangle each pixel of the picture belongs to, with a margin for the mipmaps. */
const owner = new Int32Array(SIZE * SIZE).fill(-1);
// One pixel at a time, or patches would paint over the margins of their neighbours
for (const margin of [0, 1, 2, 3, 4]) {
  const before = owner.slice();
  triangles.forEach(({ on }, index) => {
    rasterise(on, SIZE, SIZE, margin, (x, y, _, inside) => {
      if (before[y * SIZE + x] < 0 && (inside || margin)) owner[y * SIZE + x] = index;
    });
  });
}

function sample(image, width, height, x, y) {
  x = Math.min(width - 1.001, Math.max(0, x - 0.5));
  y = Math.min(height - 1.001, Math.max(0, y - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  return [0, 1, 2].map((c) => {
    const at = (i, j) => image[((y0 + j) * width + x0 + i) * 3 + c];
    const top = at(0, 0) + (at(1, 0) - at(0, 0)) * (x - x0);
    return top + (at(0, 1) + (at(1, 1) - at(0, 1)) * (x - x0) - top) * (y - y0);
  });
}

const WIDE = 40 * DETAIL;
const HIGH = 28 * DETAIL;

/** Draw a head from one side, as a picture with depth. */
function look(twin, yaw) {
  const project = ([x, y, z]) => [
    (Math.sin(yaw) * x + Math.cos(yaw) * (z - twin) + 20) * DETAIL,
    (134 - y) * DETAIL,
    -Math.cos(yaw) * x + Math.sin(yaw) * (z - twin),
  ];
  const image = new Float32Array(WIDE * HIGH * 3);
  const depth = new Float32Array(WIDE * HIGH).fill(-Infinity);
  for (const { points, on, head } of triangles) {
    if (!head || points[0][2] * twin < 0) continue; // or her sister
    const seen = points.map(project);
    rasterise(seen, WIDE, HIGH, 0, (x, y, weights) => {
      const [, , near] = blend(seen, weights);
      const i = y * WIDE + x;
      if (near <= depth[i]) return;
      depth[i] = near;
      image.set(sample(pixels, SIZE, SIZE, ...blend(on, weights)), i * 3);
    });
  }
  const at = (u, v) => sample(image, WIDE, HIGH, (u + 20) * DETAIL, (134 - v) * DETAIL);
  return { project, depth, at };
}

function toSegment([px, py], [ax, ay], [bx, by]) {
  const t =
    ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
  const s = Math.min(1, Math.max(0, t));
  return Math.hypot(px - ax - s * (bx - ax), py - ay - s * (by - ay));
}

function toLine(point, line) {
  return Math.min(...line.slice(1).map((end, i) => toSegment(point, line[i], end)));
}

/** How far inside an outline a point is, or 0 outside it. */
function depthIn(outline, [x, y]) {
  let inside = false;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax))
      inside = !inside;
  });
  return inside ? toLine([x, y], [...outline, outline[0]]) : 0;
}

/** The skin found in an area, as points with a colour. */
function findSkin(view, area) {
  const found = [];
  for (let v = 111; v < 121; v += 0.25) {
    for (let u = -6; u < 6; u += 0.25) {
      if (depthIn(area, [u, v]) <= 0) continue;
      const colour = view.at(u, v);
      if (colour[0] > 190 && colour[1] > 130) found.push({ u, v, colour });
    }
  }
  return found;
}

function fillSkin(found, [u, v]) {
  const sum = [0, 0, 0];
  let total = 0;
  for (const point of found) {
    const weight = 1 / ((point.u - u) ** 2 + (point.v - v) ** 2 + 0.05) ** 1.5;
    total += weight;
    point.colour.forEach((c, i) => (sum[i] += c * weight));
  }
  return sum.map((c) => c / total);
}

for (const { twin, yaw, area, copy, mirror, of = twin, skin, edge } of REPAIRS) {
  const view = look(twin, yaw);
  const from = of === twin ? view : look(of, yaw);
  const found = skin && findSkin(view, skin);
  let painted = 0;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] < 0) continue;
    const { points, on, head } = triangles[owner[i]];
    if (!head || points[0][2] * twin < 0) continue;
    const [a, b, c] = on;
    const px = (i % SIZE) + 0.5;
    const py = Math.floor(i / SIZE) + 0.5;
    const size = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    const wb = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / size;
    const wc = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / size;
    const [x, y, near] = view.project(blend(points, [1 - wb - wc, wb, wc]));
    const u = x / DETAIL - 20;
    const v = 134 - y / DETAIL;
    const inside = depthIn(area, [u, v]);
    if (inside <= 0) continue;
    // Only what is visible from there, and not the back of the head
    if (near < view.depth[Math.floor(y) * WIDE + Math.floor(x)] - 0.5) continue;

    const toEdge = edge ? toLine([u, v], edge) : Infinity;
    // Paint ends sharply at the temple, where the hair begins, and softly elsewhere
    const sharp = edge && toEdge <= inside + 0.01;
    const weight = sharp ? 1 : Math.min(1, inside / FEATHER);
    let colour;
    if (found) {
      const shade = 1 - 0.4 * Math.exp(-toEdge / 0.25);
      colour = fillSkin(found, [u, v]).map(
        (value, k) => value * shade ** (1 + k * 0.25),
      );
    } else {
      const source = mirror === undefined ? u : 2 * mirror - u;
      colour = from.at(source + copy[0], v + copy[1]);
    }
    colour.forEach((value, k) => {
      pixels[i * 3 + k] += Math.round((value - pixels[i * 3 + k]) * weight);
    });
    painted++;
  }
  console.log(`${twin === LEFT ? "left" : "right"} twin: painted ${painted} pixels`);
}

texture.setImage(
  await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
    .toBuffer(),
);
fs.writeFileSync(TARGET, await io.writeBinary(doc));
