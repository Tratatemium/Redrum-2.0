import { addTextureToStage } from "./stages";

const textures = new Map();

/**
 * Get the texture for a URL. The same URL always gives the same texture.
 * The image arrives when its stage loads (see stages.js).
 */
function loadTexture(url, { stage = "start", flipY = true } = {}) {
  if (!textures.has(url)) {
    const texture = new THREE.Texture();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = flipY;
    addTextureToStage(stage, texture, async () => {
      try {
        texture.image = await new THREE.ImageLoader().loadAsync(url);
        texture.needsUpdate = true;
      } catch (error) {
        console.error(`texture-cache: failed to load ${url}`, error);
      }
    });
    textures.set(url, texture);
  }
  return textures.get(url);
}

export { loadTexture };
