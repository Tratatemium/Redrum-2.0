// Makes the framed photos in the corridor: one picture for each look, with all four
// photos in it. They were taken inside the game and are in assets-src/photos-original.
// Run `node corridor-photos.mjs`, then
// `pnpm optimize corridor/photos-normal.png corridor/photos-decayed.png corridor/photos-frosted.png`.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SOURCE = path.resolve(import.meta.dirname, "../assets-src/photos-original");
const OUTPUT = path.resolve(import.meta.dirname, "../assets-src/images/corridor");

const WIDTH = 1536;
const HEIGHT = 1280;
/** Where each photo is, with its cardboard. The same as PHOTOS in corridor-furniture.py. */
const PLACES = {
  hotel: [0, 0, 1000, 697],
  twins: [1010, 0, 515, 697],
  lounge: [0, 710, 740, 562],
  corridor: [750, 710, 740, 562],
};
const LOOKS = {
  normal: {
    files: {
      hotel: "hotel",
      twins: "twins",
      lounge: "lounge",
      corridor: "corridor",
    },
    cracks: {},
    damp: 0.12,
    frost: 0,
  },
  // The twins have left their portrait, and stand in the corridor instead
  decayed: {
    files: {
      hotel: "hotel",
      twins: "twins-gone",
      lounge: "lounge",
      corridor: "corridor-twins",
    },
    cracks: { lounge: [0.3, 0.62] },
    damp: 1,
    frost: 0,
  },
  // They are back, and closer
  frosted: {
    files: {
      hotel: "hotel",
      twins: "twins-close",
      lounge: "lounge",
      corridor: "corridor",
    },
    cracks: { lounge: [0.3, 0.62], hotel: [0.8, 0.25] },
    damp: 0.5,
    frost: 1,
  },
};

const random = (x, y, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 69069);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const ease = (t) => t * t * (3 - 2 * t);
const step = (from, to, value) =>
  ease(Math.min(Math.max((value - from) / (to - from), 0), 1));
const mix = (a, b, t) => a + (b - a) * t;

/** Smooth noise from 0 to 1, with details of about `size` pixels and smaller. */
function noise(x, y, size, seed) {
  let sum = 0;
  let share = 0.5;
  for (let octave = 0; octave < 4; octave++) {
    const [u, v] = [x / size, y / size];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [tx, ty] = [ease(u - i), ease(v - j)];
    const s = seed + octave;
    const top = mix(random(i, j, s), random(i + 1, j, s), tx);
    const bottom = mix(random(i, j + 1, s), random(i + 1, j + 1, s), tx);
    sum += share * mix(top, bottom, ty);
    share /= 2;
    size /= 2.1;
  }
  return sum / 0.9375;
}

/** Cracks in the glass around the point that was hit. */
function drawCracks(width, height, [u, v]) {
  const [cx, cy] = [u * width, v * height];
  const RAYS = 11;
  const rays = Array.from({ length: RAYS }, (_, i) => {
    const angle = ((i + 0.7 * random(i, 1, 90)) / RAYS) * Math.PI * 2;
    const length = width * (0.25 + 0.9 * random(i, 2, 90));
    return Array.from({ length: 9 }, (_, k) => {
      const far = (length * k) / 8;
      const bent = angle + 0.16 * (random(i, k, 91) - 0.5);
      return [cx + far * Math.cos(bent), cy + far * Math.sin(bent)];
    });
  });
  const lines = rays.map((ray) => ray);
  for (const [ring, k] of [1, 2, 4].entries()) {
    rays.forEach((ray, i) => {
      if (random(i, ring, 92) < 0.35) return;
      lines.push([ray[k], rays[(i + 1) % RAYS][k]]);
    });
  }
  const shapes = (dx, style) =>
    lines
      .map((line) => {
        const points = line.map(([x, y]) => `${(x + dx).toFixed(1)},${y.toFixed(1)}`);
        return `<polyline points="${points.join(" ")}" ${style}/>`;
      })
      .join("");
  return Buffer.from(`<svg width="${width}" height="${height}" fill="none">
    ${shapes(1.8, 'stroke="#000" stroke-opacity=".55" stroke-width="2"')}
    ${shapes(0, 'stroke="#f4f6ee" stroke-opacity=".8" stroke-width="1.5"')}
  </svg>`);
}

const MOUNT = 46; // pixels of cardboard around the photo

async function makePhoto(file, width, height, { damp, frost }, seed) {
  const [w, h] = [width - 2 * MOUNT, height - 2 * MOUNT];
  const photo = await sharp(path.join(SOURCE, `${file}.jpg`))
    .resize(w, h)
    .greyscale()
    .normalise({ lower: 1, upper: 99 })
    .blur(0.7)
    .raw()
    .toBuffer();
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [px, py] = [x - MOUNT, y - MOUNT];
      const isPhoto = px >= 0 && py >= 0 && px < w && py < h;
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      const fibre = random(x, y, seed) - 0.5;
      const [sx, sy] = [x + seed * 900, y];
      const large = noise(sx, sy, 190, 20);
      const small = noise(sx, sy, 26, 40);
      let color;
      if (isPhoto) {
        // Silver prints of that age are brown, and have faded at the edges
        const inside = Math.min(px, py, w - 1 - px, h - 1 - py);
        const corner = Math.hypot(px / w - 0.5, py / h - 0.5) / 0.707;
        let light = (photo[py * w + px] / 255) ** 0.6;
        light *= 1 - 0.35 * corner ** 3;
        light = 0.04 + 0.9 * light + 0.05 * fibre;
        light = mix(light, 0.62, 0.3 * (1 - step(0, 26, inside + 20 * (small - 0.5))));
        color = [mix(34, 232, light), mix(25, 214, light), mix(18, 182, light)];
      } else {
        // The cardboard is cut at a slant, which shows its pale inside
        const cut = Math.max(-px, -py, px - w + 1, py - h + 1);
        const tone =
          cut <= 3 ? 1.1 : 0.93 - 0.14 * (1 - step(0, 20, edge)) + 0.03 * fibre;
        color = [128 * tone, 118 * tone, 95 * tone];
      }
      // Damp leaves a brown edge where it stopped
      const reach = large * 0.75 + small * 0.25 + 0.16 * (y / height);
      const wet = step(0.6, 0.66, reach);
      const rim = Math.exp(-(((reach - 0.615) / 0.014) ** 2));
      const spots = step(0.7, 0.8, noise(sx, sy, 17, 60)) * step(0.45, 0.6, large);
      const stain = damp * Math.min(1, 0.4 * wet + 0.5 * rim + 0.5 * spots);
      color = [
        color[0] * (1 - 0.42 * stain),
        color[1] * (1 - 0.56 * stain),
        color[2] * (1 - 0.72 * stain),
      ];
      if (frost > 0) {
        const needles = Math.abs(noise(sx + y * 0.6, sy - x * 0.4, 34, 80) - 0.5) * 2;
        const close = 1 - Math.min(edge / (Math.min(width, height) * 0.25), 1);
        const ice =
          step(0.5, 1, close * 0.95 + 0.45 * (1 - needles) * small + 0.25 * large) *
          0.9;
        const cold = (color[0] + color[1] + color[2]) / 3;
        color = color.map((value, k) =>
          mix(mix(value, cold * [0.88, 1, 1.12][k], 0.6), [118, 134, 150][k], ice),
        );
      }
      color.forEach((value, k) => {
        pixels[(y * width + x) * 3 + k] = Math.min(Math.max(Math.round(value), 0), 255);
      });
    }
  }
  return pixels;
}

await fs.mkdir(OUTPUT, { recursive: true });
for (const [look, { files, cracks, ...age }] of Object.entries(LOOKS)) {
  const layers = [];
  for (const [index, [name, place]] of Object.entries(PLACES).entries()) {
    const [left, top, width, height] = place;
    const input = await makePhoto(files[name], width, height, age, index + 1);
    layers.push({ input, raw: { width, height, channels: 3 }, left, top });
    const hit = cracks[name];
    if (hit) layers.push({ input: drawCracks(width, height, hit), left, top });
  }
  await sharp({
    create: { width: WIDTH, height: HEIGHT, channels: 3, background: "#8a7f6a" },
  })
    .composite(layers)
    .png()
    .toFile(path.join(OUTPUT, `photos-${look}.png`));
}
