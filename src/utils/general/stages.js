// Models load in stages. "start" loads behind the loading screen; the others
// load in the background while the player is busy with the puzzles.
// A model belongs to the stage named by the closest [data-stage] ancestor.
const stages = new Map();

function getStage(name) {
  if (!stages.has(name)) {
    const stage = { loads: [], textures: [], ready: null };
    stage.opened = new Promise((resolve) => (stage.open = resolve));
    stages.set(name, stage);
  }
  return stages.get(name);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Run `load` once the stage opens. Failed loads must be handled by `load`. */
function addToStage(name, load) {
  const stage = getStage(name);
  const done = stage.opened.then(load);
  stage.loads.push(done);
}

/** Same, for a texture that no material may be using yet. */
function addTextureToStage(name, texture, load) {
  addToStage(name, load);
  getStage(name).textures.push(texture);
}

// Upload textures and prepare shaders ahead of time, so that opening a door
// doesn't freeze the game. Timers, not animation frames: those stop in VR.
async function warmUp(sceneEl, stageTextures, gentle) {
  const textures = new Set(stageTextures.filter((texture) => texture.image));
  sceneEl.object3D.traverse((node) => {
    if (!node.material) return;
    for (const material of [node.material].flat()) {
      for (const value of Object.values(material)) {
        if (value?.isTexture && value.image && !value.isRenderTargetTexture) {
          textures.add(value);
        }
      }
    }
  });
  for (const texture of textures) {
    if (texture.userData.warmedUp) continue;
    texture.userData.warmedUp = true;
    sceneEl.renderer.initTexture(texture);
    await pause(4);
  }
  await document
    .querySelector("[room-manager]")
    .components["room-manager"].prepareShaders(gentle);
}

/** Load a stage if needed; resolves when it can be shown without a hitch. */
function prepareStage(sceneEl, name) {
  const stage = getStage(name);
  stage.ready ??= (async () => {
    stage.open();
    await Promise.all(stage.loads);
    try {
      // Behind the loading screen, all at once is fine. Later the player is
      // moving, so spread the work over many frames.
      await warmUp(sceneEl, stage.textures, name !== "start");
    } catch (error) {
      console.warn(`stages: could not warm up "${name}"`, error);
    }
  })();
  return stage.ready;
}

export { addToStage, addTextureToStage, prepareStage };
