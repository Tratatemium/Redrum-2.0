import { Box3, Group, type Object3D } from "three";
import type { Assets } from "../engine/assets";
import type { CollisionWorld } from "../engine/collision";
import type { Emitter } from "../engine/events";
import type { RoomLightSource } from "../engine/warm-up";
import type { Interaction } from "../engine/interaction";
import type { GameEvents } from "../game/events";
import type { GameSounds } from "../game/sounds";
import type { Player } from "../player/player";
import type { Door } from "./door";
import type { Flickering } from "./glow";

/** Everything a room may use. */
export interface World {
  assets: Assets;
  collision: CollisionWorld;
  events: Emitter<GameEvents>;
  interaction: Interaction;
  player: Player;
  sounds: GameSounds;
}

/** A light that fades with its room. Set `intensity` here, not on the light. */
export class RoomLight<T extends RoomLightSource = RoomLightSource> {
  readonly light: T;
  private base: number;
  private level = 1;

  constructor(light: T) {
    this.light = light;
    this.base = light.intensity;
  }

  set intensity(value: number) {
    this.base = value;
    this.light.intensity = value * this.level;
  }

  setLevel(level: number): void {
    this.level = level;
    this.light.intensity = this.base * level;
  }
}

/**
 * An area of the hotel. Subclasses fetch and place their contents in `build()`.
 * After that, the RoomManager decides when the room is drawn, lit and running.
 */
export abstract class Room {
  /** Everything visible. Positions inside are relative to the room. */
  readonly group = new Group();
  /** Lights are kept apart, because they are switched separately. */
  readonly lightGroup = new Group();
  readonly lights: RoomLight[] = [];
  /** Everything that fails when the hotel's lights do. */
  readonly lamps: Flickering[] = [];
  /** The space in which the player counts as being in this room. */
  readonly bounds = new Box3();
  readonly footsteps: "footsteps-normal" | "footsteps-snow" = "footsteps-normal";
  /** Brightness of the light that reaches everywhere while the player is here. */
  readonly ambient: number = 0.05;
  /** Whether the corridor's lamps shine less far while the player is here. */
  readonly dimsCorridor: boolean = false;
  /** The door from the corridor. The corridor itself has none. */
  door: Door | null = null;
  /** Whether the player is in this room. */
  isActive = false;
  readonly world: World;

  constructor(world: World) {
    this.world = world;
  }

  /** Whether the room is built. Until then it only exists as an empty group. */
  isReady = false;

  async load(): Promise<void> {
    await this.build();
    this.isReady = true;
  }

  /** Fetch the room's files and put everything in place. */
  protected abstract build(): Promise<void>;

  /** Runs every frame while the room can be seen. */
  update(_dt: number): void {}
  onLeave(): void {}
  /** The room is about to be drawn again after being hidden. */
  onShown(): void {}

  /** Add a light at a position relative to `parent`. */
  addLight<T extends RoomLightSource>(light: T, parent: Object3D): RoomLight<T> {
    parent.updateWorldMatrix(true, false);
    parent.localToWorld(light.position);
    this.lightGroup.add(light);
    const roomLight = new RoomLight(light);
    this.lights.push(roomLight as RoomLight);
    return roomLight;
  }
}
