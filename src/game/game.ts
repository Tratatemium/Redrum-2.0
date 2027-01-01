import { AmbientLight } from "three";
import { Assets } from "../engine/assets";
import { Sounds } from "../engine/audio";
import { CollisionWorld } from "../engine/collision";
import { Engine } from "../engine/engine";
import { Emitter } from "../engine/events";
import { Interaction } from "../engine/interaction";
import { MouseLock } from "../engine/mouse-lock";
import { blockLightAtWalls } from "../engine/wall-light";
import { WarmUp } from "../engine/warm-up";
import { Player } from "../player/player";
import { Corridor, DOORWAYS } from "../world/corridor";
import { Glow } from "../world/glow";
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

/** Puts the parts together. Loading starts right away, play with `play()`. */
export class Game {
  readonly engine: Engine;
  readonly world: World;
  readonly mouse: MouseLock;
  readonly corridor: Corridor;
  readonly statueRoom: StatueRoom;
  readonly tokenRoom: TokenRoom;
  readonly maze: Maze;
  readonly rooms: RoomManager;
  private readonly stages: Stages<StageName>;
  private readonly zones: Zones;
  private readonly ambientLight = new AmbientLight(0xddcea7);
  /** From 0, a blackout, to 1. */
  private power = 1;

  constructor(canvas: HTMLCanvasElement) {
    blockLightAtWalls(DOORWAYS);
    const engine = new Engine(canvas);
    const collision = new CollisionWorld();
    const mouse = new MouseLock(canvas);
    const player = new Player(engine, collision, mouse);
    const events = new Emitter<GameEvents>();
    this.engine = engine;
    this.mouse = mouse;
    this.world = {
      assets: new Assets(),
      collision,
      events,
      interaction: new Interaction(engine, mouse),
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
    // The light that reaches everywhere fails with the lamps. Otherwise all but the
    // walls, which ignore it, would still show in a blackout.
    const updateAmbient = () => {
      this.ambientLight.intensity = this.rooms.active.ambient * this.power;
    };
    this.corridor.lamps.push(
      new Glow((level) => {
        this.power = level;
        updateAmbient();
      }),
    );
    updateAmbient();
    events.on("room-entered", (room) => {
      updateAmbient();
      this.corridor.setDimmed(room.dimsCorridor);
    });

    player.teleport(1, 1.5, -90);
    this.stages = this.load();
    engine.start((dt) => this.update(dt));
  }

  /** Resolves when the first room can be shown. */
  whenLoaded(): Promise<void> {
    return this.stages.whenReady("start");
  }

  /** Runs the whole game. Resolves when the player has escaped. */
  async play(): Promise<void> {
    await this.whenLoaded();
    this.mouse.enable();
    await this.world.player.screen.hide(0.6);
    await playStory({
      world: this.world,
      rooms: this.rooms.all,
      corridor: this.corridor,
      zones: this.zones,
      ambientLight: this.ambientLight,
      whenReady: (stage) => this.stages.whenReady(stage),
    });
    this.mouse.release();
  }

  private load(): Stages<StageName> {
    const { corridor, statueRoom, tokenRoom, maze } = this;
    const { assets, player, sounds } = this.world;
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
            after: () => {
              void sounds.preload("twins-breathing");
              void sounds.preload("music-decayed");
            },
          },
        ],
        [
          "maze",
          {
            load: () =>
              Promise.all([
                maze.load(),
                corridor.loadLook("frosted"),
                assets
                  .texture("/images/frost.webp")
                  .then((texture) => player.frost.setPicture(texture)),
              ]),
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
    // The cursor goes out with the lights, or it would be all there is to see in
    // a blackout
    this.engine.renderer.domElement.classList.toggle(
      "no-cursor",
      !player.canMove || this.power < 0.2,
    );
    for (const id of ["footsteps-normal", "footsteps-snow"] as const) {
      sounds.setPlaying(id, player.isWalking && this.rooms.active.footsteps === id);
    }
  }
}
