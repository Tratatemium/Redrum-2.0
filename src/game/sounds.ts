import type { SoundDefinition, Sounds } from "../engine/audio";

const MUSIC_VOLUME = 0.14;

/** Still heard at the other end of the corridor from the twins. */
const fromTwins = {
  falloff: { model: "linear", rolloff: 1, maxDistance: 20 },
} as const;

const nearby = {
  falloff: { model: "linear", rolloff: 1.5, maxDistance: 20 },
} as const;

export const SOUNDS = {
  "door-open": { url: "/audio/door/door-open.mp3", ...nearby },
  "door-close": { url: "/audio/door/door-close.mp3", ...nearby },
  "door-locked": { url: "/audio/door/door-locked.mp3", ...nearby },
  "stone-light": { url: "/audio/stone/stone-light.mp3" },
  "stone-heavy": { url: "/audio/stone/stone-heavy.mp3" },
  "token-turn": { url: "/audio/stone/token-turn.mp3" },
  "heres-johnny": { url: "/audio/statue-room/heres-johnny.mp3" },
  knock: { url: "/audio/statue-room/knock.wav", volume: 0.8 },
  rustle: { url: "/audio/statue-room/rustle.wav", volume: 0.5 },
  lurker: { url: "/audio/token-room/lurker.mp3" },
  electrical: { url: "/audio/transition/electrical.mp3" },
  "drop-to-dark": { url: "/audio/transition/drop-to-dark.mp3" },
  "reverse-breath": { url: "/audio/transition/reverse-breath.mp3" },
  "girl-laugh": {
    url: "/audio/transition/girl-laugh.mp3",
    volume: 1.4,
    ...fromTwins,
  },
  "twins-breathing": {
    url: "/audio/transition/twins-breathing.wav",
    volume: 0.45,
    loop: true,
    lazy: true,
    ...fromTwins,
  },
  freezing: { url: "/audio/transition/freezing.mp3" },
  "footsteps-normal": {
    url: "/audio/footsteps/footsteps-normal.mp3",
    volume: 0.5,
    loop: true,
  },
  "footsteps-snow": {
    url: "/audio/footsteps/footsteps-snow.mp3",
    volume: 0.5,
    loop: true,
  },
  "music-normal": {
    url: "/audio/background/normal.mp3",
    volume: MUSIC_VOLUME,
    loop: true,
  },
  "music-decayed": {
    url: "/audio/background/decayed.mp3",
    volume: MUSIC_VOLUME,
    loop: true,
    lazy: true,
  },
  "music-frosted": {
    url: "/audio/background/frosted.mp3",
    volume: MUSIC_VOLUME,
    loop: true,
    lazy: true,
  },
} satisfies Record<string, SoundDefinition>;

export type SoundId = keyof typeof SOUNDS;
export type GameSounds = Sounds<SoundId>;
