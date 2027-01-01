// Makes the surface of the statue room's floor from its picture, floor.png in
// assets-src/images/statue-room: floor-relief.png is a normal map that repeats
// with the picture, and floor-wear.png is how dull the whole floor is. Run
// `node floor-relief.mjs`, then `pnpm optimize` with the names it prints.
import path from "node:path";
import sharp from "sharp";

const FOLDER = path.resolve(import.meta.dirname, "../assets-src/images/statue-room");
const SIZE = 1024;
const BOARD = 64; // pixels across a board
const METRES = 2.88 / SIZE; // of a pixel in the picture

let seed = 5;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const either = () => random() * 2 - 1;
const ease = (from, to, value) => {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};
const wrap = (value) => ((value % SIZE) + SIZE) % SIZE;

const light = (radius) => {
  const picture = sharp(path.join(FOLDER, "floor.png")).greyscale();
  return (radius ? picture.blur(radius) : picture).raw().toBuffer();
};
const [raw, soft] = await Promise.all([light(0), light(4)]);
if (raw.length !== SIZE * SIZE) throw new Error("expected one value per pixel");

// Every row of boards has one joint, which is its darkest line
const boards = Array.from({ length: SIZE / BOARD }, (_, column) => {
  let [joint, darkest] = [0, Infinity];
  for (let y = 0; y < SIZE; y++) {
    let sum = 0;
    for (let x = 8; x < BOARD - 8; x++) {
      sum +=
        raw[y * SIZE + column * BOARD + x] +
        raw[wrap(y + 1) * SIZE + column * BOARD + x];
    }
    if (sum < darkest) [joint, darkest] = [y + 0.5, sum];
  }
  return { joint, tilt: either(), slope: either() };
});

const height = new Float32Array(SIZE * SIZE);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const { joint } = boards[Math.floor(x / BOARD)];
    const across = (x % BOARD) + 0.5;
    const side = Math.min(across, BOARD - across);
    const end = Math.abs(wrap(y - joint + SIZE / 2) - SIZE / 2);
    const i = y * SIZE + x;
    // Edges are rounded by wear. The grain and the nails are as deep as they are dark
    const gap = 1 - ease(0.5, 4.5, Math.min(side, end));
    const grain = Math.min(Math.max((raw[i] - soft[i]) / 255, -0.2), 0.12);
    height[i] = -0.0032 * gap + 0.0042 * grain * (1 - gap);
  }
}
const normals = Buffer.alloc(SIZE * SIZE * 3);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const at = (dx, dy) => height[wrap(y + dy) * SIZE + wrap(x + dx)];
    const { tilt, slope } = boards[Math.floor(x / BOARD)];
    const cup = ((x % BOARD) / BOARD - 0.5) * 0.05; // dried boards curl up at their sides
    const dx = (at(1, 0) - at(-1, 0)) / (2 * METRES) + cup + 0.016 * tilt;
    const dy = (at(0, 1) - at(0, -1)) / (2 * METRES) + 0.007 * slope;
    const length = Math.hypot(dx, dy, 1);
    [-dx / length, dy / length, 1 / length].forEach((v, k) => {
      normals[(y * SIZE + x) * 3 + k] = Math.round((v * 0.5 + 0.5) * 255);
    });
  }
}

// --- Wear: where people walk the boards are smooth, along the walls they are dusty ---
const ROOM = { x: 0.02, z: 12.1, size: 9 }; // as in the hotel; the picture starts there
const PATHS = [
  // From the door round the statue, to the fire, the chair, the desk and the books
  [[4.5, 3.1], [4.5, 5.6], [3.1, 6.6], [2.9, 8.4], [4.5, 9.7], [6.1, 8.6], [6.2, 6.6], [4.5, 5.6]], // prettier-ignore
  [
    [2.9, 7.5],
    [1.5, 7.6],
  ],
  [
    [6.2, 7.6],
    [7.9, 7.6],
  ],
  [
    [4.5, 9.7],
    [5.1, 10.6],
  ],
  [
    [3.9, 9.6],
    [2.8, 11.5],
  ],
  [
    [4.3, 5],
    [2.2, 3.9],
  ],
];
const grid = Float32Array.from({ length: 64 * 64 }, either);
const noise = (x, y) => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [a, b] = [ease(0, 1, x - i), ease(0, 1, y - j)];
  const at = (p, q) => grid[(q & 63) * 64 + (p & 63)];
  return (
    (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
    (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  );
};
const toPath = (x, z) => {
  let nearest = Infinity;
  for (const line of PATHS) {
    for (let i = 1; i < line.length; i++) {
      const [[x0, z0], [x1, z1]] = [line[i - 1], line[i]];
      const [dx, dz] = [x1 - x0, z1 - z0];
      const t = ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz);
      const s = Math.min(Math.max(t, 0), 1);
      nearest = Math.min(nearest, Math.hypot(x - x0 - s * dx, z - z0 - s * dz));
    }
  }
  return nearest;
};
const dull = Buffer.alloc(SIZE * SIZE);
for (let row = 0; row < SIZE; row++) {
  for (let column = 0; column < SIZE; column++) {
    const [along, across] = [column, row].map((p) => ((p + 0.5) / SIZE) * ROOM.size);
    const [x, z] = [ROOM.x + across, ROOM.z - along];
    // Which board this is, so that each one is a little different
    const board = Math.floor(across / (BOARD * METRES));
    const { joint } = boards[board % boards.length];
    const piece = Math.floor((-along / METRES - joint) / SIZE);
    const own = grid[(board * 37 + piece * 11 + 4096) % 4096];
    const patches = noise(x * 2.2, z * 0.9) + 0.5 * noise(x * 11, z * 1.7 + 9);
    const walked = 1 - ease(0.15, 0.95, toPath(x, z) + 0.22 * patches);
    const wall = Math.min(across, ROOM.size - across, along, ROOM.size - along);
    const dust = 1 - ease(0.1, 0.9, wall + 0.15 * patches);
    const value = 0.72 + 0.05 * own + 0.05 * patches - 0.24 * walked + 0.16 * dust;
    dull[row * SIZE + column] = Math.round(Math.min(Math.max(value, 0.42), 0.95) * 255);
  }
}

const save = (pixels, channels, name) =>
  sharp(pixels, { raw: { width: SIZE, height: SIZE, channels } })
    .png()
    .toFile(path.join(FOLDER, name));
await Promise.all([
  save(normals, 3, "floor-relief.png"),
  save(dull, 1, "floor-wear.png"),
]);
console.log("statue-room/floor-relief.png statue-room/floor-wear.png");
