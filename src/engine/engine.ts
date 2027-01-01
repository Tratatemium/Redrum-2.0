import "./lighting-model";
import gsap from "gsap";
import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from "three";

const MAX_PIXEL_RATIO = 2;
/** Longest step the game may take, so that a stall doesn't become a jump. */
const MAX_STEP = 0.1;

/** Renderer, scene, camera and the main loop. Knows nothing about the game. */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(80, 1, 0.02, 1100);
  private clock = 0;
  private lastFrame: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // Front to back only, without grouping by material. The GPU then skips
    // more hidden pixels, which matter most here because of the many lights.
    this.renderer.setOpaqueSort(
      (a, b) =>
        a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z,
    );

    this.resize();
    window.addEventListener("resize", () => this.resize());

    // Animations run on the game clock, so that they stall together with the game
    gsap.ticker.remove(gsap.updateRoot);
  }

  start(update: (dt: number) => void): void {
    this.renderer.setAnimationLoop((now: number) => {
      const elapsed = (now - (this.lastFrame ?? now)) / 1000;
      this.lastFrame = now;
      const dt = Math.min(Math.max(elapsed, 0), MAX_STEP);
      this.clock += dt;
      gsap.updateRoot(this.clock);
      update(dt);
      this.renderer.render(this.scene, this.camera);
    });
  }

  private resize(): void {
    const { innerWidth: width, innerHeight: height } = window;
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(width, height, false);
  }
}
