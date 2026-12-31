import { Box2, Vector2 } from "three";
import type { Player } from "../player/player";

/** How far outside a zone the middle of the player already counts as inside. */
const MARGIN = 0.15;

/** An area on the floor that does something when the player walks into it. */
export interface Zone {
  /** Centre and size along x and z. */
  center: [x: number, z: number];
  size: [x: number, z: number];
}

/** Resolves the next time the player is in, or passes through, the zone. */
export class Zones {
  private readonly player: Player;
  private waiting = new Set<{ box: Box2; resolve: () => void }>();

  constructor(player: Player) {
    this.player = player;
  }

  entered({ center, size }: Zone): Promise<void> {
    const box = new Box2()
      .setFromCenterAndSize(new Vector2(...center), new Vector2(...size))
      .expandByScalar(MARGIN);
    return new Promise((resolve) => this.waiting.add({ box, resolve }));
  }

  update(): void {
    const { position, previous } = this.player;
    for (const entry of this.waiting) {
      if (!crosses(entry.box, previous, position)) continue;
      this.waiting.delete(entry);
      entry.resolve();
    }
  }
}

/** Whether the line from a to b touches the box, so that no speed skips it. */
function crosses({ min, max }: Box2, a: Vector2, b: Vector2): boolean {
  let enter = 0;
  let leave = 1;
  for (const axis of ["x", "y"] as const) {
    const distance = b[axis] - a[axis];
    if (distance === 0) {
      if (a[axis] < min[axis] || a[axis] > max[axis]) return false;
      continue;
    }
    const t1 = (min[axis] - a[axis]) / distance;
    const t2 = (max[axis] - a[axis]) / distance;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
  }
  return enter <= leave;
}
