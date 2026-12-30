import type { LampLookName } from "./lamp";

/** The hotel gets worse as the player progresses. */
export type CorridorLookName = "normal" | "decayed" | "frosted";

/** A corridor surface: part of the corridor model, a door, or the writing. */
export type Surface =
  | "Floor"
  | "Wall"
  | "Ceiling"
  | "Baseboard"
  | "Door"
  | "Frame"
  | "Redrum";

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
      Floor: texture("Floor_Normal.jpg"),
      Wall: texture("Wall_Normal.jpg"),
      Ceiling: texture("Ceiling_Normal.jpg"),
      Baseboard: texture("Baseboard_Normal.jpg"),
      Door: texture("Door_Normal.jpg"),
      Frame: texture("Frame_Normal.jpg"),
      Redrum: texture("Redrum_Normal.png"),
    },
  },
  decayed: {
    lamp: "decayed",
    textures: {
      Floor: texture("Floor_Decayed.jpg"),
      Wall: texture("Wall_Decayed.jpg"),
      Ceiling: texture("Ceiling_Decayed.jpg"),
      Baseboard: texture("Baseboard_Normal.jpg"),
      Door: texture("Door_Normal.jpg"),
      Frame: texture("Frame_Normal.jpg"),
      Redrum: texture("Redrum_Decayed.png"),
    },
  },
  frosted: {
    lamp: "frosted",
    textures: {
      Floor: texture("Floor_Frosted.jpg"),
      Wall: texture("Wall_Frosted.jpg"),
      Ceiling: texture("Ceiling_Frosted.jpg"),
      Baseboard: texture("Baseboard_Frosted.jpg"),
      Door: texture("Door_Frosted.jpg"),
      Frame: texture("Frame_Frosted.jpg"),
      Redrum: texture("Redrum_Frosted.png"),
    },
  },
};
