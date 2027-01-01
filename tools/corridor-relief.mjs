// Works out the relief of the corridor's walls and ceiling from their pictures
// in public/materials/corridor, and writes it as normal maps to
// assets-src/images/corridor/relief. Run `node corridor-relief.mjs`, then
// `pnpm optimize` with the names it prints. Dark lines and torn patches lie
// deep, pale ice lies high. Wide shadows and stains are left flat.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const here = (file) => path.resolve(import.meta.dirname, file);
const SOURCE = here("../public/materials/corridor");
const OUTPUT = here("../assets-src/images/corridor/relief");

// How steep small and medium shapes are. Grain is the surface itself. `rest` is
// for the ceiling: only its straight frames are deep, and this much is left of
// everything between them, which would look lumpy.
const SETTINGS = {
  "wall-normal": { small: 1.2, medium: 2.5, grain: 0.1 },
  "wall-decayed": { small: 0.45, medium: 1.3, grain: 0.1 },
  "wall-frosted": { small: 0.5, medium: 1.1, grain: 0.1 },
  "ceiling-normal": { small: 1.2, medium: 2.8, grain: 0, rest: 0.06 },
  "ceiling-decayed": { small: 0.45, medium: 1.5, grain: 0, rest: 0.12 },
  "ceiling-frosted": { small: 0.6, medium: 1.9, grain: 0, rest: 0.08 },
};

/** How deep the frames between the ceiling's panels are. */
const GROOVES = 0.55;

/** How much a place belongs to a frame. There are four panels each way. */
function frame(place, size) {
  const panels = (place / size) * 4;
  const distance = Math.abs(panels - Math.round(panels)) / 4;
  return Math.min(Math.max((0.045 - distance) / 0.012, 0), 1);
}

/** Only the frames between the ceiling's panels, smoothed along their length. */
function frames(shape, width, height) {
  const REACH = 32;
  const lines = new Float32Array(shape.length);
  const follow = (start, step, count, strength) => {
    if (strength === 0) return;
    const at = (k) => shape[start + Math.min(Math.max(k, 0), count - 1) * step];
    let sum = 0;
    for (let k = -REACH; k <= REACH; k++) sum += at(k);
    for (let k = 0; k < count; k++) {
      lines[start + k * step] += (strength * sum) / (2 * REACH + 1);
      sum += at(k + REACH + 1) - at(k - REACH);
    }
  };
  for (let y = 0; y < height; y++) follow(y * width, 1, width, frame(y, height));
  for (let x = 0; x < width; x++) follow(x, width, height, frame(x, width));
  return lines;
}

async function relief(name, { small, medium, grain, rest = 1 }) {
  const picture = sharp(path.join(SOURCE, `${name}.jpg`)).greyscale();
  const { width, height } = await picture.metadata();
  // 16 bits, because steps between shades would show as terraces
  const blurred = async (radius) => {
    const { data } = await picture
      .clone()
      .toColourspace("grey16")
      .blur(radius)
      .raw({ depth: "ushort" })
      .toBuffer({ resolveWithObject: true });
    const values = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
    if (values.length !== width * height) throw new Error(`${name}: not one channel`);
    return values;
  };
  const [raw, fine, middle, wide] = await Promise.all([0.6, 1.8, 4, 16].map(blurred));
  let shape = Float32Array.from(
    fine,
    (value, i) =>
      (grain * small * (raw[i] - value) +
        small * (value - middle[i]) +
        medium * (middle[i] - wide[i])) /
      65535,
  );

  if (rest < 1) {
    const lines = frames(shape, width, height);
    shape = shape.map((value, i) => GROOVES * lines[i] + rest * value);
  }

  const at = (x, y) =>
    shape[
      Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)
    ];
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 6;
      const length = Math.hypot(dx, dy, 1);
      const normal = [-dx / length, dy / length, 1 / length];
      const i = (y * width + x) * 3;
      normal.forEach((v, k) => (pixels[i + k] = Math.round((v * 0.5 + 0.5) * 255)));
    }
  }
  const file = path.join(OUTPUT, `${name}.png`);
  await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(file);
}

await fs.mkdir(OUTPUT, { recursive: true });
await Promise.all(Object.entries(SETTINGS).map((entry) => relief(...entry)));
const names = Object.keys(SETTINGS).map((name) => `corridor/relief/${name}.png`);
console.log(names.join(" "));
