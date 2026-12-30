import { prepareStage } from "../../utils/general/stages";

AFRAME.registerComponent("loading", {
  init() {
    const scene = this.el.sceneEl;
    if (scene.hasLoaded) this.start();
    else scene.addEventListener("loaded", () => this.start(), { once: true });
  },

  async start() {
    const scene = this.el.sceneEl;
    const rig = document.querySelector("#player-rig");
    const screen =
      document.querySelector("#player-screen").components["player-screen"];

    await prepareStage(scene, "start");
    await screen.hide(0.6);
    screen.clearTexture(0);
    rig.setAttribute("movement-controls", "enabled", true);
    scene.emit("game-started");

    // One at a time, in the order the player needs them
    await prepareStage(scene, "room-1");
    SoundManager.preloadSound("music_decayed");
    await prepareStage(scene, "maze");
    SoundManager.preloadSound("music_frosted");
  },
});
