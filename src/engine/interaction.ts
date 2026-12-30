import {
  BufferGeometry,
  Line,
  LineBasicMaterial,
  Raycaster,
  Vector2,
  Vector3,
  type Group,
  type Object3D,
  type XRTargetRaySpace,
} from "three";
import type { Engine } from "./engine";

/** A press that moves further than this many pixels is a look, not a click. */
const CLICK_SLOP = 10;
const LASER_LENGTH = 10;

interface Laser {
  controller: XRTargetRaySpace;
  line: Line;
  pressed: Object3D | null;
}

/** Lets the player click objects with a mouse, a finger or a VR controller. */
export class Interaction {
  private readonly engine: Engine;
  private readonly targets = new Map<Object3D, () => void>();
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private hovering = false; // whether a mouse is over the canvas
  private press: { target: Object3D | null; x: number; y: number } | null = null;
  private lasers: Laser[] = [];

  constructor(engine: Engine, rig: Group) {
    this.engine = engine;
    this.listen(engine.renderer.domElement);
    this.addLasers(rig);
  }

  add(object: Object3D, onClick: () => void): void {
    this.targets.set(object, onClick);
  }

  update(): void {
    const { domElement } = this.engine.renderer;
    if (this.engine.presenting) {
      for (const laser of this.lasers) this.aim(laser);
      return;
    }
    const target = this.hovering && !this.press ? this.pickAtPointer() : null;
    domElement.classList.toggle("over-target", target !== null);
  }

  private listen(canvas: HTMLCanvasElement): void {
    const track = (event: PointerEvent) => {
      this.pointer.set(
        (event.offsetX / canvas.clientWidth) * 2 - 1,
        1 - (event.offsetY / canvas.clientHeight) * 2,
      );
      this.hovering = event.pointerType === "mouse";
    };
    canvas.addEventListener("pointermove", (event) => {
      if (event.isPrimary) track(event);
    });
    canvas.addEventListener("pointerleave", () => (this.hovering = false));
    canvas.addEventListener("pointercancel", () => (this.press = null));
    canvas.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      track(event);
      const target = this.pickAtPointer();
      this.press = { target, x: event.clientX, y: event.clientY };
    });
    canvas.addEventListener("pointerup", (event) => {
      const { press } = this;
      if (!event.isPrimary || !press) return;
      this.press = null;
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (moved > CLICK_SLOP || !press.target) return;
      track(event);
      if (this.pickAtPointer() === press.target) this.targets.get(press.target)?.();
    });
  }

  private addLasers(rig: Group): void {
    const geometry = new BufferGeometry().setFromPoints([
      new Vector3(),
      new Vector3(0, 0, -1),
    ]);
    const material = new LineBasicMaterial({
      color: 0xc0000c,
      transparent: true,
      opacity: 0.6,
    });
    for (const index of [0, 1]) {
      const controller = this.engine.renderer.xr.getController(index);
      const line = new Line(geometry, material);
      line.frustumCulled = false;
      controller.add(line);
      rig.add(controller);
      const laser: Laser = { controller, line, pressed: null };
      this.lasers.push(laser);
      controller.addEventListener("selectstart", () => {
        laser.pressed = this.aim(laser);
      });
      controller.addEventListener("selectend", () => {
        const { pressed } = laser;
        laser.pressed = null;
        if (pressed && this.aim(laser) === pressed) this.targets.get(pressed)?.();
      });
    }
  }

  /** Point the ray along the laser, shorten the line to what it hits. */
  private aim({ controller, line }: Laser): Object3D | null {
    const { ray } = this.raycaster;
    controller.updateWorldMatrix(true, false);
    ray.origin.setFromMatrixPosition(controller.matrixWorld);
    ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
    this.raycaster.far = LASER_LENGTH;
    const hit = this.pick();
    line.scale.z = hit?.distance ?? LASER_LENGTH;
    return hit?.target ?? null;
  }

  private pickAtPointer(): Object3D | null {
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
    this.raycaster.far = Infinity;
    return this.pick()?.target ?? null;
  }

  private pick(): { target: Object3D; distance: number } | null {
    // three.js also hits hidden objects, so leave those out
    const candidates = [...this.targets.keys()].filter(isShown);
    const [hit] = this.raycaster.intersectObjects(candidates, true);
    if (!hit) return null;
    let node: Object3D | null = hit.object;
    while (node && !this.targets.has(node)) node = node.parent;
    return node && { target: node, distance: hit.distance };
  }
}

function isShown(object: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}
