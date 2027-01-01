import fs from "node:fs";

/** Write sound as a 16-bit mono WAV file, as loud as it goes without distorting. */
export function writeWav(file, rate, values) {
  const peak = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const data = Buffer.alloc(44 + values.length * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + values.length * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // mono
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(values.length * 2, 40);
  values.forEach((v, i) => data.writeInt16LE((v / peak) * 30000, 44 + i * 2));
  fs.writeFileSync(file, data);
}
