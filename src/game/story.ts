import gsap from "gsap";
import { Mesh, type AmbientLight } from "three";
import type { Corridor } from "../world/corridor";
import type { Room, World } from "../world/room";
import type { Zone, Zones } from "./zones";

export type StageName = "start" | "token-room" | "maze";

const ZONES = {
  corridorAfterStatue: { center: [5.6, 1.5], size: [0.1, 3] },
  corridorAfterTokens: { center: [10.5, 0.1], size: [3, 0.1] },
  mazeEnd: { center: [32.8, -0.5], size: [0.1, 3] },
} satisfies Record<string, Zone>;

const FROST = "#EAF6FF";
const wait = async (seconds: number) => {
  await gsap.delayedCall(seconds, () => {});
};

export interface StoryOptions {
  world: World;
  rooms: readonly Room[];
  corridor: Corridor;
  zones: Zones;
  ambientLight: AmbientLight;
  whenReady(stage: StageName): Promise<void>;
}

/** The game from beginning to end. Resolves when the player has escaped. */
export async function playStory(options: StoryOptions): Promise<void> {
  const { world, corridor, zones, whenReady } = options;
  const { events, player, sounds } = world;
  const solved = (event: "statue-solved" | "tokens-solved") =>
    new Promise<void>((resolve) => {
      const stop = events.on(event, () => {
        stop();
        resolve();
      });
    });

  const statueSolved = solved("statue-solved");
  const tokensSolved = solved("tokens-solved");
  player.canMove = true;
  sounds.play("music-normal");

  await statueSolved;
  await whenReady("token-room"); // may still be downloading
  corridor.doors.tokenRoom.unlock();
  await zones.entered(ZONES.corridorAfterStatue);
  await decay(options);

  await tokensSolved;
  await whenReady("maze");
  corridor.doors.maze.unlock();
  await zones.entered(ZONES.corridorAfterTokens);
  await freeze(options);

  await zones.entered(ZONES.mazeEnd);
  await escape(options);
}

/** The lights fail, the twins appear, and the corridor decays. */
async function decay({ world: { sounds }, corridor, rooms }: StoryOptions) {
  sounds.stop("music-normal");
  await flicker(rooms, 2);
  for (const lamp of lampsIn(rooms)) lamp.off();
  sounds.play("drop-to-dark");
  await wait(2);

  corridor.twinsLamp.on();
  corridor.twins.visible = true;
  sounds.play("reverse-breath");
  sounds.play("girl-laugh");
  await wait(3);

  // Everything flickers back on, now showing a different corridor
  await flicker(rooms, 1);
  corridor.twins.visible = false;
  corridor.setLook("decayed");
  await flicker(rooms, 1);
  sounds.play("music-decayed");
}

/** The view whites out, and the corridor freezes over. */
async function freeze({ world, corridor, rooms }: StoryOptions) {
  const { player, sounds } = world;
  sounds.stop("music-decayed");
  await flicker(rooms, 2);

  player.canMove = false;
  sounds.play("freezing");
  player.screen.setColor(FROST);
  await player.screen.show(0.4);
  corridor.setLook("frosted");
  corridor.revealMaze();
  await wait(2);
  player.canMove = true;
  void player.screen.hide(0.4);

  await flicker(rooms, 1);
  sounds.play("music-frosted");
}

/** The twins wait at the end of the maze. */
async function escape({ world: { player }, corridor, ambientLight }: StoryOptions) {
  const { twins } = corridor;
  player.canMove = false;
  twins.position.set(35, 0, -0.5);
  twins.visible = true;

  const duration = 1.5;
  twins.traverse((node) => {
    if (node instanceof Mesh) {
      gsap.fromTo(node.material, { opacity: 0 }, { opacity: 1, duration });
    }
  });
  gsap.to(ambientLight, { intensity: 1, duration });
  await wait(duration);

  player.screen.setColor(FROST);
  await player.screen.show(1);
}

function lampsIn(rooms: readonly Room[]) {
  return rooms.flatMap((room) => room.lamps);
}

async function flicker(rooms: readonly Room[], seconds: number): Promise<void> {
  rooms[0].world.sounds.play("electrical");
  await Promise.all(lampsIn(rooms).map((lamp) => lamp.flicker(seconds)));
}
