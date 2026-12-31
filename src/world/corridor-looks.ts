import type { LampLookName } from "./lamp";

/** The hotel gets worse as the player progresses. */
export type CorridorLookName = "normal" | "decayed" | "frosted";

/** A corridor surface: part of the corridor model, a door, or the writing. */
export type Surface =
  "Floor" | "Wall" | "Ceiling" | "Baseboard" | "Door" | "Frame" | "Redrum";

interface CorridorLook {
  lamp: LampLookName;
  textures: Record<Surface, string>;
}

const texture = (file: string) => `/materials/corridor/${file}`;

/** Everything that changes with the corridor's state. */
export const CORRIDOR_LOOKS: Record<CorridorLookName, CorridorLook> = {
  normal: {
    lamp: "normal",
    textures: {
      Floor: texture("floor-normal.jpg"),
      Wall: texture("wall-normal.jpg"),
      Ceiling: texture("ceiling-normal.jpg"),
      Baseboard: texture("baseboard-normal.jpg"),
      Door: texture("door-normal.jpg"),
      Frame: texture("frame-normal.jpg"),
      Redrum: texture("redrum-normal.png"),
    },
  },
  decayed: {
    lamp: "decayed",
    textures: {
      Floor: texture("floor-decayed.jpg"),
      Wall: texture("wall-decayed.jpg"),
      Ceiling: texture("ceiling-decayed.jpg"),
      Baseboard: texture("baseboard-normal.jpg"),
      Door: texture("door-normal.jpg"),
      Frame: texture("frame-normal.jpg"),
      Redrum: texture("redrum-decayed.png"),
    },
  },
  frosted: {
    lamp: "frosted",
    textures: {
      Floor: texture("floor-frosted.jpg"),
      Wall: texture("wall-frosted.jpg"),
      Ceiling: texture("ceiling-frosted.jpg"),
      Baseboard: texture("baseboard-frosted.jpg"),
      Door: texture("door-frosted.jpg"),
      Frame: texture("frame-frosted.jpg"),
      Redrum: texture("redrum-frosted.png"),
    },
  },
};
