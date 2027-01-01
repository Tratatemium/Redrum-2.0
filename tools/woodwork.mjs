// Draws the wood of the corridor's cornice and baseboard, without colour: red is the grain,
// green is blotches, and blue is fine speckle for chips and ice. It shows 3 m of
// wood by about 17 cm, and repeats. Run `node woodwork.mjs`, then
// `pnpm optimize corridor/woodwork.png`.
import path from "node:path";
import sharp from "sharp";

const WIDTH = 2048;
const HEIGHT = 128;
const OUTPUT = path.resolve(
  import.meta.dirname,
  "../assets-src/images/corridor/woodwork.png",
);

const random = (x, y, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 69069);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const wrap = (value, count) => ((value % count) + count) % count;
const ease = (t) => t * t * (3 - 2 * t);

/** Smooth noise from 0 to 1, with so many cells along and across the picture. */
function noise(u, v, along, across, seed) {
  const x = u * along;
  const y = v * across;
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [tx, ty] = [ease(x - x0), ease(y - y0)];
  const at = (i, j) => random(wrap(x0 + i, along), wrap(y0 + j, across), seed);
  const top = at(0, 0) * (1 - tx) + at(1, 0) * tx;
  const bottom = at(0, 1) * (1 - tx) + at(1, 1) * tx;
  return top * (1 - ty) + bottom * ty;
}
const step = (from, to, value) =>
  ease(Math.min(Math.max((value - from) / (to - from), 0), 1));

const pixels = Buffer.alloc(WIDTH * HEIGHT * 3);
for (let j = 0; j < HEIGHT; j++) {
  for (let i = 0; i < WIDTH; i++) {
    const [u, v] = [i / WIDTH, j / HEIGHT];
    // The grain wanders a little, like in a real board
    const bent =
      v + 0.1 * (noise(u, v, 7, 2, 1) - 0.5) + 0.03 * (noise(u, v, 23, 4, 2) - 0.5);
    const rings =
      0.5 + 0.5 * Math.sin(2 * Math.PI * (bent * 7 + 1.6 * noise(u, v, 5, 3, 3)));
    const streaks = noise(u, bent, 26, 32, 4);
    const fibres = noise(u, bent, 110, 64, 5);
    const pores = step(0.72, 0.9, noise(u, bent, 190, 64, 6));
    const grain = 0.22 + 0.24 * rings + 0.32 * streaks + 0.26 * fibres - 0.3 * pores;

    const blotches =
      0.5 * noise(u, v, 9, 1, 7) +
      0.3 * noise(u, v, 31, 3, 8) +
      0.2 * noise(u, v, 97, 7, 9);
    const speckle = 0.6 * noise(u, v, 400, 26, 10) + 0.4 * noise(u, v, 900, 58, 11);

    [grain, blotches, speckle].forEach((value, k) => {
      pixels[(j * WIDTH + i) * 3 + k] = Math.round(
        Math.min(Math.max(value, 0), 1) * 255,
      );
    });
  }
}
await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
  .png()
  .toFile(OUTPUT);
