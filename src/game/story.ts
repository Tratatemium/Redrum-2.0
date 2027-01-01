import gsap from "gsap";
import { Color, Mesh, Vector3, type AmbientLight } from "three";
import type { Corridor } from "../world/corridor";
import type { Room, World } from "../world/room";
import { ZONES } from "./places";
import type { Zones } from "./zones";

export type StageName = "start" | "token-room" | "maze";

const FROST = "#EAF6FF";
const MOONLIT = "#C6D4E4";
/** Seconds the twins stay once the player has seen them. */
const TWINS_STAY = 3;
/** Metres at which they are gone, before the player can touch them. */
const TWINS_NEAREST = 2.5;
/** They only appear when the player is at least this far away, in metres. */
const TWINS_APPEAR = 3;
/** Seconds they wait to be seen, or the hotel could stay dark for ever. */
const TWINS_PATIENCE = 20;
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
async function decay({ world, corridor, rooms }: StoryOptions) {
  const { player, sounds } = world;
  sounds.stop("music-normal");
  await flicker(rooms, 2);
  for (const lamp of lampsIn(rooms)) lamp.off();
  sounds.play("drop-to-dark");
  await wait(2);

  const faces = corridor.twins.getWorldPosition(new Vector3()).setY(1.2);
  const distance = () =>
    Math.hypot(faces.x - player.position.x, faces.z - player.position.y);
  const appear = () => {
    if (corridor.twins.visible || distance() < TWINS_APPEAR) return;
    corridor.twinsLamp.on();
    corridor.twins.visible = true;
  };
  const areSeen = () =>
    corridor.twins.visible && corridor.isActive && player.isLookingAt(faces, 25);
  const areReached = () => corridor.twins.visible && distance() <= TWINS_NEAREST;

  appear();
  if (!areSeen()) {
    // The twins wait, and something breathing behind the player makes them turn
    sounds.playAt("twins-breathing", corridor.twins);
    let patience = TWINS_PATIENCE;
    while (patience > 0 && !areSeen() && !areReached()) {
      await wait(0.1);
      // Half as long if the player has gone into a room, where it is just dark
      patience -= corridor.isActive ? 0.1 : 0.2;
      appear();
    }
    sounds.stopAllAt(corridor.twins);
  }
  if (areSeen()) {
    sounds.play("reverse-breath");
    sounds.playAt("girl-laugh", corridor.twins);
    for (let seen = 0; seen < TWINS_STAY && !areReached(); seen += 0.1) {
      await wait(0.1);
    }
  }

  // They go after some flickering, or at once if the player gets too near
  let flickering = true;
  void flicker(rooms, 1).then(() => (flickering = false));
  while (flickering && !areReached()) await wait(0.05);
  for (const lamp of lampsIn(rooms)) lamp.off();
  corridor.twins.visible = false;
  // The corridor changes in this darkness, so that nobody sees it happen
  corridor.setLook("decayed"); // also switches its lamps on
  for (const lamp of lampsIn(rooms)) lamp.off();
  await wait(0.6);
  await flicker(rooms, 1);
  sounds.play("music-decayed");
}

/** Ice grows over the player's view, and behind it the corridor freezes. */
async function freeze({ world, corridor, rooms }: StoryOptions) {
  const { player, sounds } = world;
  sounds.stop("music-decayed");
  // Two short stutters. Longer flickering has blackouts in it, which would take
  // away from the ice.
  await flicker(rooms, 0.4);
  await flicker(rooms, 0.4);

  player.canMove = false;
  sounds.play("freezing");
  await player.frost.grow(2);
  corridor.setLook("frosted");
  corridor.revealMaze();
  await wait(0.7);
  player.canMove = true;
  void player.frost.melt(2);
  await wait(1);
  sounds.play("music-frosted");
}

/** The twins wait at the end of the maze. */
async function escape({ world: { player }, corridor, ambientLight }: StoryOptions) {
  const { twins } = corridor;
  player.canMove = false;
  corridor.moveTwinsOutside(35, -0.5);
  twins.visible = true;

  const duration = 1.5;
  twins.traverse((node) => {
    if (node instanceof Mesh) {
      gsap.fromTo(node.material, { opacity: 0 }, { opacity: 1, duration });
    }
  });
  // The moon does the rest. More light from everywhere would make them look flat,
  // and the hotel's warm light would bring colour to their faces.
  gsap.to(ambientLight, { intensity: 0.3, duration });
  gsap.to(ambientLight.color, { ...new Color(MOONLIT), duration });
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
