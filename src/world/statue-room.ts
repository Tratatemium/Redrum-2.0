import gsap from "gsap";
import {
  Box3,
  MathUtils,
  Mesh,
  NoColorSpace,
  Object3D,
  PointLight,
  RepeatWrapping,
  SpotLight,
  Vector3,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Texture,
} from "three";
import { place, type Placement, type Vec3 } from "../engine/transform";
import { Brass } from "./brass";
import { DustSheet, OUT_OF_VIEW, type Spot } from "./dust-sheet";
import { Fire } from "./fire";
import { Glow } from "./glow";
import { Lamp } from "./lamp";
import { Room, type RoomLight } from "./room";
import { createRug } from "./rug";

const STATUE_MODEL = "/models/statue-room/statue.glb";
const STEP = 45; // degrees per click
const SOLVED_ANGLE = 90;

const PIECES = [
  { node: "statue-head", angle: 180, sound: "stone-heavy" },
  { node: "statue-torso", angle: -90, sound: "stone-light" },
  { node: "statue-legs", angle: 135, sound: "stone-heavy" },
] as const;

/** Turns the hotel's coordinates, which the interior is made in, into the room's. */
const IN_HOTEL: Placement = { position: [7.6, 0, -4.524], rotation: [0, -90, 0] };
/** The pictures on the west wall make room for the fireplace. */
const PICTURES = {
  SM_Painting_a: [0.35, 1.8, 7.6],
  Back_3_0: [0.11, 1.55, 4.9],
} as const satisfies Record<string, Vec3>;
/** Just in front of the fire, low enough for the statue's shadow to loom. */
const FIRELIGHT: Vec3 = [0.62, 0.85, 7.6];

const STATUE: Spot = [4.52, 7.6];
/** Where the tall sheet stands after each correct piece. The last is by the door. */
const SHEET_SPOTS: readonly Spot[] = [
  [8.1, 11.1],
  [6.9, 9.6],
  [6.3, 5.5],
  [2.9, 3.95],
];
/** Where the knocking comes from, behind the panelling. */
const KNOCKS: readonly Vec3[] = [
  [8.97, 0.6, 9.8],
  [0.07, 0.6, 5.2],
];
/** From the door towards the statue, just clear of the door when it opens. */
const RUG: Placement = { position: [4.52, 0, 5.34], rotation: [0, 2, 0] };
const PORTRAIT: Vec3 = [5.24, 1.35, 12.03];
/** The floor boards are the token room's, at the same size. In metres. */
const FLOOR_SIZE = 9;
const FLOOR_REPEAT = 2.88;

/** First puzzle: turn the pieces of the statue until they line up. */
export class StatueRoom extends Room {
  override readonly ambient = 0.3;
  override readonly dimsCorridor = true;
  private statueLamp!: Lamp;
  private fire!: Fire;
  private firelight!: RoomLight<SpotLight>;
  private angles: number[] = PIECES.map(({ angle }) => angle);
  private solved = false;
  /** Pieces that have been right at some point. Each one sets something off. */
  private found = new Set<number>();
  private sheet!: DustSheet;
  private knocks: Object3D[] = [];
  private portrait: MeshStandardMaterial | null = null;
  private blindPortrait!: Texture;
  private readonly point = new Vector3();

  protected async build(): Promise<void> {
    const { assets, collision, interaction } = this.world;
    this.group.position.set(4.524, 0, 7.6);
    this.group.rotation.y = Math.PI / 2;

    const statue = place(null, { position: [0, -0.9, 0] });
    this.group.add(statue);
    const [room, interior, furniture, base, wear, lamp, ...pieces] = await Promise.all([
      assets.model("/models/statue-room/room.glb"),
      assets.model("/models/statue-room/interior.glb"),
      assets.model("/models/statue-room/furniture.glb"),
      assets.model(STATUE_MODEL, "statue-bottom"),
      assets.texture("/images/corridor/brass-wear.webp", { anisotropy: 8 }),
      Lamp.create(this, {
        type: "chandelier",
        look: "red",
        position: [0, 4.276, 0], // on the ceiling's rose
        parent: statue,
      }),
      ...PIECES.map(({ node }) => assets.model(STATUE_MODEL, node)),
    ]);
    this.statueLamp = lamp;
    // The same old brass as in the corridor
    const brass = new Brass(wear);
    brass.setLook({ patina: 0.4, frost: 0 });
    brass.age(statue);

    await this.layFloor(room);
    const inHotel = place(interior, IN_HOTEL);
    inHotel.add(furniture);
    await this.layRug(room, inHotel);
    this.group.add(room, inHotel);
    for (const model of [room, interior, furniture]) setShadows(model, { cast: false });
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(room);
    // The interior has a higher ceiling, and wallpaper and panelling over the walls.
    // If it failed to load, the room keeps its own.
    if (interior.getObjectByName("ceiling")) {
      room.getObjectByName("roof")?.removeFromParent();
    }
    for (const [name, position] of Object.entries(PICTURES)) {
      moveMiddle(room.getObjectByName(name), new Vector3(...position));
    }
    collision.add(room);
    if (interior.getObjectByName("wallpaper")) {
      room.getObjectByName("wall")?.removeFromParent();
    }
    collision.add(interior);
    collision.add(furniture, { detail: "exact" });

    statue.add(place(base, { position: [0, 0.9, 0], rotation: [0, 90, 0] }));
    setShadows(base, { cast: true });
    pieces.forEach((model, index) => {
      const { angle } = PIECES[index];
      const piece = place(model, { position: [0, 0.9, 0], rotation: [0, angle, 0] });
      setShadows(model, { cast: true });
      statue.add(piece);
      interaction.add(piece, () => this.turn(index, piece));
    });
    collision.addCircle(this.group.position.x, this.group.position.z, 0.42);

    this.addFire(interior, inHotel);
    await this.addScares(room, inHotel);
    this.addShadeLamp(inHotel, [8.5, 1.5, 6.93], 1.5, 4.5);
    this.addShadeLamp(inHotel, [5.72, 0.98, 11.72], 0.35, 2.2);
  }

  override update(dt: number): void {
    this.fire.update(dt);
    if (this.isActive) this.updateScares();
  }

  override onShown(): void {
    this.redrawShadows();
  }

  private turn(index: number, piece: Object3D): void {
    if (this.solved || gsap.isTweening(piece.rotation)) return;
    this.world.sounds.play(PIECES[index].sound);
    this.angles[index] -= STEP;
    gsap.to(piece.rotation, {
      y: MathUtils.degToRad(this.angles[index]),
      duration: 1,
      ease: "power2.out",
      onUpdate: () => this.redrawShadows(),
      onComplete: () => this.check(index),
    });
  }

  private async addScares(room: Object3D, inHotel: Object3D): Promise<void> {
    const { assets } = this.world;
    const [tall, armchair, table, blindPortrait] = await Promise.all([
      assets.model("/models/statue-room/sheet-tall.glb"),
      assets.model("/models/statue-room/sheet-armchair.glb"),
      assets.model("/models/statue-room/sheet-table.glb"),
      assets.texture("/images/statue-room/portrait-blind.webp", { flipY: false }),
    ]);
    const mover = place(tall);
    inHotel.add(
      mover,
      place(armchair, { position: [1.75, 0, 9.7], rotation: [0, 150, 0] }),
      place(table, { position: [6.75, 0, 3.85] }),
    );
    for (const model of [tall, armchair, table]) setShadows(model, { cast: true });
    for (const model of [armchair, table]) this.world.collision.add(model);
    this.sheet = new DustSheet(this.world, mover, SHEET_SPOTS, STATUE);

    for (const position of KNOCKS) {
      const knock = place(null, { position });
      inHotel.add(knock);
      this.knocks.push(knock);
    }

    this.blindPortrait = blindPortrait;
    const portrait = room.getObjectByName("Witch_01_Linum_low_OldPortraitWitch_01_0");
    if (portrait instanceof Mesh) {
      this.portrait = portrait.material = portrait.material.clone();
    }
  }

  /** A piece is right for the first time: the hotel answers. */
  private answer(): void {
    const knock = this.knocks[this.found.size - 1];
    if (knock) this.world.sounds.playAt("knock", knock);
    for (const lamp of this.lamps) void lamp.flicker(0.6);
    this.sheet.advance();
  }

  /** Everything here only happens while the player looks elsewhere. */
  private updateScares(): void {
    if (this.sheet.update()) this.redrawShadows();
    if (this.found.size > 0 && this.portrait && !this.isSeen(PORTRAIT)) {
      this.portrait.map = this.blindPortrait;
      this.portrait = null; // once is enough
    }
  }

  private isSeen(position: Vec3): boolean {
    return this.world.player.isLookingAt(this.point.set(...position), OUT_OF_VIEW);
  }

  private check(turned: number): void {
    const aligned = this.angles.every(
      (angle) => MathUtils.euclideanModulo(angle, 360) === SOLVED_ANGLE,
    );
    const isRight =
      MathUtils.euclideanModulo(this.angles[turned], 360) === SOLVED_ANGLE;
    if (isRight && !this.found.has(turned) && !this.solved) {
      this.found.add(turned);
      if (!aligned) this.answer();
    }
    if (!aligned || this.solved) return;
    this.solved = true;
    this.sheet.advance();
    this.statueLamp.setLook("normal");
    this.fire.flare();
    this.world.sounds.play("heres-johnny");
    this.world.events.emit("statue-solved");
  }

  private redrawShadows(): void {
    this.firelight.light.shadow.needsUpdate = true;
  }

  private async layFloor(room: Object3D): Promise<void> {
    const [boards, relief, wear] = await Promise.all(
      ["floor", "floor-relief", "floor-wear"].map((name) =>
        this.world.assets.texture(`/images/statue-room/${name}.webp`, {
          flipY: false,
          anisotropy: 8, // sharp far away
        }),
      ),
    );
    const floor = room.getObjectByName("floor");
    if (!(floor instanceof Mesh)) return;
    for (const texture of [boards, relief]) {
      texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.repeat.setScalar(FLOOR_SIZE / FLOOR_REPEAT);
      texture.rotation = Math.PI / 2; // away from the door, like in the token room
    }
    relief.colorSpace = wear.colorSpace = NoColorSpace;
    const material = (floor.material as MeshStandardMaterial).clone();
    material.map = boards;
    material.normalMap = relief.image ? relief : null; // empty if it failed to load
    material.normalScale.set(1, -1); // because the picture isn't flipped
    material.roughnessMap = wear.image ? wear : null; // covers the whole floor once
    material.roughness = 1;
    material.metalnessMap = null;
    material.metalness = 0;
    floor.material = material;
  }

  /** Real wool in place of the flat picture of a rug in the room's model. */
  private async layRug(room: Object3D, inHotel: Object3D): Promise<void> {
    const flat = room.getObjectByName("Plane");
    const pile = await this.world.assets.texture("/images/corridor/pile.webp", {
      anisotropy: 8,
    });
    if (!(flat instanceof Mesh)) return;
    const { map, normalMap } = flat.material as MeshStandardMaterial;
    if (!map) return;
    map.anisotropy = 8;
    flat.removeFromParent();
    inHotel.add(place(createRug(map, normalMap, pile), RUG));
  }

  /** The fire throws the statue's shadow onto the opposite wall. */
  private addFire(interior: Object3D, inHotel: Object3D): void {
    const light = new SpotLight(0xff7a2e, 1, 12, MathUtils.degToRad(50), 0.5, 0.7);
    light.position.set(...FIRELIGHT);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.bias = -0.001;
    // Shadows are only redrawn when something has moved
    light.shadow.autoUpdate = false;
    this.firelight = this.addLight(light, inHotel);
    light.target.position.set(4.52, 1.05, 7.6);
    this.lightGroup.add(light.target);

    const embers = interior.getObjectByName("embers") as Mesh | undefined;
    // The asset script lets it share a material with the rest of the fireplace
    const material = new MeshBasicMaterial({ vertexColors: true });
    if (embers) embers.material = material;
    this.fire = new Fire(this.firelight, material);
    inHotel.add(
      place(this.fire, { position: [0.27, 0.16, 7.6], rotation: [0, 90, 0] }),
    );
    this.lamps.push(new Glow((level) => this.fire.setPower(level)));
    this.redrawShadows();
  }

  /** The light of a lamp that is part of the room's model. */
  private addShadeLamp(
    inHotel: Object3D,
    position: Vec3,
    intensity: number,
    distance: number,
  ): void {
    const light = new PointLight(0xffc27a, intensity, distance, 1.5);
    light.position.set(...position);
    const roomLight = this.addLight(light, inHotel);
    this.lamps.push(new Glow((level) => (roomLight.intensity = intensity * level)));
  }
}

/** Move a mesh so that its middle is at a point in the hotel. */
function moveMiddle(mesh: Object3D | undefined, point: Vector3): void {
  if (!mesh?.parent) return;
  const { parent } = mesh;
  const from = new Box3().setFromObject(mesh).getCenter(new Vector3());
  mesh.position.add(parent.worldToLocal(point).sub(parent.worldToLocal(from)));
  mesh.updateWorldMatrix(true, true);
}

function setShadows(root: Object3D, { cast }: { cast: boolean }): void {
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = cast;
    node.receiveShadow = true;
  });
}
