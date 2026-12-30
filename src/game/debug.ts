import type { CorridorLookName } from "../world/corridor-looks";
import { PLAYER_RADIUS } from "../player/player";
import type { Game } from "./game";

const PLACES = {
  start: [1, 1.5, -90],
  "statue-room": [4.5, 4, 180],
  "statue-trigger": [5.6, 1.5, -90],
  "token-room": [10.5, -1, 0],
  "token-trigger": [10.5, 0.28, 180],
  maze: [19, 1.5, -90],
  ending: [32, -0.5, -90],
} satisfies Record<string, [number, number, number]>;

/** Shortcuts for the browser console, as `redrum`. Only in `pnpm dev`. */
export function installDebugTools(game: Game): void {
  const { corridor, world } = game;
  const tools = {
    game,
    goTo(place: keyof typeof PLACES) {
      world.player.teleport(...PLACES[place]);
    },
    /** Finish a puzzle without solving it. */
    solve(puzzle: "statue" | "tokens") {
      world.events.emit(`${puzzle}-solved`);
    },
    setLook(look: CorridorLookName) {
      corridor.setLook(look);
    },
    flicker(seconds = 2) {
      for (const lamp of corridor.lamps) void lamp.flicker(seconds);
    },
    /**
     * Which of these places can be walked to from `from`, with the doors as
     * they are now? Use it after changing a room, to check that furniture
     * doesn't block the way and walls have no gaps.
     */
    reachable(from: [number, number] = [1, 1.5], step = 0.1) {
      const key = (i: number, j: number) => `${i},${j}`;
      const seen = new Set<string>();
      const queue: [number, number][] = [
        [Math.round(from[0] / step), Math.round(from[1] / step)],
      ];
      while (queue.length > 0 && seen.size < 200_000) {
        const [i, j] = queue.pop()!;
        if (seen.has(key(i, j))) continue;
        if (!world.collision.isFree(i * step, j * step, PLAYER_RADIUS)) continue;
        seen.add(key(i, j));
        queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
      }
      const cells = [...seen].map((cell) => cell.split(",").map((n) => +n * step));
      return {
        area: cells.length * step * step,
        cells,
        has: (x: number, z: number) =>
          seen.has(key(Math.round(x / step), Math.round(z / step))),
      };
    },
  };
  Object.assign(window, { redrum: tools });
}
