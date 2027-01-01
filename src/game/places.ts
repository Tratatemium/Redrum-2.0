import type { Zone } from "./zones";

// Everything the story and the debug shortcuts know about where things are.

/** Where walking makes something happen. */
export const ZONES = {
  corridorAfterStatue: { center: [5.6, 1.5], size: [0.1, 3] },
  corridorAfterTokens: { center: [10.5, 0.1], size: [3, 0.1] },
  mazeEnd: { center: [32.8, -0.5], size: [0.1, 3] },
} satisfies Record<string, Zone>;

/** Where `redrum.goTo()` can take the player: x, z and yaw in degrees. */
export const PLACES = {
  start: [1, 1.5, -90],
  "statue-room": [4.5, 4, 180],
  "statue-trigger": [5.6, 1.5, -90],
  "token-room": [10.5, -1, 0],
  "token-nook": [10.5, -8.9, -121], // behind the low opening
  "token-trigger": [10.5, 0.28, 180],
  maze: [19, 1.5, -90],
  ending: [32, -0.5, -90], // just before mazeEnd, to walk into it
} satisfies Record<string, [x: number, z: number, yaw: number]>;
