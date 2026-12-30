// Graphics drivers finish a shader only when it is first used to draw, which
// can freeze the game for a moment. So draw everything once ahead of time, into
// a tiny image that is never shown.
const WARM_UP_LAYER = 5; // not used by anything else
let target = null;

function getTarget(renderer) {
  if (!target) {
    target = new THREE.WebGLRenderTarget(16, 16);
    // three.js uses different shaders for ordinary render targets than for the
    // screen or a headset. This makes it treat ours like the screen.
    target.isXRRenderTarget = true;
    target.texture.colorSpace = renderer.outputColorSpace;
  }
  return target;
}

// Everything is put back before returning, so the visible frame never changes
function drawOffscreen(sceneEl, meshes, lights, keepShadows) {
  const { renderer, camera, object3D: scene } = sceneEl;
  const undo = [];
  const set = (object, key, value) => {
    const old = object[key];
    undo.push(() => (object[key] = old));
    object[key] = value;
  };

  const mask = 1 << WARM_UP_LAYER;
  set(camera.layers, "mask", mask);
  for (const object of [...meshes, ...lights]) set(object.layers, "mask", mask);
  for (const mesh of meshes) {
    set(mesh, "frustumCulled", false);
    // Include what the game hides for now, such as the twins
    for (let node = mesh; node; node = node.parent) {
      if (!node.visible) set(node, "visible", true);
    }
  }
  if (keepShadows) {
    // Don't redraw a shadow map now: most shadow casters aren't in this batch
    for (const light of lights) {
      if (light.castShadow) set(light.shadow, "needsUpdate", false);
    }
  }
  set(renderer.xr, "enabled", false);
  const previousTarget = renderer.getRenderTarget();

  try {
    renderer.setRenderTarget(getTarget(renderer));
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previousTarget);
    undo.reverse().forEach((restore) => restore());
  }
}

export { drawOffscreen };
