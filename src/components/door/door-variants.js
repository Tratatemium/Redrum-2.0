import { updateLampColor } from "../../utils/door/door-lamp";
import { loadTexture } from "../../utils/general/texture-cache";

AFRAME.registerComponent("door-variants", {
  schema: {
    variant: { type: "string", default: "normal" },
  },

  init() {
    this.textures = {
      normal: {
        door: loadTexture("/materials/corridor/Door_Normal.jpg", { flipY: false }),
        frame: loadTexture("/materials/corridor/Frame_Normal.jpg", { flipY: false }),
      },
      decayed: {
        door: loadTexture("/materials/corridor/Door_Normal.jpg", { flipY: false }),
        frame: loadTexture("/materials/corridor/Frame_Normal.jpg", { flipY: false }),
      },
      frosted: {
        door: loadTexture("/materials/corridor/Door_Frosted.jpg", { stage: "maze", flipY: false }),
        frame: loadTexture("/materials/corridor/Frame_Frosted.jpg", { stage: "maze", flipY: false }),
      },
    };

    updateLampColor(this.el.components["door"]);

    this.el.addEventListener("model-loaded", () => {
      this.door = this.el.object3D.getObjectByName("Door_M");
      this.frame = this.el.object3D.getObjectByName("Frame");
      this.updateTexture(this.door, this.textures[this.data.variant].door);
      this.updateTexture(this.frame, this.textures[this.data.variant].frame);
    });
  },

  update(oldData) {
    if (oldData.variant === this.data.variant) return;
    if (!this.door) return;
    this.updateTexture(this.door, this.textures[this.data.variant].door);
    this.updateTexture(this.frame, this.textures[this.data.variant].frame);
    updateLampColor(this.el.components["door"]);
  },

  updateTexture(mesh, texture) {
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    if (!mesh.userData.materialCloned) {
      mesh.material = mesh.material.clone();
      mesh.userData.materialCloned = true;
    }
    if (!mesh.material.map) mesh.material.needsUpdate = true;
    mesh.material.map = texture;
  },
});
