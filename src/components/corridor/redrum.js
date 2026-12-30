import { loadTexture } from "../../utils/general/texture-cache";

AFRAME.registerComponent("redrum", {
  schema: {
    variant: { type: "string", default: "normal" },
  },

  init() {
    this.textures = {
      normal: loadTexture("/materials/corridor/Redrum_Normal.png"),
      decayed: loadTexture("/materials/corridor/Redrum_Decayed.png", { stage: "room-1" }),
      frosted: loadTexture("/materials/corridor/Redrum_Frosted.png", { stage: "maze" }),
    };

    this.el.addEventListener("loaded", () => {
      this.mesh = this.el.getObject3D("mesh");
      this.updateTexture(this.mesh, this.textures[this.data.variant]);
    });
  },

  update(oldData) {
    if (oldData.variant === this.data.variant) return;
    if (!this.mesh) return;
    this.updateTexture(this.mesh, this.textures[this.data.variant]);
  },

  updateTexture(mesh, texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
    if (!mesh.userData.materialCloned) {
      mesh.material = mesh.material.clone();
      mesh.userData.materialCloned = true;
    }
    if (!mesh.material.emissiveMap) mesh.material.needsUpdate = true;
    mesh.material.map = texture;
    mesh.material.emissiveMap = texture;
    mesh.material.emissive.set(0x5c221a);
    mesh.material.emissiveIntensity = 4;
    mesh.material.transparent = true;
    mesh.material.alphaTest = 0.1;
  },
});
