// Makes the statue room's knock and rustle from scratch and writes them to
// public/audio/statue-room. Run with `node statue-room-sounds.mjs`.
import fs from "node:fs";
import path from "node:path";

const RATE = 22050;
const FOLDER = path.resolve(import.meta.dirname, "../public/audio/statue-room");

let seed = 42;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 2 ** 32) * 2 - 1;
};

function write(name, seconds, sample) {
  const count = Math.round(RATE * seconds);
  const values = Array.from({ length: count }, (_, i) => sample(i / RATE));
  const peak = Math.max(...values.map(Math.abs));
  const file = Buffer.alloc(44 + count * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + count * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); // PCM
  file.writeUInt16LE(1, 22); // mono
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(count * 2, 40);
  values.forEach((v, i) => file.writeInt16LE((v / peak) * 30000, 44 + i * 2));
  fs.writeFileSync(path.join(FOLDER, name), file);
}

// Three slow knocks on hollow wood, the last one harder
const KNOCKS = [
  [0.02, 0.7],
  [0.5, 0.75],
  [1.08, 1],
];
let dull = 0;
write("knock.wav", 1.8, (t) => {
  dull += (random() - dull) * 0.25;
  return KNOCKS.reduce((sum, [start, force]) => {
    const s = t - start;
    if (s < 0) return sum;
    const body =
      Math.sin(2 * Math.PI * 92 * s) * Math.exp(-s * 16) +
      0.55 * Math.sin(2 * Math.PI * 171 * s) * Math.exp(-s * 26) +
      0.25 * Math.sin(2 * Math.PI * 407 * s) * Math.exp(-s * 48);
    return sum + force * (body + dull * 1.1 * Math.exp(-s * 75));
  }, 0);
});

// Heavy cloth dragged over a wooden floor
let low = 0;
let lower = 0;
write("rustle.wav", 1.3, (t) => {
  low += (random() - low) * 0.38;
  lower += (low - lower) * 0.06;
  const envelope = Math.sin((Math.PI * t) / 1.3) ** 1.5;
  const folds = 0.55 + 0.45 * Math.sin(t * 23 + 3 * Math.sin(t * 7));
  return (low - lower) * envelope * folds;
});
