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
import type { Doorway } from "../engine/wall-light";
import { Brass } from "./brass";
import { addPile } from "./carpet";
import { CORRIDOR_LOOKS, type CorridorLookName, type Surface } from "./corridor-looks";
import { Door } from "./door";
import { Furniture } from "./furniture";
import { Lamp } from "./lamp";
import { layPicture, makeEndless, Plaster, type PlasterSurface } from "./plaster";
import { Room } from "./room";
import { DoorWood } from "./door-wood";
import { Twins } from "./twins";
import { Woodwork } from "./woodwork";

const PLASTERED = ["Wall", "Ceiling"] as const;
const MODEL_SURFACES = ["Floor", "Wall", "Ceiling"] as const;

/**
 * Where light gets out of the corridor. Each wall is between the surfaces of the
 * corridor and of the room behind it.
 */
export const DOORWAYS: readonly Doorway[] = [
  { axis: "z", wall: 3.03, from: 4.11, to: 4.97, height: 1.98 }, // statue room
  { axis: "z", wall: -0.03, from: 10.03, to: 10.89, height: 1.98 }, // token room
  { axis: "x", wall: 18.04, from: 1.03, to: 1.89, height: 1.98 }, // maze
];

/** The hub that every other room opens onto. */
export class Corridor extends Room {
  doors!: { statueRoom: Door; tokenRoom: Door; maze: Door };
  twins = new Group();
  /** The lamp that stays on when the twins appear below it. */
  twinsLamp!: Lamp;

  private ceilingLamps: Lamp[] = [];
  private materials = new Map<Surface, MeshStandardMaterial[]>();
  private textures = new Map<CorridorLookName, Record<Surface, Texture>>();
  private reliefs = new Map<CorridorLookName, Record<PlasterSurface, Texture>>();
  private mazeCover!: Mesh;
  private brass!: Brass;
  private plaster!: Plaster;
  private woodwork!: Woodwork;
  private doorWood!: DoorWood;
  private furniture!: Furniture;
  private twinsLook!: Twins;

  protected async build(): Promise<void> {
    const { assets, collision } = this.world;
    const [model, twins, furniture, pile, wear, wood] = await Promise.all([
      assets.model("/models/corridor/corridor.glb"),
      assets.model("/models/corridor/twins.glb"),
      assets.model("/models/corridor/furniture.glb"),
      assets.texture("/images/corridor/pile.webp", { anisotropy: 8 }),
      assets.texture("/images/corridor/brass-wear.webp", { anisotropy: 8 }),
      assets.texture("/images/corridor/woodwork.webp", { anisotropy: 8 }),
      this.loadLook("normal"),
    ]);
    this.group.add(model);
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(model);
    collision.add(model, { detail: "exact" });
    this.separateMaterials(model);
    for (const floor of this.materials.get("Floor") ?? []) addPile(floor, pile);
    this.plaster = new Plaster(wear);
    for (const surface of PLASTERED) {
      for (const material of this.materials.get(surface) ?? []) {
        this.plaster.treat(material, surface);
      }
    }

    this.woodwork = new Woodwork(wood);
    model.traverse((node) => {
      if (node instanceof Mesh && node.name.startsWith("Baseboard")) {
        this.woodwork.treatBaseboard(node);
      }
    });
    this.group.add(this.woodwork.createCornice([18, 3, 3]));

    this.furniture = new Furniture(furniture, this.woodwork);
    this.materials.set("Photos", [this.furniture.photos]);
    this.group.add(furniture);
    this.furniture.addTo(collision);

    this.twinsLook = new Twins(twins);
    this.twins = place(twins, { position: [14.5, 0, 1.5] });
    this.twins.visible = false;
    this.group.add(this.twins, this.createWriting());

    await this.addLampsAndDoors();
    this.brass = new Brass(wear);
    this.brass.age(this.group);
    this.doorWood = new DoorWood(wood, wear);
    this.group.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      if (node.name === "Door_M") this.doorWood.treat(node, -0.99);
      if (node.name === "Frame") this.doorWood.treat(node, 0, 1.99);
    });
    this.setLook("normal");
  }

  /** Fetch the textures of a look, so that setLook() can switch to it. */
  async loadLook(name: CorridorLookName): Promise<void> {
    const { textures, relief } = CORRIDOR_LOOKS[name];
    const [wall, ceiling] = await Promise.all(
      PLASTERED.map((surface) =>
        this.world.assets.texture(relief[surface], { flipY: true, anisotropy: 8 }),
      ),
    );
    this.reliefs.set(name, { Wall: wall, Ceiling: ceiling });
    const loaded = await Promise.all(
      Object.entries(textures).map(async ([surface, url]) => {
        const isInModel = ["Door", "Frame", "Photos"].includes(surface);
        const options = { flipY: !isInModel, anisotropy: 8 };
        return [surface, await this.world.assets.texture(url, options)];
      }),
    );
    const all = Object.fromEntries(loaded) as Record<Surface, Texture>;
    for (const surface of PLASTERED) {
      makeEndless(all[surface], false);
      makeEndless(this.reliefs.get(name)![surface], true);
    }
    this.textures.set(name, all);
  }

  setLook(name: CorridorLookName): void {
    const textures = this.textures.get(name);
    if (!textures) throw new Error(`corridor: look "${name}" is not loaded`);
    const { lamp, failing, carpet, brass, plaster, wood, rot } = CORRIDOR_LOOKS[name];
    this.plaster.setLook(plaster);
    this.brass.setLook(brass);
    this.woodwork.setLook(wood);
    this.doorWood.setLook({ rot, frost: wood.frost });
    this.furniture.setLook(name);
    for (const [surface, materials] of this.materials) {
      for (const material of materials) {
        // Only the first texture changes the shader. Later swaps keep the ones
        // that were prepared ahead of time.
        if (!material.map) material.needsUpdate = true;
        material.map = textures[surface];
        if (surface === "Wall" || surface === "Ceiling") {
          // A file that failed is an empty texture, which would turn the wall black
          const relief = this.reliefs.get(name)![surface];
          const normalMap = relief.image ? relief : null;
          if (!material.normalMap !== !normalMap) material.needsUpdate = true;
          material.normalMap = normalMap;
        }
        if (surface === "Redrum") material.emissiveMap = textures[surface];
      }
    }
    for (const floor of this.materials.get("Floor") ?? []) {
      floor.color.setScalar(carpet);
    }
    for (const door of Object.values(this.doors)) {
      door.setLook(textures.Door, textures.Frame, lamp);
    }
    for (const ceilingLamp of this.ceilingLamps) ceilingLamp.setLook(lamp);
    this.ceilingLamps[1].setFailing(failing);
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

  /** The twins have left the corridor, for the ending. */
  moveTwinsOutside(x: number, z: number): void {
    this.twins.position.set(x, 0, z);
    this.twinsLook.goOutside();
  }

  override update(): void {
    for (const door of Object.values(this.doors)) door.update();
    if (this.twins.visible) this.twinsLook.setLight(this.twinsLamp.level);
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
      if (surface === "Wall" || surface === "Ceiling") layPicture(node, surface);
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

    const [first, second, third, statueLamp, tokenLamp, mazeLamp] = await Promise.all([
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
        plate: "plate-416",
        position: [6, 0, 3],
        rotation: [0, 180, 0],
      }),
      Door.create(this, {
        lamp: tokenLamp,
        plate: "plate-417",
        locked: true,
        position: [9, 0, 0],
      }),
      Door.create(this, {
        lamp: mazeLamp,
        plate: "plate-exit",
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
