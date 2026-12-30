import {
  setupTransition,
  doFirstTransition,
  doSecondTransition,
} from "../../utils/corridor/transition.utils";

import { prepareStage } from "../../utils/general/stages";

AFRAME.registerComponent("corridor-transition", {
  dependencies: ["corridor-state"],
  init() {
    this.state = {
      puzzle_1_solved: false,
      puzzle_2_solved: false,
      box_1_triggered: false,
      box_2_triggered: false,
    };

    const door2 = document.querySelector("#door-2");
    const door3 = document.querySelector("#door-3");
    const trigger1 = document.querySelector("#trigger-puzzle-1");
    const trigger2 = document.querySelector("#trigger-puzzle-2");
    const door3cover = document.querySelector("#door-3-cover");

    setupTransition(this);

    const scene = this.el.sceneEl;
    scene.addEventListener(
      "game-started",
      () => {
        SoundManager.playSound("music_normal", { loop: true, volume: 0.7 });
      },
      { once: true },
    );
    scene.addEventListener("puzzle-1-solved", async () => {
      this.state.puzzle_1_solved = true;
      await prepareStage(scene, "room-1"); // may still be downloading
      door2.setAttribute("door", "isLocked", false);
    });
    scene.addEventListener("puzzle-2-solved", async () => {
      this.state.puzzle_2_solved = true;
      await prepareStage(scene, "maze");
      door3.setAttribute("door", "isLocked", false);
    });

    scene.addEventListener("trigger-enter", async (e) => {
      switch (e.detail.id) {
        case "trigger-puzzle-1": {
          if (this.state.puzzle_1_solved && !this.state.box_1_triggered) {
            this.state.box_1_triggered = true;
            await prepareStage(scene, "room-1"); // has the decayed textures
            await doFirstTransition(this);
          }
          break;
        }

        case "trigger-puzzle-2": {
          if (this.state.puzzle_2_solved && !this.state.box_2_triggered) {
            this.state.box_2_triggered = true;
            await prepareStage(scene, "maze"); // has the frosted textures
            await doSecondTransition(this);
            door3cover.setAttribute("visible", false);
          }
          break;
        }

        default:
      }
    });
  },
});
