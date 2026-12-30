import { loadTexture } from "../../utils/general/texture-cache";

AFRAME.registerComponent("corridor-textures", {
  init() {
    this.textures = {
      normal: {
        floor: {
          texture: loadTexture("/materials/corridor/Floor_Normal.jpg"),
          name: "Floor",
        },
        wall: {
          texture: loadTexture("/materials/corridor/Wall_Normal.jpg"),
          name: "Wall",
        },
        ceiling: {
          texture: loadTexture("/materials/corridor/Ceiling_Normal.jpg"),
          name: "Ceiling",
        },
        baseboard: {
          texture: loadTexture("/materials/corridor/Baseboard_Normal.jpg"),
          name: "Baseboard",
        },
      },
      decayed: {
        floor: {
          texture: loadTexture("/materials/corridor/Floor_Decayed.jpg", { stage: "room-1" }),
          name: "Floor",
        },
        wall: {
          texture: loadTexture("/materials/corridor/Wall_Decayed.jpg", { stage: "room-1" }),
          name: "Wall",
        },
        ceiling: {
          texture: loadTexture("/materials/corridor/Ceiling_Decayed.jpg", { stage: "room-1" }),
          name: "Ceiling",
        },
        baseboard: {
          texture: loadTexture("/materials/corridor/Baseboard_Normal.jpg"),
          name: "Baseboard",
        },
      },
      frosted: {
        floor: {
          texture: loadTexture("/materials/corridor/Floor_Frosted.jpg", { stage: "maze" }),
          name: "Floor",
        },
        wall: {
          texture: loadTexture("/materials/corridor/Wall_Frosted.jpg", { stage: "maze" }),
          name: "Wall",
        },
        ceiling: {
          texture: loadTexture("/materials/corridor/Ceiling_Frosted.jpg", { stage: "maze" }),
          name: "Ceiling",
        },
        baseboard: {
          texture: loadTexture("/materials/corridor/Baseboard_Frosted.jpg", { stage: "maze" }),
          name: "Baseboard",
        },
      },
    };

    Object.values(this.textures.normal).forEach((tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    });
  },
});
