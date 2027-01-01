// Makes assets-src/images/corridor/pile.png, the surface of the corridor's
// carpet: a square of tufts, without any colour. Run `node carpet-pile.mjs`,
// then `pnpm optimize corridor/pile.png`. src/world/carpet.ts combines it with
// the pattern. Red and green are the slope, blue is the height.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SIZE = 1024;
const TUFTS = 52; // along each side
const output = path.resolve(
  import.meta.dirname,
  "../assets-src/images/corridor/pile.png",
);

let seed = 7;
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

// Tufts stand in rows, but no two are quite alike
const tufts = Array.from({ length: TUFTS * TUFTS }, () => ({
  x: 0.5 + (random() - 0.5) * 0.7,
  y: 0.5 + (random() - 0.5) * 0.7,
  tall: 0.72 + random() * 0.28,
  turn: random() * Math.PI * 2,
  strands: 5 + Math.floor(random() * 4),
}));
const [clumps, lean, fuzz] = [noise(9), noise(20), noise(340)];
const height = new Float32Array(SIZE * SIZE);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const u = (x / SIZE) * TUFTS + (lean(x, y) - 0.5) * 1.2;
    const v = (y / SIZE) * TUFTS + (lean(y, x) - 0.5) * 1.2;
    let top = 0;
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
      for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
        const tuft = tufts[wrap(j, TUFTS) * TUFTS + wrap(i, TUFTS)];
        const [dx, dy] = [u - i - tuft.x, v - j - tuft.y];
        const away = Math.hypot(dx, dy);
        // Twisted strands, fanning out from the middle
        const angle = Math.atan2(dy, dx) * tuft.strands + tuft.turn + away * 5;
        const strand = 1 - 0.2 * Math.min(away * 2, 1) * (0.5 + 0.5 * Math.cos(angle));
        top = Math.max(top, tuft.tall * strand * (1 - (away / 0.95) ** 2));
      }
    }
    height[y * SIZE + x] =
      top * (0.78 + 0.34 * clumps(x, y)) + (fuzz(x, y) - 0.5) * 0.16;
  }
}

const pixels = Buffer.alloc(SIZE * SIZE * 3);
const byte = (value) => Math.round(Math.min(Math.max(value, 0), 1) * 255);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const at = (p, q) => height[wrap(q, SIZE) * SIZE + wrap(p, SIZE)];
    const i = (y * SIZE + x) * 3;
    pixels[i] = byte(0.5 - (at(x + 1, y) - at(x - 1, y)) * 2);
    pixels[i + 1] = byte(0.5 - (at(x, y + 1) - at(x, y - 1)) * 2);
    pixels[i + 2] = byte(at(x, y));
  }
}
await fs.mkdir(path.dirname(output), { recursive: true });
await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
  .png()
  .toFile(output);
const mean = height.reduce((sum, value) => sum + value, 0) / height.length;
console.log(`average height ${mean.toFixed(3)}`); // AVERAGE in src/world/carpet.ts
