// Makes assets-src/images/corridor/brass-wear.png, the wear on the corridor's
// brass. Run `node brass-wear.mjs`, then `pnpm optimize corridor/brass-wear.png`.
// src/world/brass.ts turns it into metal, patina and ice. Green is
// scratches, because WebP keeps that the sharpest, red is large blotches and
// blue is fine spots. It repeats.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SIZE = 1024;
const output = path.resolve(
  import.meta.dirname,
  "../assets-src/images/corridor/brass-wear.png",
);

let seed = 11;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const wrap = (value, size) => ((value % size) + size) % size;

/** Smooth noise that repeats, with `cells` bumps along each side. */
function noise(cells) {
  const grid = Float32Array.from({ length: cells * cells }, random);
  const ease = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [ease(u - i), ease(v - j)];
    const at = (p, q) => grid[wrap(q, cells) * cells + wrap(p, cells)];
    return (
      (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
      (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    );
  };
}
/** Layers of noise, each finer and fainter. */
function layers(cells, count) {
  const all = Array.from({ length: count }, (_, i) => noise(cells * 2 ** i));
  const total = 2 - 2 ** (1 - count);
  return (x, y) => all.reduce((sum, n, i) => sum + n(x, y) / 2 ** i, 0) / total;
}

/** Scratches: many faint ones from polishing, and a few deep ones. */
function scratches() {
  const lines = [];
  const add = (count, length, width, strength) => {
    for (let i = 0; i < count; i++) {
      const [x, y] = [random() * SIZE, random() * SIZE];
      // Mostly sideways, the way a cloth goes
      const angle = (random() - 0.5) * (random() < 0.7 ? 1.1 : Math.PI);
      const long = length * (0.3 + random());
      const [dx, dy] = [Math.cos(angle) * long, Math.sin(angle) * long];
      const bend = (random() - 0.5) * long * 0.25;
      const opacity = (strength * (0.35 + 0.65 * random())).toFixed(2);
      const thick = (width * (0.6 + 0.8 * random())).toFixed(2);
      for (const ox of [-SIZE, 0, SIZE]) {
        for (const oy of [-SIZE, 0, SIZE]) {
          lines.push(
            `<path d="M${x + ox} ${y + oy}q${dx / 2 - bend} ${dy / 2 + bend} ${dx} ${dy}" stroke-width="${thick}" opacity="${opacity}"/>`,
          );
        }
      }
    }
  };
  add(150, 210, 2.6, 0.4);
  add(30, 280, 4.2, 0.9);
  add(8, 170, 6.5, 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="100%" height="100%"/><g fill="none" stroke="#fff" stroke-linecap="round">${lines.join("")}</g></svg>`;
}

const lines = await sharp(Buffer.from(scratches()))
  .removeAlpha()
  .toColourspace("b-w")
  .raw()
  .toBuffer();
if (lines.length !== SIZE * SIZE) throw new Error("expected one value per pixel");
const [blotches, spots, rub] = [layers(5, 5), layers(28, 4), noise(14)];
const pixels = Buffer.alloc(SIZE * SIZE * 3);
/** Spread out values that lie mostly around the middle. */
const spread = (value, by) => Math.min(Math.max(0.5 + (value - 0.5) * by, 0), 1);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    // Scratches fade in and out
    pixels[i * 3 + 1] = lines[i] * (0.35 + 0.65 * rub(x, y));
    pixels[i * 3] = spread(blotches(x, y), 2) * 255;
    pixels[i * 3 + 2] = spread(spots(x, y), 1.9) * 255;
  }
}
await fs.mkdir(path.dirname(output), { recursive: true });
await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
  .png()
  .toFile(output);
