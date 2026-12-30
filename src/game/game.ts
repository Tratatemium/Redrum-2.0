import { AmbientLight } from "three";
import { Assets } from "../engine/assets";
import { Sounds } from "../engine/audio";
import { CollisionWorld } from "../engine/collision";
import { Engine } from "../engine/engine";
import { Emitter } from "../engine/events";
import { Interaction } from "../engine/interaction";
import { Vr } from "../engine/vr";
import { WarmUp } from "../engine/warm-up";
import { Player } from "../player/player";
import { Corridor } from "../world/corridor";
import { Maze } from "../world/maze";
import type { World } from "../world/room";
import { RoomManager } from "../world/room-manager";
import { StatueRoom } from "../world/statue-room";
import { TokenRoom } from "../world/token-room";
import type { GameEvents } from "./events";
import { SOUNDS } from "./sounds";
import { Stages } from "./stages";
import { playStory, type StageName } from "./story";
import { Zones } from "./zones";

const AMBIENT = 0.05;
const AMBIENT_STATUE_ROOM = 0.5;

/** Puts the parts together. Loading starts right away, play with `play()`. */
export class Game {
  readonly engine: Engine;
  readonly world: World;
  readonly vr: Vr;
  readonly corridor: Corridor;
  readonly statueRoom: StatueRoom;
  readonly tokenRoom: TokenRoom;
  readonly maze: Maze;
  readonly rooms: RoomManager;
  private readonly stages: Stages<StageName>;
  private readonly zones: Zones;
  private readonly ambientLight = new AmbientLight(0xddcea7, AMBIENT);

  constructor(canvas: HTMLCanvasElement) {
    const engine = new Engine(canvas);
    const collision = new CollisionWorld();
    const player = new Player(engine, collision);
    const events = new Emitter<GameEvents>();
    this.engine = engine;
    this.vr = new Vr(engine, player.rig);
    this.world = {
      assets: new Assets(),
      collision,
      events,
      interaction: new Interaction(engine, player.rig),
      player,
      sounds: new Sounds(engine.camera, SOUNDS),
    };
    this.zones = new Zones(player);
    engine.scene.add(this.ambientLight);

    const { world } = this;
    this.corridor = new Corridor(world);
    this.statueRoom = new StatueRoom(world);
    this.tokenRoom = new TokenRoom(world);
    this.maze = new Maze(world);
    this.rooms = new RoomManager(engine.scene, world, this.corridor, [
      this.maze,
      this.tokenRoom,
      this.statueRoom,
    ]);
    events.on("room-entered", (room) => {
      const inStatueRoom = room === this.statueRoom;
      this.ambientLight.intensity = inStatueRoom ? AMBIENT_STATUE_ROOM : AMBIENT;
      this.corridor.setDimmed(inStatueRoom);
    });

    player.teleport(1, 1.5, -90);
    this.stages = this.load();
    engine.start((dt) => this.update(dt));
  }

  /** Runs the whole game. Resolves when the player has escaped. */
  async play(): Promise<void> {
    const { screen } = this.world.player;
    await this.stages.whenReady("start");
    await screen.hide(0.6);
    screen.clearPicture();
    await playStory({
      world: this.world,
      rooms: [this.corridor, this.statueRoom, this.tokenRoom, this.maze],
      corridor: this.corridor,
      zones: this.zones,
      ambientLight: this.ambientLight,
      whenReady: (stage) => this.stages.whenReady(stage),
    });
    await this.vr.exit();
  }

  whenReady(stage: StageName): Promise<void> {
    return this.stages.whenReady(stage);
  }

  private load(): Stages<StageName> {
    const { corridor, statueRoom, tokenRoom, maze } = this;
    const { assets, player, sounds } = this.world;
    void assets
      .texture("/images/loading.webp")
      .then((texture) => player.screen.setPicture(texture));

    const warmUp = new WarmUp(this.engine);
    return new Stages<StageName>(
      [
        [
          "start",
          {
            load: async () => {
              await Promise.all([corridor.load(), statueRoom.load()]);
              statueRoom.door = corridor.doors.statueRoom;
              tokenRoom.door = corridor.doors.tokenRoom;
              maze.door = corridor.doors.maze;
            },
          },
        ],
        [
          "token-room",
          {
            load: () => Promise.all([tokenRoom.load(), corridor.loadLook("decayed")]),
            after: () => void sounds.preload("music-decayed"),
          },
        ],
        [
          "maze",
          {
            load: () => Promise.all([maze.load(), corridor.loadLook("frosted")]),
            after: () => void sounds.preload("music-frosted"),
          },
        ],
      ],
      (gentle) =>
        warmUp.run(assets.textures, this.rooms.lightingViews([player.rig]), gentle),
    );
  }

  private update(dt: number): void {
    const { interaction, player, sounds } = this.world;
    player.update(dt);
    this.zones.update();
    this.rooms.update(dt);
    interaction.update();
    for (const id of ["footsteps-normal", "footsteps-snow"] as const) {
      sounds.setPlaying(id, player.isWalking && this.rooms.active.footsteps === id);
    }
  }
}
