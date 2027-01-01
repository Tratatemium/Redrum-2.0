// Makes assets-src/images/frost.png, the ice that grows over the player's view
// when the corridor freezes. Run `node frost.mjs`, then `pnpm optimize frost.png`.
// src/player/frost.ts lets it grow. The picture is the ice along one edge of the
// view, which is at the bottom, up to the middle. It repeats sideways. It is grown
// the way frost grows: crystals start at the edge, run inwards, branch at 60
// degrees, and stop where they meet another. Green is the crystals, because WebP
// keeps that the sharpest, and red is when the ice gets there.
import path from "node:path";
import sharp from "sharp";

const WIDTH = 1536;
const HEIGHT = 768;
const output = path.resolve(import.meta.dirname, "../assets-src/images/frost.png");

/** Stems, their branches, and the twigs on those. */
const LEVELS = [
  { speed: 1, width: 1.7, opacity: 0.85, every: [5, 24] },
  { speed: 0.62, width: 1.3, opacity: 0.8, every: [4, 17] },
  { speed: 0.42, width: 1, opacity: 0.55, every: [Infinity, Infinity] },
];
const SEEDS = 30;
const STEP = 1.5; // pixels
/** Ice between the crystals grows more slowly than they do. */
const FILL_SPEED = 0.28;
/** Share of the branches that never start, and of those that become stems. */
const MISSING = 0.25;
const FORKING = 0.035;
/** Chance that a branch stops, at every step. */
const STOPPING = 0.008;
/** How close a crystal gets to another one. */
const GAP = 3;

let seed = 23;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const between = ([low, high]) =>
  low === Infinity ? low : low + (high - low) * random();
const wrap = (x) => ((x % WIDTH) + WIDTH) % WIDTH;

/** Handles what happens in order of time, which is in pixels of a stem's growth. */
class Agenda {
  slots = [];
  add(time, item) {
    (this.slots[Math.floor(time)] ??= []).push(item);
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.slots.length; i++) {
      // Handling an item may add more, also to the same slot
      for (const item of this.slots[i] ?? []) yield item;
    }
  }
}

const crystals = new Float32Array(WIDTH * HEIGHT);
// Not 32 bits: rounding would let a pixel seem to get ice earlier, forever
const times = new Float64Array(WIDTH * HEIGHT).fill(Infinity);
/** Which crystal is where. Branches may touch only what they grow from. */
const owners = new Int32Array(WIDTH * HEIGHT);

function stamp(tip, width, brightness) {
  const radius = Math.ceil(width / 2 + 0.5);
  for (let j = Math.floor(tip.y) - radius; j <= Math.floor(tip.y) + radius + 1; j++) {
    if (j < 0 || j >= HEIGHT) continue;
    for (let i = Math.floor(tip.x) - radius; i <= Math.floor(tip.x) + radius + 1; i++) {
      const cover = Math.min(width / 2 + 0.5 - Math.hypot(i - tip.x, j - tip.y), 1);
      if (cover <= 0) continue;
      const at = j * WIDTH + wrap(i);
      crystals[at] = Math.max(crystals[at], cover * brightness);
      if (cover < 0.4) continue;
      times[at] = Math.min(times[at], tip.time);
      owners[at] ||= tip.id;
    }
  }
}

function isBlocked({ x, y, angle, id, parent, age }) {
  for (const turn of [-0.5, 0, 0.5]) {
    const i = Math.round(x + Math.cos(angle + turn) * (GAP + 1));
    const j = Math.round(y + Math.sin(angle + turn) * (GAP + 1));
    if (j < 0 || j >= HEIGHT) continue;
    const owner = owners[j * WIDTH + wrap(i)];
    if (owner && owner !== id && !(owner === parent && age < 8)) return true;
  }
  return false;
}

const tips = new Agenda();
let lastId = 0;
function sprout(tip) {
  const next = between(LEVELS[tip.level].every);
  tips.add(tip.time, { ...tip, id: ++lastId, age: 0, next, bend: between([-1, 1]) });
}
for (let i = 0; i < SEEDS; i++) {
  sprout({
    x: ((i + random()) / SEEDS) * WIDTH,
    y: -2,
    // Inwards, more or less
    angle: Math.PI / 2 + between([-0.6, 0.6]),
    level: 0,
    parent: 0,
    time: between([0, 90]),
    pace: between([0.75, 1.15]),
    shine: between([0.6, 1]),
  });
}
for (const tip of tips) {
  if (tip.y < -3 || tip.y > HEIGHT + 20 || isBlocked(tip)) continue;
  const { speed, width, opacity } = LEVELS[tip.level];
  stamp(tip, width, opacity * tip.shine);
  if (tip.age >= tip.next) {
    tip.next = tip.age + between(LEVELS[tip.level].every);
    for (const side of [-1, 1]) {
      if (random() < MISSING) continue;
      const angle = tip.angle + (side * Math.PI) / 3 + between([-0.07, 0.07]);
      // Only one that runs inwards can become a stem
      const forks = random() < FORKING && Math.sin(angle) > 0.4;
      const level = forks ? 0 : tip.level + 1;
      const pace = forks ? between([0.8, 1.15]) : tip.pace * between([0.55, 1.15]);
      const shine = Math.min(tip.shine * between([0.6, 1.25]), 1);
      sprout({ ...tip, angle, level, pace, shine, parent: tip.id });
    }
  }
  if (tip.level > 0 && random() < STOPPING) continue;
  // Everything bends a little, and stems keep turning back towards the inside
  tip.angle += tip.bend * 0.005 + between([-0.03, 0.03]);
  if (tip.level === 0) tip.angle += (Math.PI / 2 - tip.angle) * 0.004;
  tip.x += Math.cos(tip.angle) * STEP;
  tip.y += Math.sin(tip.angle) * STEP;
  tip.age += STEP;
  tip.time += STEP / (speed * tip.pace);
  tips.add(tip.time, tip);
}

// Then ice fills what is between the crystals
const edges = new Agenda();
for (let at = 0; at < WIDTH * HEIGHT; at++) {
  if (at < WIDTH) times[at] = Math.min(times[at], 60);
  if (times[at] < Infinity) edges.add(times[at], { at, time: times[at] });
}
for (const { at, time } of edges) {
  if (time > times[at]) continue;
  const [x, y] = [at % WIDTH, Math.floor(at / WIDTH)];
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    if (y + dy < 0 || y + dy >= HEIGHT) continue;
    const to = (y + dy) * WIDTH + wrap(x + dx);
    const arrival = time + Math.hypot(dx, dy) / FILL_SPEED;
    if (arrival >= times[to]) continue;
    times[to] = arrival;
    edges.add(arrival, { at: to, time: arrival });
  }
}

/** Smooth noise that repeats, with bumps of this size. */
function noise(size) {
  const cells = Math.round(WIDTH / size);
  const grid = Float32Array.from({ length: cells * cells }, random);
  const ease = (t) => t * t * (3 - 2 * t);
  const at = (p, q) => grid[(q % cells) * cells + (p % cells)];
  return (x, y) => {
    const [u, v] = [(x / WIDTH) * cells, (y / WIDTH) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [ease(u - i), ease(v - j)];
    return (
      (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) +
      (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
    );
  };
}

const sorted = times.toSorted();
const last = sorted[Math.floor(sorted.length * 0.995)];
const [clouds, lumps, grain] = [noise(200), noise(30), noise(4)];
const pixels = Buffer.alloc(WIDTH * HEIGHT * 3);
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const from = y * WIDTH + x;
    const to = ((HEIGHT - 1 - y) * WIDTH + x) * 3; // the edge is at the bottom
    const uneven = clouds(x, y) * 0.5 + lumps(x, y) * 0.3 + grain(x, y) * 0.2;
    const ice = 0.42 * uneven * (0.6 + 0.8 * grain(x, y));
    const shine = crystals[from] * (0.6 + 0.5 * clouds(x, y));
    pixels[to] = 255 * Math.min(times[from] / last, 1);
    pixels[to + 1] = 255 * Math.min(ice + shine * 0.85, 1);
  }
}
console.log(`${lastId} crystals, the last ice after ${Math.round(last)}`);
await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
  .png()
  .toFile(output);
