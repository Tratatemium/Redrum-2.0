import type { BrassLook } from "./brass";
import type { PlasterLook, PlasterSurface } from "./plaster";
import type { WoodLook } from "./woodwork";
import type { Failing, LampLookName } from "./lamp";

/** The hotel gets worse as the player progresses. */
export type CorridorLookName = "normal" | "decayed" | "frosted";

/** A corridor surface: part of the corridor model, a door, the writing, or the photos. */
export type Surface =
  "Floor" | "Wall" | "Ceiling" | "Door" | "Frame" | "Redrum" | "Photos";

interface CorridorLook {
  lamp: LampLookName;
  /** How bad the middle ceiling lamp is. */
  failing: Failing;
  /** Brightness of the carpet, to make up for a dark picture. */
  carpet: number;
  /** The metal of the door plates and wall lamps. */
  brass: BrassLook;
  plaster: PlasterLook;
  wood: WoodLook;
  /** How rotten the doors and their frames are, from 0 to 1. */
  rot: number;
  /** Depth, worked out from the pictures by tools/corridor-relief.mjs. */
  relief: Record<PlasterSurface, string>;
  textures: Record<Surface, string>;
}

const texture = (file: string) => `/materials/corridor/${file}`;
const relief = (look: string) => ({
  Wall: `/images/corridor/relief/wall-${look}.webp`,
  Ceiling: `/images/corridor/relief/ceiling-${look}.webp`,
});

/** Everything that changes with the corridor's state. */
export const CORRIDOR_LOOKS: Record<CorridorLookName, CorridorLook> = {
  normal: {
    lamp: "normal",
    failing: { level: 0.9, pause: [12, 25] },
    carpet: 1,
    brass: { patina: 0.4, frost: 0 },
    plaster: {
      ceiling: 1,
      contrast: 1.7,
      stains: 0.35,
      grime: 0.35,
      patches: 0,
      ice: 0,
    },
    wood: { varnish: 0x784a24, bare: 0xb07a45, wear: 0.4, dirt: 0.6, frost: 0 },
    rot: 0,
    relief: relief("normal"),
    textures: {
      Floor: texture("floor-normal.jpg"),
      Wall: texture("wall-normal.jpg"),
      Ceiling: texture("ceiling-normal.jpg"),
      Door: texture("door-normal.jpg"),
      Frame: texture("frame-normal.jpg"),
      Redrum: texture("redrum-normal.png"),
      Photos: "/images/corridor/photos-normal.webp",
    },
  },
  decayed: {
    lamp: "decayed",
    failing: { level: 0.6, pause: [3, 8] },
    carpet: 1.8,
    brass: { patina: 1, frost: 0 },
    plaster: { ceiling: 1, contrast: 1, stains: 1, grime: 0.35, patches: 1, ice: 0 },
    wood: { varnish: 0x6a4a2a, bare: 0xa89878, wear: 0.65, dirt: 1, frost: 0 },
    rot: 1,
    relief: relief("decayed"),
    textures: {
      Floor: texture("floor-decayed.jpg"),
      Wall: texture("wall-decayed.jpg"),
      Ceiling: texture("ceiling-decayed.jpg"),
      Door: texture("door-normal.jpg"),
      Frame: texture("frame-normal.jpg"),
      Redrum: texture("redrum-decayed.png"),
      Photos: "/images/corridor/photos-decayed.webp",
    },
  },
  frosted: {
    lamp: "frosted",
    failing: { level: 0.45, pause: [2, 6] },
    carpet: 1,
    brass: { patina: 0.7, frost: 1 },
    plaster: {
      ceiling: 0.68,
      contrast: 1,
      stains: 0.3,
      grime: 0,
      patches: 1,
      ice: 0.25,
    },
    wood: { varnish: 0x85766c, bare: 0xaaa09a, wear: 0.5, dirt: 0.5, frost: 1 },
    rot: 0,
    relief: relief("frosted"),
    textures: {
      Floor: texture("floor-frosted.jpg"),
      Wall: texture("wall-frosted.jpg"),
      Ceiling: texture("ceiling-frosted.jpg"),
      Door: texture("door-frosted.jpg"),
      Frame: texture("frame-frosted.jpg"),
      Redrum: texture("redrum-frosted.png"),
      Photos: "/images/corridor/photos-frosted.webp",
    },
  },
};
