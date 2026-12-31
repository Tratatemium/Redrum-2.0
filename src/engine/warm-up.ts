import {
  WebGLRenderTarget,
  type Material,
  type Mesh,
  type Object3D,
  type PointLight,
  type SpotLight,
  type Texture,
} from "three";
import type { Engine } from "./engine";

// Graphics drivers finish a shader only when it is first used to draw, which can
// freeze the game for a moment. So draw everything once ahead of time, into a
// tiny image that is never shown.

const WARM_UP_LAYER = 5; // not used by anything else
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The kinds of light a room can have. */
export type RoomLightSource = PointLight | SpotLight;

/** One set of lights the player can have on at once, and what they'd see. */
export interface LightingView {
  lights: RoomLightSource[];
  roots: Object3D[];
}

export class WarmUp {
  private readonly engine: Engine;
  private readonly target = new WebGLRenderTarget(16, 16);
  private uploaded = new WeakSet<Texture>();
  private preparedMaterials = new WeakMap<Material, Set<string>>();
  private preparedMeshes = new WeakSet<Object3D>();

  constructor(engine: Engine) {
    this.engine = engine;
    // three.js uses different shaders for ordinary render targets than for the
    // screen or a headset. This makes it treat ours like the screen.
    Object.assign(this.target, { isXRRenderTarget: true });
    this.target.texture.colorSpace = engine.renderer.outputColorSpace;
  }

  /**
   * Upload textures and prepare shaders. Pass `gentle` while the game is
   * running, to spread the work over many frames.
   */
  async run(
    textures: Iterable<Texture>,
    views: LightingView[],
    gentle: boolean,
  ): Promise<void> {
    for (const texture of new Set([...textures, ...texturesIn(this.engine.scene)])) {
      if (this.uploaded.has(texture) || !texture.image) continue;
      this.uploaded.add(texture);
      this.engine.renderer.initTexture(texture);
      if (gentle) await pause(4);
    }

    // Shaders are built for an exact number of lights, so every combination of
    // lights the player can cause needs its own
    for (const { lights, roots } of views) {
      // Only the number of lights of each kind matters to a shader
      const key = lights
        .map((light) => light.type + light.castShadow)
        .sort()
        .join();
      const slow: Object3D[] = []; // new shaders: one mesh for each
      const quick: Object3D[] = []; // only the geometry has to be uploaded
      for (const mesh of roots.flatMap(drawablesIn)) {
        const material = (mesh as Mesh).material as Material;
        const done = this.preparedMaterials.get(material) ?? new Set();
        if (!done.has(key)) slow.push(mesh);
        else if (!this.preparedMeshes.has(mesh)) quick.push(mesh);
        this.preparedMaterials.set(material, done.add(key));
        this.preparedMeshes.add(mesh);
      }
      const batches = gentle
        ? [...chunk(slow, 1), ...chunk(quick, 20)]
        : [[...slow, ...quick]];
      for (const batch of batches) {
        if (batch.length === 0) continue;
        this.draw(batch, lights, gentle);
        await pause(gentle ? 12 : 0);
      }
    }
  }

  /** Everything is put back before returning, so visible frames never change. */
  private draw(
    meshes: Object3D[],
    lights: RoomLightSource[],
    keepShadows: boolean,
  ): void {
    const { renderer, camera, scene } = this.engine;
    const undo: (() => void)[] = [];
    const set = <T extends object, K extends keyof T>(
      object: T,
      key: K,
      value: T[K],
    ) => {
      const old = object[key];
      undo.push(() => (object[key] = old));
      object[key] = value;
    };

    const mask = 1 << WARM_UP_LAYER;
    set(camera.layers, "mask", mask);
    for (const object of [...meshes, ...lights]) {
      set(object.layers, "mask", mask);
      set(object, "frustumCulled", false);
      // Include what the game hides for now, such as the twins
      for (let node: Object3D | null = object; node; node = node.parent) {
        if (!node.visible) set(node, "visible", true);
      }
    }
    if (keepShadows) {
      // Most shadow casters aren't in this batch, so leave shadow maps alone
      for (const light of lights) {
        if (light.castShadow) set(light.shadow, "needsUpdate", false);
      }
    }
    set(renderer.xr, "enabled", false);
    const previousTarget = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previousTarget);
      undo.reverse().forEach((restore) => restore());
    }
  }
}

function drawablesIn(root: Object3D): Object3D[] {
  const found: Object3D[] = [];
  root.traverse((node) => {
    if ("material" in node) found.push(node);
  });
  return found;
}

function* texturesIn(root: Object3D): Iterable<Texture> {
  for (const mesh of drawablesIn(root)) {
    for (const value of Object.values((mesh as Mesh).material)) {
      if ((value as Texture | null)?.isTexture) yield value as Texture;
    }
  }
}

function chunk<T>(list: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}
