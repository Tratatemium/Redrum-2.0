import { Group, SRGBColorSpace, Texture, TextureLoader, type Object3D } from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

/**
 * Loads each file once. A file that fails logs an error and gives an empty
 * model or texture, so that one bad file can't stop the game.
 */
export class Assets {
  /** Every texture loaded so far, including ones no material uses yet. */
  readonly textures = new Set<Texture>();
  private gltfLoader = new GLTFLoader().setDRACOLoader(new DRACOLoader());
  private textureLoader = new TextureLoader();
  private gltfs = new Map<string, Promise<GLTF>>();
  private pending = new Map<string, Promise<Texture>>();
  private requested = 0;
  private finished = 0;

  /** Share of the files asked for so far that have arrived, from 0 to 1. */
  get progress(): number {
    return this.requested > 0 ? this.finished / this.requested : 0;
  }

  /**
   * A copy of a model, or of one named node in it. Copies share geometry,
   * materials and textures: clone a material before changing it.
   */
  async model(url: string, node?: string): Promise<Object3D> {
    try {
      let file = this.gltfs.get(url);
      if (!file)
        this.gltfs.set(url, (file = this.count(this.gltfLoader.loadAsync(url))));
      const gltf = await file;
      const source = node ? gltf.scene.getObjectByName(node) : gltf.scene;
      if (!source) throw new Error(`no node "${node}"`);
      const model = clone(source);
      model.animations = gltf.animations;
      return model;
    } catch (error) {
      console.error(`assets: failed to load ${url}`, error);
      return new Group();
    }
  }

  /** A colour texture. Use `flipY: false` for textures that replace a glTF's. */
  texture(url: string, { flipY = true, anisotropy = 1 } = {}): Promise<Texture> {
    let texture = this.pending.get(url);
    if (!texture) {
      texture = this.count(this.textureLoader.loadAsync(url)).then(
        (loaded) => {
          loaded.colorSpace = SRGBColorSpace;
          loaded.flipY = flipY;
          loaded.anisotropy = anisotropy;
          this.textures.add(loaded);
          return loaded;
        },
        (error) => {
          console.error(`assets: failed to load ${url}`, error);
          return new Texture();
        },
      );
      this.pending.set(url, texture);
    }
    return texture;
  }

  private count<T>(file: Promise<T>): Promise<T> {
    this.requested++;
    return file.finally(() => this.finished++);
  }
}
