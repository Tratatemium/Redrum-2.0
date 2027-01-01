// Makes public/audio/transition/twins-breathing.wav from scratch: two children
// breathing in an empty corridor, played backwards. It repeats without a seam. Run
// with `node twins-breathing.mjs`.
import path from "node:path";
import { writeWav } from "./wav.mjs";

const RATE = 22050;
const SECONDS = 10;
const COUNT = RATE * SECONDS;
const output = path.resolve(
  import.meta.dirname,
  "../public/audio/transition/twins-breathing.wav",
);

let seed = 42;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 2 ** 32) * 2 - 1;
};

/**
 * The breaths as they are heard, backwards: each swells and is cut off at `end`.
 * The twins breathe out of step, and once almost together.
 */
const BREATHS = [
  { end: 2.1, length: 1.9, force: 0.8, twin: 0 },
  { end: 3.3, length: 1, force: 0.4, twin: 1 },
  { end: 5, length: 1.6, force: 0.7, twin: 0 },
  { end: 6, length: 1.7, force: 0.6, twin: 1 },
  { end: 8.3, length: 2.1, force: 1, twin: 0 },
  { end: 8.55, length: 2, force: 0.65, twin: 1 },
];
/** What a small open mouth lets through: pitch, sharpness and share. */
const MOUTHS = [
  [
    [1150, 5, 1],
    [1900, 7, 0.35],
    [3900, 6, 0.5],
  ],
  [
    [1320, 5, 1],
    [2150, 7, 0.35],
    [4300, 6, 0.45],
  ],
];
const VOICES = [286, 322]; // hertz, barely there

/** Lets through what is around a pitch, which may change while it runs. */
function bandPass() {
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x, pitch, sharpness) => {
    const w = (2 * Math.PI * pitch) / RATE;
    const alpha = Math.sin(w) / (2 * sharpness);
    const y =
      (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha);
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

// First the right way round: each breath starts at once and dies away
const dry = new Float64Array(COUNT);
for (const { end, length, force, twin } of BREATHS) {
  const filters = MOUTHS[twin].map(bandPass);
  const start = Math.round((SECONDS - end) * RATE);
  let phase = 0;
  for (let i = 0; i < length * RATE; i++) {
    const t = i / RATE;
    const through = t / length;
    const loudness = Math.min(t / 0.04, 1) * 10 ** (-1.5 * through) * (1 - through);
    // Unsteady, as if they were shivering
    const shiver = 1 + 0.22 * Math.sin(t * 41 + 2 * Math.sin(t * 9 + twin));
    phase +=
      (VOICES[twin] * (1 - 0.12 * through) * (1 + 0.01 * Math.sin(t * 33))) / RATE;
    const voice = (phase % 1) * 2 - 1;
    const source = random() + voice * 0.16;
    const closing = 1 - 0.18 * through; // the mouth
    const sound = MOUTHS[twin].reduce(
      (sum, [pitch, sharpness, share], n) =>
        sum + share * filters[n](source, pitch * closing, sharpness),
      0,
    );
    dry[(start + i) % COUNT] += sound * loudness * shiver * force;
  }
}

// Then the corridor's echo. Going round twice carries it over the seam.
const echoes = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617].map((seconds) => ({
  line: new Float64Array(Math.round(seconds * RATE)),
  feedback: 10 ** ((-3 * seconds) / 1.8), // gone after 1.8 seconds
  dull: 0,
}));
const wet = new Float64Array(COUNT);
for (let i = 0; i < COUNT * 2; i++) {
  let sum = 0;
  for (const echo of echoes) {
    const at = i % echo.line.length;
    const delayed = echo.line[at];
    echo.dull += (delayed - echo.dull) * 0.55;
    echo.line[at] = dry[i % COUNT] + echo.dull * echo.feedback;
    sum += delayed;
  }
  wet[i % COUNT] = dry[i % COUNT] + sum * 0.16;
}

// And backwards, so that every echo comes before its breath
writeWav(output, RATE, wet.reverse());
