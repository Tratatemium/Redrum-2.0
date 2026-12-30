// Downloads and parses each model file once. Every caller gets its own copy of
// the node tree, but geometry, materials and textures are shared between copies.
const files = new Map();

function loadFile(sceneEl, src) {
  if (!files.has(src)) {
    const loader = new THREE.GLTFLoader();
    const draco = sceneEl.systems["gltf-model"].getDRACOLoader();
    if (draco) loader.setDRACOLoader(draco);
    const file = loader.loadAsync(src).then((gltf) => {
      THREE.Cache.remove(src); // the raw file isn't needed once it is parsed
      return gltf;
    });
    files.set(src, file);
  }
  return files.get(src);
}

// Object3D.clone() leaves cloned skinned meshes bound to the original's bones
function cloneTree(source) {
  const clone = source.clone(true);
  const copies = new Map();
  const pair = (a, b) => {
    copies.set(a, b);
    a.children.forEach((child, i) => pair(child, b.children[i]));
  };
  pair(source, clone);
  copies.forEach((copy, original) => {
    if (!original.isSkinnedMesh) return;
    const bones = original.skeleton.bones.map((bone) => copies.get(bone) ?? bone);
    copy.bind(
      new THREE.Skeleton(bones, original.skeleton.boneInverses),
      original.bindMatrix,
    );
  });
  return clone;
}

async function loadModel(sceneEl, src, nodeName) {
  const gltf = await loadFile(sceneEl, src);
  const source = nodeName ? gltf.scene.getObjectByName(nodeName) : gltf.scene;
  if (!source) throw new Error(`no node "${nodeName}" in ${src}`);
  const model = cloneTree(source);
  model.animations = gltf.animations;
  return model;
}

export { loadModel };
