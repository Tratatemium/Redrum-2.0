import type { Room } from "../world/room";

/** What rooms and rules tell each other. `void` events carry no detail. */
export interface GameEvents {
  "statue-solved": void;
  "tokens-solved": void;
  "room-entered": Room;
}
