import { Game } from "./game/game";
import { setUpScreens } from "./ui/screens";

const game = new Game(document.querySelector<HTMLCanvasElement>("#game")!);
setUpScreens(game);

if (import.meta.env.DEV) {
  const { installDebugTools } = await import("./game/debug");
  installDebugTools(game);
}
