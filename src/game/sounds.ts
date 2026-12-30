import type { SoundDefinition, Sounds } from "../engine/audio";

const MUSIC_VOLUME = 0.14;

const nearby = {
  falloff: { model: "linear", rolloff: 1.5, maxDistance: 20 },
} as const;

export const SOUNDS = {
  "door-open": { url: "/audio/door/door_open.mp3", ...nearby },
  "door-close": { url: "/audio/door/door_close.mp3", ...nearby },
  "door-locked": { url: "/audio/door/door_locked.mp3", ...nearby },
  "stone-light": { url: "/audio/stone/stone1.mp3" },
  "stone-heavy": { url: "/audio/stone/stone2.mp3" },
  "token-turn": { url: "/audio/stone/turn.mp3" },
  "heres-johnny": { url: "/audio/statue/heres-johnny.mp3" },
  lurker: { url: "/audio/char2long.mp3" },
  electrical: { url: "/audio/transition/broken_electrical.mp3" },
  "drop-to-dark": { url: "/audio/transition/drop_to_dark.mp3" },
  "reverse-breath": { url: "/audio/transition/reverse_breath.mp3" },
  "girl-laugh": { url: "/audio/transition/girl_laugh.mp3" },
  freezing: { url: "/audio/transition/freezing.mp3" },
  "footsteps-normal": {
    url: "/audio/footsteps/footsteps_normal.mp3",
    volume: 0.5,
    loop: true,
  },
  "footsteps-snow": {
    url: "/audio/footsteps/footsteps_snow.mp3",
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
