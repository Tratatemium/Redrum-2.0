import gsap from "gsap";
import {
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from "three";
import type { Collider } from "../engine/collision";
import { place, type Placement } from "../engine/transform";
import { PLAYER_RADIUS } from "../player/player";
import type { Lamp, LampLookName } from "./lamp";
import type { Room } from "./room";

const OPEN_ANGLE = -Math.PI / 1.8;

interface DoorOptions extends Placement {
  /** Shows whether the door is locked. */
  lamp: Lamp;
  locked?: boolean;
}

export class Door {
  isOpen = false;
  /** True until the door has swung completely shut. */
  isAjar = false;
  private locked: boolean;
  private lampLook: LampLookName = "normal";
  private readonly group: Object3D;
  private readonly leaf: Object3D | undefined;
  private readonly frame: Object3D | undefined;
  private readonly lamp: Lamp;
  private readonly collider: Collider;
  private readonly room: Room;

  static async create(room: Room, options: DoorOptions): Promise<Door> {
    const model = await room.world.assets.model("/models/corridor/Door.glb");
    return new Door(room, options, model);
  }

  private constructor(room: Room, options: DoorOptions, model: Object3D) {
    this.room = room;
    this.lamp = options.lamp;
    this.locked = options.locked ?? false;
    this.group = place(model, options);
    room.group.add(this.group);

    this.leaf = model.getObjectByName("Door_M");
    this.frame = model.getObjectByName("Frame");
    for (const part of [this.leaf, this.frame]) {
      // The model shares its materials with the other doors
      if (part instanceof Mesh) part.material = part.material.clone();
    }
    const { collision, interaction } = room.world;
    this.collider = collision.add(this.leaf ?? this.group, { detail: "solid" });
    if (this.frame) collision.add(this.frame, { detail: "exact" });
    interaction.add(this.group, () => this.use());
    this.updateLamp();
  }

  unlock(): void {
    this.locked = false;
    this.updateLamp();
  }

  setLook(leaf: Texture, frame: Texture, lamp: LampLookName): void {
    setMap(this.leaf, leaf);
    setMap(this.frame, frame);
    this.lampLook = lamp;
    this.updateLamp();
  }

  update(): void {
    // A closing door only becomes solid once the player is out of the way
    if (this.isOpen || this.collider.enabled) return;
    const { x, y } = this.room.world.player.position;
    this.collider.enabled = !this.room.world.collision.touches(
      this.collider,
      x,
      y,
      PLAYER_RADIUS,
    );
  }

  /** What a click does: open, close, or rattle if locked. */
  use(): void {
    const { sounds } = this.room.world;
    if (this.locked) {
      sounds.playAt("door-locked", this.group);
      return;
    }
    sounds.playAt(this.isOpen ? "door-close" : "door-open", this.group);
    this.isOpen = !this.isOpen;
    this.isAjar = true;
    if (this.isOpen) this.collider.enabled = false;
    if (!this.leaf) return;
    gsap.to(this.leaf.rotation, {
      y: this.isOpen ? OPEN_ANGLE : 0,
      duration: 1,
      ease: "power2.out",
      overwrite: true,
      onComplete: () => {
        this.isAjar = this.isOpen;
      },
    });
  }

  private updateLamp(): void {
    this.lamp.setLook(this.locked ? "red" : this.lampLook);
  }
}

function setMap(part: Object3D | undefined, texture: Texture): void {
  if (!(part instanceof Mesh)) return;
  const material = part.material as MeshStandardMaterial;
  // Only the first texture changes the shader
  if (!material.map) material.needsUpdate = true;
  material.map = texture;
}
