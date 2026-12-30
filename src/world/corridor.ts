import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { place, type Vec3 } from "../engine/transform";
import {
  CORRIDOR_LOOKS,
  type CorridorLookName,
  type Surface,
} from "./corridor-looks";
import { Door } from "./door";
import { Lamp } from "./lamp";
import { Room } from "./room";

const MODEL_SURFACES = ["Floor", "Wall", "Ceiling", "Baseboard"] as const;

/** The hub that every other room opens onto. */
export class Corridor extends Room {
  doors!: { statueRoom: Door; tokenRoom: Door; maze: Door };
  twins = new Group();
  /** The lamp that stays on when the twins appear below it. */
  twinsLamp!: Lamp;

  private ceilingLamps: Lamp[] = [];
  private materials = new Map<Surface, MeshStandardMaterial[]>();
  private textures = new Map<CorridorLookName, Record<Surface, Texture>>();
  private mazeCover!: Mesh;

  protected async build(): Promise<void> {
    const { assets, collision } = this.world;
    const [model, twins] = await Promise.all([
      assets.model("/models/corridor/Corridor_01.glb"),
      assets.model("/models/corridor/Twins.glb"),
      this.loadLook("normal"),
    ]);
    this.group.add(model);
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(model);
    collision.add(model, { detail: "exact" });
    this.separateMaterials(model);

    twins.traverse((node) => {
      // Prepared for the ending, where they fade in
      if (node instanceof Mesh) node.material.transparent = true;
    });
    this.twins = place(twins, { position: [14.5, 0, 1.5] });
    this.twins.visible = false;
    this.group.add(this.twins, this.createWriting());

    await this.addLampsAndDoors();
    this.setLook("normal");
  }

  /** Fetch the textures of a look, so that setLook() can switch to it. */
  async loadLook(name: CorridorLookName): Promise<void> {
    const { textures } = CORRIDOR_LOOKS[name];
    const loaded = await Promise.all(
      Object.entries(textures).map(async ([surface, url]) => {
        const isDoor = surface === "Door" || surface === "Frame";
        const options = { flipY: !isDoor, anisotropy: 8 };
        return [surface, await this.world.assets.texture(url, options)];
      }),
    );
    this.textures.set(name, Object.fromEntries(loaded));
  }

  setLook(name: CorridorLookName): void {
    const textures = this.textures.get(name);
    if (!textures) throw new Error(`corridor: look "${name}" is not loaded`);
    const { lamp } = CORRIDOR_LOOKS[name];
    for (const [surface, materials] of this.materials) {
      for (const material of materials) {
        // Only the first texture changes the shader. Later swaps keep the ones
        // that were prepared ahead of time.
        if (!material.map) material.needsUpdate = true;
        material.map = textures[surface];
        if (surface === "Redrum") material.emissiveMap = textures[surface];
      }
    }
    for (const door of Object.values(this.doors)) {
      door.setLook(textures.Door, textures.Frame, lamp);
    }
    for (const ceilingLamp of this.ceilingLamps) ceilingLamp.setLook(lamp);
  }

  /** Keep the corridor's light from shining far into the statue room. */
  setDimmed(dimmed: boolean): void {
    for (const { light } of this.ceilingLamps) {
      if (!light) continue;
      light.light.distance = dimmed ? 4 : 6;
      light.light.decay = dimmed ? 2 : 1;
    }
  }

  /** Until the corridor freezes over, nothing shows behind the last door. */
  revealMaze(): void {
    this.mazeCover.visible = false;
  }

  override update(): void {
    for (const door of Object.values(this.doors)) door.update();
  }

  /** Give each surface materials of its own, so that they can be changed. */
  private separateMaterials(model: Object3D): void {
    const copies = new Map<string, MeshStandardMaterial>();
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const surface = MODEL_SURFACES.find((name) => node.name.startsWith(name));
      if (!surface) return;
      const original = node.material as Material;
      const key = surface + original.uuid;
      let copy = copies.get(key);
      if (!copy) {
        copy = original.clone() as MeshStandardMaterial;
        copies.set(key, copy);
        this.materials.set(surface, [...(this.materials.get(surface) ?? []), copy]);
      }
      node.material = copy;
    });
  }

  private createWriting(): Object3D {
    const material = new MeshStandardMaterial({
      emissive: 0x5c221a,
      emissiveIntensity: 4,
      roughness: 0.5,
      transparent: true,
      alphaTest: 0.1,
    });
    this.materials.set("Redrum", [material]);
    return place(new Mesh(new PlaneGeometry(2, 0.523), material), {
      position: [10.5, 1.2, 2.999],
      rotation: [0, 180, 20],
    });
  }

  private async addLampsAndDoors(): Promise<void> {
    const ceiling = (x: number) =>
      Lamp.create(this, { type: "ceiling", position: [x, 3, 1.5] });
    const wall = (position: Vec3, turn: number) =>
      Lamp.create(this, { type: "wall", position, rotation: [0, turn, 0] });

    const [first, second, third, statueLamp, tokenLamp, mazeLamp] =
      await Promise.all([
        ceiling(4.5),
        ceiling(9),
        ceiling(13.5),
        wall([3.5, 1.6, 3], 180),
        wall([9.5, 1.6, 0], 0),
        wall([18, 1.6, 0.5], -90),
      ]);
    this.ceilingLamps = [first, second, third];
    this.twinsLamp = third;

    const [statueRoom, tokenRoom, maze] = await Promise.all([
      Door.create(this, {
        lamp: statueLamp,
        position: [6, 0, 3],
        rotation: [0, 180, 0],
      }),
      Door.create(this, { lamp: tokenLamp, locked: true, position: [9, 0, 0] }),
      Door.create(this, {
        lamp: mazeLamp,
        locked: true,
        position: [18, 0, 0],
        rotation: [0, -90, 0],
      }),
    ]);
    this.doors = { statueRoom, tokenRoom, maze };

    this.mazeCover = new Mesh(
      new PlaneGeometry(2, 3),
      new MeshStandardMaterial({ color: 0x000000, roughness: 0.5 }),
    );
    this.group.add(
      place(this.mazeCover, { position: [18.11, 1, 1.5], rotation: [0, -90, 90] }),
    );
  }
}
