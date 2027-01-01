import gsap from "gsap";
import {
  AnimationMixer,
  CylinderGeometry,
  Line3,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Vector2,
  Vector3,
  type AnimationAction,
  type Object3D,
} from "three";
import { place, type Placement } from "../engine/transform";
import { Glow } from "./glow";
import { Lamp } from "./lamp";
import { Room } from "./room";
import { Soot } from "./soot";

const model = (name: string) => `/models/token-room/${name}.glb`;
const STEP = 20; // degrees per click

/** Each token on the table has to match the stone placed in the room. */
const TOKENS = [
  {
    symbol: "token-1",
    x: 0.351,
    solution: 100,
    stone: { position: [2.028, 1.448, 1.529], rotation: [90, 90, 0] },
    stoneSymbolTurn: 370,
  },
  {
    symbol: "token-2",
    x: -0.219,
    solution: 60,
    stone: { position: [1.022, 0.86, 0.731], rotation: [0, -110, 0] },
    stoneSymbolTurn: 330,
  },
  {
    symbol: "token-3",
    x: -0.788,
    solution: 40,
    stone: { position: [-3.92, 1.2, 3.271], rotation: [90, 90, 0] },
    stoneSymbolTurn: 310,
  },
] as const satisfies {
  symbol: string;
  x: number;
  solution: number;
  stone: Placement;
  stoneSymbolTurn: number;
}[];

const STAINS: Placement[] = [
  { position: [-3.946, 1.392, -2.164], scale: [1.3, 1.5, 1.5] },
  { position: [1.207, 1.465, 0.968], rotation: [0, -25, 0], scale: [0.93, 2, 1.67] },
  { position: [1.352, 1.465, -4.647], rotation: [0, 90, 0], scale: 4 },
];

/** Thin branches on the floor, which the player can step over. */
const BRANCHES = ["Object_10001", "Object_17", "Object_30", "Object_41"];

/** tools/chimney.py builds it around the hole in the slanted wall. */
const CHIMNEY: Placement = { position: [-1.32, 0, 4.24], rotation: [0, 142.64, 0] };
/** Makes room for the chimney beside the table with the candles. */
const TABLE_SHIFT = new Vector3(0.239, 0, 0.182);
/**
 * The chimney's opening, along the floor. Behind it is a nook with the third
 * stone. It is less than 1.4 m high, so the player has to duck.
 */
const NOOK_OPENING = new Line3(
  new Vector3(-1.32, 0, 4.265),
  new Vector3(-2.67, 0, 3.235),
);
/** Towards the inside of the nook. */
const NOOK_INWARDS = new Vector3(-0.607, 0, 0.795);
/** Just below the top of the opening. */
const NOOK_HEIGHT = 1.35;
/** Seconds in the nook before the lurker appears, enough to find the stone. */
const LURKER_DELAY = 1.5;
/** Its head, hands and chest, to tell whether the player would see it appear. */
const LURKER_BODY = [
  new Vector3(-2.18, 1.3, 4.68),
  new Vector3(-0.68, 1.81, 5.12),
  new Vector3(-1.74, 2.75, 4.45),
  new Vector3(-1.45, 1.79, 4.51),
];

/** Just in front of the chimney's back wall, and facing into it. */
const SOOT: Placement = { position: [-1.3, 0, 5.165], rotation: [0, 180, 0] };
/** The line along which the lurker's body comes out of that wall. */
const LURKER_SEAM = [
  new Vector2(-0.7, 1.95),
  new Vector2(-0.3, 1.4),
  new Vector2(0.3, 1.3),
  new Vector2(0.75, 1.2),
] as const;

/** Second puzzle: turn the tokens on the table to match the stones around. */
export class TokenRoom extends Room {
  private mixers: AnimationMixer[] = [];
  private angles: number[] = TOKENS.map(() => 0);
  private tableLight!: PointLight;
  /** What disappears once the puzzle is solved. */
  private visions: Object3D[] = [];
  private crawler!: Object3D;
  private lurker!: Object3D;
  private lurkerActions: AnimationAction[] = [];
  private readonly soot = new Soot(LURKER_SEAM, -1.07, 1.6);
  private scares = { crawlerGone: false, lurkerSeen: false };
  private secondsInNook = 0;
  private readonly playerSpot = new Vector3(); // in the room, on the floor
  private readonly point = new Vector3();
  private solved = false;

  protected async build(): Promise<void> {
    this.group.position.set(8, 0, -4.76);
    this.group.rotation.y = Math.PI;
    await Promise.all([
      this.addInterior(),
      this.addVisions(),
      this.addStones(),
      this.addTable(),
    ]);
  }

  override update(dt: number): void {
    for (const mixer of this.mixers) mixer.update(dt);
    this.soot.update(dt);
    if (!this.isActive) return;
    const { position } = this.world.player;
    this.group.worldToLocal(this.playerSpot.set(position.x, 0, position.y));
    this.updateCrouch();
    this.updateScares(position.y, dt);
  }

  override onLeave(): void {
    this.world.player.crouch = 0;
    this.world.sounds.stopAllAt(this.group);
  }

  private async addInterior(): Promise<void> {
    const { assets, collision } = this.world;
    const [interior, chimney, candles, ink, inkTrail] = await Promise.all([
      assets.model(model("room")),
      assets.model(model("chimney")),
      assets.model(model("candles-set")),
      assets.model(model("ink")),
      assets.model(model("ink-trail")),
    ]);
    const room = place(interior, { position: [0, 0, -3.7], rotation: [0, 180, 0] });
    this.group.add(
      room,
      place(chimney, CHIMNEY),
      place(candles, { position: [-0.47, 0.774, 4.492], scale: 1.5 }),
      place(ink, {
        position: [-1.946, 0.153, 5.171],
        rotation: [0, 90, 0],
        scale: 1.5,
      }),
      place(inkTrail, { position: [4.892, 1.261, -0.312], scale: 2 }),
    );
    this.animate(candles);
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(interior);
    const floor = interior.getObjectByName("Plane001") as Mesh;
    (floor.material as MeshStandardMaterial).map!.anisotropy = 8; // sharp far away
    const table = interior.getObjectByName("ConsoleTable_ConsoleTable_0")!;
    const spot = this.group.worldToLocal(table.getWorldPosition(new Vector3()));
    this.group.localToWorld(spot.add(TABLE_SHIFT));
    table.position.copy(table.parent!.worldToLocal(spot));
    table.updateWorldMatrix(true, true);
    collision.add(interior, { except: BRANCHES, maxHeight: NOOK_HEIGHT });
    collision.add(chimney, { detail: "exact", maxHeight: NOOK_HEIGHT });
    await Promise.all([
      Lamp.create(this, {
        type: "ceiling",
        position: [-2.892, 3, -1.013],
        parent: room,
      }),
      Lamp.create(this, {
        type: "ceiling",
        position: [1.801, 3, -4.066],
        parent: room,
      }),
    ]);
  }

  private async addVisions(): Promise<void> {
    const { assets } = this.world;
    const [crawler, lurker, ...stains] = await Promise.all([
      assets.model(model("ghost")),
      assets.model(model("ghost")),
      ...STAINS.map(() => assets.model(model("stains"))),
    ]);
    this.crawler = place(crawler, {
      position: [-4.837, 2.471, 4.656],
      rotation: [190, 0, 267.35],
      scale: 0.02,
    });
    this.lurker = place(lurker, {
      // Partly in the back wall, where no elbow sticks out of it on its own,
      // and beside the way out, so that the player can get past
      position: [-0.378, 2.703, 4.456],
      rotation: [190, 50, -10.03],
      scale: 0.02,
    });
    this.lurker.visible = false;
    this.visions = [
      this.crawler,
      this.lurker,
      ...stains.map((stain, i) => place(stain, STAINS[i])),
    ];
    this.group.add(...this.visions, place(this.soot, SOOT));

    this.animate(crawler);
    this.lurkerActions = this.animate(lurker);
    for (const action of this.lurkerActions) action.paused = true;
    gsap.to(this.crawler.position, {
      x: -3.945,
      y: 2.371,
      z: 4.756,
      duration: 8,
      ease: "sine.inOut",
      yoyo: true,
      repeat: -1,
    });
  }

  private async addStones(): Promise<void> {
    for (const token of TOKENS) {
      const stone = await this.createToken(token.symbol, 0.06, token.stoneSymbolTurn);
      this.group.add(place(stone, token.stone));
    }
  }

  private async addTable(): Promise<void> {
    const { assets, collision, interaction } = this.world;
    const [tableModel, lampModel] = await Promise.all([
      assets.model(model("old-table")),
      assets.model(model("vintage-lamp")),
    ]);
    const table = place(tableModel, {
      position: [-3.338, 0.324, -2.217],
      rotation: [0, 270, 0],
      scale: [1, 0.75, 1],
    });
    const lamp = place(lampModel, { position: [0.8, 0.5, 0], scale: 0.15 });
    this.group.add(table);
    table.add(lamp);
    this.animate(lampModel);
    collision.add(tableModel);

    this.tableLight = new PointLight(0xff0000, 2, 2.18, 1);
    this.tableLight.position.set(-6.569, 2.79, 1.404);
    const { intensity } = this.tableLight;
    const light = this.addLight(this.tableLight, lamp);
    const bulbs = new Map<MeshStandardMaterial, number>();
    lampModel.traverse((node) => {
      if (!(node instanceof Mesh) || !node.material.emissiveMap) return;
      bulbs.set(node.material, node.material.emissiveIntensity);
    });
    // The candles have no need of electricity, and keep burning
    this.lamps.push(
      new Glow((level) => {
        light.intensity = intensity * level;
        for (const [bulb, glow] of bulbs) bulb.emissiveIntensity = glow * level;
      }),
    );

    await Promise.all(
      TOKENS.map(async ({ symbol, x }, index) => {
        const token = place(await this.createToken(symbol, 0.051, 90), {
          position: [x, 0.601, 0],
        });
        table.add(token);
        interaction.add(token, () => this.turn(index, token));
      }),
    );
  }

  private turn(index: number, token: Object3D): void {
    if (this.solved) return;
    this.world.sounds.playAt("token-turn", token);
    this.angles[index] += STEP;
    gsap.to(token.rotation, {
      y: MathUtils.degToRad(this.angles[index]),
      duration: 0.15,
      ease: "power2.out",
      overwrite: true,
    });
    if (TOKENS.some(({ solution }, i) => this.angles[i] % 360 !== solution)) return;
    this.solved = true;
    this.tableLight.color.set(0xffffff);
    for (const vision of this.visions) vision.visible = false;
    this.soot.vanish();
    this.world.events.emit("tokens-solved");
  }

  /**
   * Duck near the opening. This depends only on the distance, not on time, so
   * that the view can't go through the wall however fast the player moves.
   */
  private updateCrouch(): void {
    NOOK_OPENING.closestPointToPoint(this.playerSpot, true, this.point);
    const distance = this.point.distanceTo(this.playerSpot);
    this.world.player.crouch = 1 - MathUtils.smoothstep(distance, 0.4, 1.4);
  }

  private updateScares(z: number, dt: number): void {
    const { scares } = this;
    if (this.solved) return;
    if (!scares.crawlerGone && z < -4) {
      scares.crawlerGone = true;
      this.crawler.visible = false;
    }
    if (scares.lurkerSeen) return;
    const depth = this.point
      .subVectors(this.playerSpot, NOOK_OPENING.start)
      .dot(NOOK_INWARDS);
    if (depth < 0) return;
    this.secondsInNook += dt;
    // Appear behind the player's back, so that they hear it, turn, and it's there
    if (this.secondsInNook > LURKER_DELAY && this.isLurkerOutOfView()) {
      scares.lurkerSeen = true;
      this.lurker.visible = true;
      this.soot.appear();
      for (const action of this.lurkerActions) action.paused = false;
      this.world.sounds.playAt("lurker", this.lurker);
    }
  }

  private isLurkerOutOfView(): boolean {
    const { playerSpot, point } = this;
    return LURKER_BODY.every((part) => {
      // Nor should it appear right on top of the player
      if (Math.hypot(part.x - playerSpot.x, part.z - playerSpot.z) < 0.6) return false;
      this.group.localToWorld(point.copy(part));
      return !this.world.player.isLookingAt(point, 80);
    });
  }

  private async createToken(
    symbol: string,
    height: number,
    turn: number,
  ): Promise<Object3D> {
    const token = new Mesh(
      new CylinderGeometry(0.25, 0.25, 0.1, 36),
      new MeshStandardMaterial({ color: 0x3d0202, roughness: 0.5 }),
    );
    token.add(
      place(await this.world.assets.model(model(symbol)), {
        position: [0, height, 0],
        rotation: [0, turn, 90],
        scale: 0.5,
      }),
    );
    return token;
  }

  private animate(animated: Object3D): AnimationAction[] {
    const mixer = new AnimationMixer(animated);
    this.mixers.push(mixer);
    return animated.animations.map((clip) => mixer.clipAction(clip).play());
  }
}
