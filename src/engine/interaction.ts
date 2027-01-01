import { Raycaster, Vector2, type Mesh, type Object3D } from "three";
import type { Engine } from "./engine";
import type { MouseLock } from "./mouse-lock";

/** A touch or drag that moves further than this many pixels is a look. */
const TAP_SLOP = 10;
/** How far the player can use things, in metres. */
const REACH = 6;
const CENTRE = new Vector2(0, 0);

/**
 * Lets the player use objects: with a mouse what is in the middle of the view,
 * with a finger what it taps. A mouse that the browser keeps works like a finger.
 */
export class Interaction {
  private readonly engine: Engine;
  private readonly mouse: MouseLock;
  private readonly targets = new Map<Object3D, () => void>();
  private readonly raycaster = new Raycaster();
  /** Where the finger, or a mouse that isn't held, was last. */
  private readonly pointer = new Vector2();
  private press: { target: Object3D | null; x: number; y: number } | null = null;

  constructor(engine: Engine, mouse: MouseLock) {
    this.engine = engine;
    this.mouse = mouse;
    this.raycaster.far = REACH;
    this.listen(engine.renderer.domElement);
  }

  add(object: Object3D, onClick: () => void): void {
    this.targets.set(object, onClick);
  }

  /** Marks the canvas while the cursor is on something to use. */
  update(): void {
    const { active, mustDrag } = this.mouse;
    const isOver =
      (active || mustDrag) && this.pick(active ? CENTRE : this.pointer) !== null;
    this.engine.renderer.domElement.classList.toggle("over-target", isOver);
  }

  private listen(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("pointermove", (event) => {
      if (event.isPrimary && this.mouse.mustDrag) this.track(event);
    });
    canvas.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      if (event.pointerType === "mouse" && !this.mouse.mustDrag) {
        // At once, because the view may have turned by the time of the release.
        // A click that only takes hold of the mouse doesn't use anything.
        if (this.mouse.active) this.use(this.pick(CENTRE));
        return;
      }
      const target = this.pickAtPointer(event);
      this.press = { target, x: event.clientX, y: event.clientY };
    });
    canvas.addEventListener("pointercancel", () => (this.press = null));
    canvas.addEventListener("pointerup", (event) => {
      const { press } = this;
      if (!event.isPrimary || !press) return;
      this.press = null;
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (moved > TAP_SLOP || !press.target) return;
      if (this.pickAtPointer(event) === press.target) this.use(press.target);
    });
  }

  private use(target: Object3D | null): void {
    if (target) this.targets.get(target)?.();
  }

  private pickAtPointer(event: PointerEvent): Object3D | null {
    this.track(event);
    return this.pick(this.pointer);
  }

  private track({ offsetX, offsetY }: PointerEvent): void {
    const { clientWidth, clientHeight } = this.engine.renderer.domElement;
    this.pointer.set((offsetX / clientWidth) * 2 - 1, 1 - (offsetY / clientHeight) * 2);
  }

  /** What is at a point of the view, from -1 to 1 in both directions. */
  private pick(point: Vector2): Object3D | null {
    this.raycaster.setFromCamera(point, this.engine.camera);
    // three.js also hits hidden objects, so leave those out
    const candidates = [...this.targets.keys()].filter(isShown);
    const [hit] = this.raycaster.intersectObjects(candidates, true);
    if (!hit || this.isHidden(hit.distance)) return null;
    let node: Object3D | null = hit.object;
    while (node && !this.targets.has(node)) node = node.parent;
    return node;
  }

  /** Whether something solid, such as a wall, is nearer along the same ray. */
  private isHidden(distance: number): boolean {
    const solid: Object3D[] = [];
    this.engine.scene.traverseVisible((node) => {
      const { isMesh, material } = node as Mesh;
      if (isMesh && ![material].flat().some((m) => m.transparent)) solid.push(node);
    });
    this.raycaster.far = distance - 0.02;
    const isHidden = this.raycaster.intersectObjects(solid, false).length > 0;
    this.raycaster.far = REACH;
    return isHidden;
  }
}

function isShown(object: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}
