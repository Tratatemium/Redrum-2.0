import gsap from "gsap";
import {
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type PerspectiveCamera,
  type Texture,
} from "three";

const DISTANCE = 0.5;
const SIZE = 2;

/**
 * Covers the player's whole view, for loading and fades. It is part of the
 * scene, not of the page, so that it also works in VR.
 */
export class PlayerScreen {
  private readonly camera: PerspectiveCamera;
  private readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
    this.mesh = new Mesh(
      new PlaneGeometry(SIZE, SIZE),
      new MeshBasicMaterial({
        color: "#000000",
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.position.z = -DISTANCE;
    this.mesh.renderOrder = 1e5;
    this.mesh.frustumCulled = false;
    camera.add(this.mesh);
  }

  /** Show a picture instead of a plain colour. */
  setPicture(texture: Texture): void {
    this.mesh.material.map = texture;
    this.setColor("#ffffff");
    this.mesh.material.needsUpdate = true;
  }

  clearPicture(): void {
    this.mesh.material.map = null;
    this.mesh.material.needsUpdate = true;
  }

  setColor(color: string): void {
    this.mesh.material.color.set(color);
  }

  async show(seconds: number): Promise<void> {
    await this.fade(1, seconds);
  }

  async hide(seconds: number): Promise<void> {
    await this.fade(0, seconds);
  }

  update(): void {
    // Stretch over the edges of very wide windows
    const halfHeight = DISTANCE * Math.tan((this.camera.fov * Math.PI) / 360);
    this.mesh.scale.x = Math.max(1, (2.05 * halfHeight * this.camera.aspect) / SIZE);
  }

  private async fade(opacity: number, duration: number): Promise<void> {
    this.mesh.visible = true;
    await gsap.to(this.mesh.material, {
      opacity,
      duration,
      ease: "power2.inOut",
      overwrite: true,
    });
    this.mesh.visible = this.mesh.material.opacity > 0;
  }
}
