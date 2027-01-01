import gsap from "gsap";
import { Mesh, type MeshStandardMaterial, type Object3D, type Texture } from "three";
import type { Collider } from "../engine/collision";
import { place, type Placement } from "../engine/transform";
import { PLAYER_RADIUS } from "../player/player";
import type { Lamp, LampLookName } from "./lamp";
import type { Room } from "./room";

/** On the upper panel, at eye level. Measured from the hinge. */
const PLATE_POSITION = [-0.43, 0.56, 0.082] as const;
const OPEN_ANGLE = -Math.PI / 1.8;
/** The leaf is an obstacle in this many positions between shut and open. */
const SWING_STEPS = 12;

interface DoorOptions extends Placement {
  plate: "plate-416" | "plate-417" | "plate-exit";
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
  /** The leaf from shut to open. Only the one where it is now is solid. */
  private readonly swing: Collider[];
  private readonly room: Room;

  static async create(room: Room, options: DoorOptions): Promise<Door> {
    const { assets } = room.world;
    const [model, plate] = await Promise.all([
      assets.model("/models/corridor/door.glb"),
      assets.model("/models/corridor/door-plates.glb", options.plate),
    ]);
    return new Door(room, options, model, plate);
  }

  private constructor(
    room: Room,
    options: DoorOptions,
    model: Object3D,
    plate: Object3D,
  ) {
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
    this.swing = this.addSwing();
    this.leaf?.add(place(plate, { position: [...PLATE_POSITION] }));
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
    const turned = (this.leaf?.rotation.y ?? 0) / OPEN_ANGLE;
    const current = this.swing[Math.round(turned * (this.swing.length - 1))];
    for (const collider of this.swing) {
      if (collider !== current) collider.enabled = false;
    }
    if (current.enabled) return;
    // The leaf passes through a player who is in its way, rather than trapping
    // them, and becomes solid once they have stepped aside
    const { collision, player } = this.room.world;
    const { x, y } = player.position;
    current.enabled = !collision.touches(current, x, y, PLAYER_RADIUS);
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

  private addSwing(): Collider[] {
    const { collision } = this.room.world;
    const { leaf } = this;
    if (!leaf) return [collision.add(this.group, { detail: "solid" })];
    const swing = Array.from({ length: SWING_STEPS + 1 }, (_, step) => {
      leaf.rotation.y = (OPEN_ANGLE * step) / SWING_STEPS;
      const collider = collision.add(leaf, { detail: "solid" });
      collider.enabled = step === 0;
      return collider;
    });
    leaf.rotation.y = 0;
    leaf.updateWorldMatrix(false, true);
    return swing;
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
