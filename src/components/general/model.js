import { loadModel } from "../../utils/general/model-cache";
import { addToStage } from "../../utils/general/stages";

/**
 * Shows a glTF model. Use this instead of gltf-model: copies of the same file
 * share GPU memory, and loading waits for the model's stage (see stages.js).
 * Materials are shared too, so clone one before changing it.
 *
 *   src   {string} – URL of the .glb file
 *   node  {string} – show only this node of the file (empty = everything)
 */
AFRAME.registerComponent("model", {
  schema: {
    src: { type: "string" },
    node: { type: "string", default: "" },
  },

  init() {
    const { src, node } = this.data;
    const stage = this.el.closest("[data-stage]")?.dataset.stage ?? "start";

    addToStage(stage, async () => {
      try {
        const model = await loadModel(this.el.sceneEl, src, node);
        this.el.setObject3D("mesh", model);
        this.el.emit("model-loaded", { format: "gltf", model });
      } catch (error) {
        console.error(`model: failed to load ${src}`, error);
        this.el.emit("model-error", { format: "gltf", src });
      }
    });
  },

  remove() {
    if (this.el.getObject3D("mesh")) this.el.removeObject3D("mesh");
  },
});
