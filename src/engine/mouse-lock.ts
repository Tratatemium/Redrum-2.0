/** Browsers refuse to take the mouse again until this long after Escape. */
const RETRY_AFTER = 1300; // milliseconds

/**
 * Holds the mouse, so that moving it turns the player and there is no pointer
 * that can leave the window. The player gets it back with Escape.
 *
 * The canvas has the class `mouse-held` while the mouse controls the game, and
 * `mouse-free` while it should but doesn't. Where the browser never hands the
 * mouse over, such as in some embedded pages, it has `mouse-drag` instead: the
 * player then drags to look. None is set for touch screens.
 */
export class MouseLock {
  private readonly canvas: HTMLCanvasElement;
  private enabled = false;
  private wanted = false;
  private retry = 0;
  private wasHeld = false;
  private refusals = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    document.addEventListener("pointerlockchange", () => this.changed());
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") return;
      this.wanted = false; // the player has changed to a finger or a pen
      clearTimeout(this.retry);
      this.changed();
    });
    // The browser's menu would interrupt the game
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    // On release, so that the press itself can't use anything yet
    canvas.addEventListener("pointerup", (event) => {
      if (this.enabled && event.pointerType === "mouse") this.request();
    });
  }

  /** Whether the mouse controls the game at this moment. */
  get active(): boolean {
    return this.enabled && this.locked;
  }

  /** Whether the player has to drag, because the browser keeps the mouse. */
  get mustDrag(): boolean {
    return this.enabled && !this.locked && !this.wasHeld && this.refusals > 1;
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Has to be called directly from a click. */
  request(): void {
    this.wanted = true;
    void this.lock(true);
  }

  /** Let the mouse control the game. Until then it is only held. */
  enable(): void {
    this.enabled = true;
    this.changed();
  }

  /** Give the mouse back for good. */
  release(): void {
    this.enabled = false;
    this.wanted = false;
    clearTimeout(this.retry);
    if (this.locked) document.exitPointerLock();
    this.changed();
  }

  private async lock(mayRetry: boolean): Promise<void> {
    clearTimeout(this.retry);
    if (this.locked || !this.wanted) return;
    try {
      await this.canvas.requestPointerLock();
      // The game ended in the meantime, or the player changed to touch
      if (!this.wanted) document.exitPointerLock();
    } catch {
      // Too soon after Escape. If it fails again, the player can click again.
      if (mayRetry) {
        this.refusals++; // only real clicks count
        this.changed();
        this.retry = window.setTimeout(() => void this.lock(false), RETRY_AFTER);
      }
    }
  }

  private changed(): void {
    if (this.locked) this.wasHeld = true;
    const { classList } = this.canvas;
    classList.toggle("mouse-held", this.active);
    const isFree = this.enabled && this.wanted && !this.locked;
    classList.toggle("mouse-free", isFree && !this.mustDrag);
    classList.toggle("mouse-drag", isFree && this.mustDrag);
  }
}
