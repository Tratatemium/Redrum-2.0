import { Vector3, type Object3D } from "three";
import type { Collider } from "../engine/collision";
import type { World } from "./room";

/** Where it stands in the hotel: x and z. */
export type Spot = readonly [x: number, z: number];

const RADIUS = 0.38;
/** How near the player it may turn up. */
const MIN_DISTANCE = 1.6;
/** At the feet, the middle and the head, to tell whether the player sees it. */
const HEIGHTS = [0.2, 0.9, 1.6];
/** Well past the edge of the view, in degrees from its middle. */
export const OUT_OF_VIEW = 80;

/** Something under a dust sheet that only moves when nobody is looking. */
export class DustSheet {
  private readonly world: World;
  private readonly model: Object3D;
  private readonly spots: readonly Spot[];
  private readonly facing: Spot;
  private readonly colliders: Collider[];
  private readonly point = new Vector3();
  private current = 0;
  private wanted = 0;

  /** The parent of `model` has to use the hotel's coordinates. */
  constructor(world: World, model: Object3D, spots: readonly Spot[], facing: Spot) {
    this.world = world;
    this.model = model;
    this.spots = spots;
    this.facing = facing;
    this.colliders = spots.map(([x, z]) => world.collision.addCircle(x, z, RADIUS));
    this.stand(0);
  }

  /** Move on to the next spot as soon as the player can't see it happen. */
  advance(): void {
    this.wanted = Math.min(this.wanted + 1, this.spots.length - 1);
  }

  /** Returns whether it has just moved. */
  update(): boolean {
    if (this.current === this.wanted) return false;
    const next = this.spots[this.wanted];
    const { x, y } = this.world.player.position;
    if (Math.hypot(next[0] - x, next[1] - y) < MIN_DISTANCE) return false;
    if (this.isSeenAt(this.spots[this.current]) || this.isSeenAt(next)) return false;
    this.stand(this.wanted);
    this.world.sounds.playAt("rustle", this.model);
    return true;
  }

  private stand(index: number): void {
    this.current = index;
    const [x, z] = this.spots[index];
    this.model.position.set(x, 0, z);
    this.model.rotation.y = Math.atan2(this.facing[0] - x, this.facing[1] - z);
    this.colliders.forEach((collider, i) => (collider.enabled = i === index));
  }

  private isSeenAt([x, z]: Spot): boolean {
    return HEIGHTS.some((height) =>
      this.world.player.isLookingAt(this.point.set(x, height, z), OUT_OF_VIEW),
    );
  }
}
