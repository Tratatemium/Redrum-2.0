import type { Game } from "../game/game";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`index.html has no #${id}`);
  return found as T;
}

/** Connects the start screen, the end screen and the display button. */
export function setUpScreens(game: Game): void {
  const startScreen = element("startScreen");
  const startButton = element<HTMLButtonElement>("startBtn");
  const displayButton = element<HTMLButtonElement>("displayBtn");
  const endScreen = element("endScreen");

  void game.vr.detect().then((supported) => {
    displayButton.textContent = supported ? "Enter VR" : "Full screen";
    startScreen.classList.toggle("vr", supported);
  });

  /** Browsers only allow these directly from a click. */
  const enterDisplay = () => {
    const entering = game.vr.supported
      ? game.vr.enter()
      : document.documentElement.requestFullscreen();
    // The game works in the window too
    entering.catch((error) => console.warn("screens: staying in the window", error));
  };

  startButton.addEventListener(
    "click",
    async () => {
      startButton.disabled = true;
      game.world.sounds.unlock();
      game.world.player.look.enableTilt();
      enterDisplay();
      void showLoading(game, startScreen).then(() =>
        displayButton.classList.remove("hidden"),
      );

      await game.play();

      if (document.fullscreenElement) void document.exitFullscreen();
      displayButton.classList.add("hidden");
      endScreen.classList.remove("hidden");
    },
    { once: true },
  );
  displayButton.addEventListener("click", () => {
    enterDisplay();
    displayButton.blur(); // or the space bar would press it again
  });
  element("replayBtn").addEventListener("click", () => location.reload());
}

/** Turns the opening card into the loading card until the game can be shown. */
async function showLoading(game: Game, screen: HTMLElement): Promise<void> {
  const windows = [...element("loadingWindows").children];
  screen.classList.add("loading");
  // More files are asked for along the way, so progress can also go back.
  // Lit windows stay lit, and the last one waits until everything is ready.
  const timer = setInterval(() => {
    const lit = Math.floor(game.world.assets.progress * windows.length);
    windows.slice(0, Math.min(lit, windows.length - 1)).forEach(light);
  }, 100);
  await game.whenLoaded();
  clearInterval(timer);
  windows.forEach(light);
  screen.classList.add("leaving");
  setTimeout(() => screen.classList.add("hidden"), 1300); // see styles.css
}

const light = (window: Element) => window.classList.add("lit");
