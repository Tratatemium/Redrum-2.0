import type { Group } from "three";
import type { Engine } from "./engine";

/** Starts and ends VR sessions, and shows the player's controllers. */
export class Vr {
  /** Whether a headset is available. Known before the player can click START. */
  supported = false;
  private readonly engine: Engine;
  private readonly rig: Group;
  private hasControllers = false;

  constructor(engine: Engine, rig: Group) {
    this.engine = engine;
    this.rig = rig;
  }

  async detect(): Promise<boolean> {
    try {
      this.supported =
        (await navigator.xr?.isSessionSupported("immersive-vr")) ?? false;
    } catch {
      this.supported = false; // blocked by the browser or the page's policy
    }
    return this.supported;
  }

  /** Has to be called directly from a click. */
  async enter(): Promise<void> {
    if (!navigator.xr || this.engine.presenting) return;
    const session = await navigator.xr.requestSession("immersive-vr", {
      requiredFeatures: ["local-floor"],
      optionalFeatures: ["bounded-floor", "layers"],
    });
    await this.engine.renderer.xr.setSession(session);
    void this.addControllers();
  }

  async exit(): Promise<void> {
    await this.engine.renderer.xr.getSession()?.end();
  }

  private async addControllers(): Promise<void> {
    if (this.hasControllers) return;
    this.hasControllers = true;
    const { XRControllerModelFactory } = await import(
      "three/addons/webxr/XRControllerModelFactory.js"
    );
    const factory = new XRControllerModelFactory();
    for (const index of [0, 1]) {
      const grip = this.engine.renderer.xr.getControllerGrip(index);
      grip.add(factory.createControllerModel(grip));
      this.rig.add(grip);
    }
  }
}
