import type { Vector2 } from "three";

const DEAD_ZONE = 0.2;
const HOLD_DELAY = 0.2; // seconds before a touch counts as walking, not tapping

/**
 * One way to control movement. `move` receives x (right) and y (backwards),
 * where 1 is walking speed. Returns false if the player isn't using it.
 */
export interface MovementInput {
  readMove(move: Vector2): boolean;
  /** Turning, in the same directions, for devices with a second stick. */
  readTurn?(turn: Vector2): boolean;
}

export class KeyboardInput implements MovementInput {
  private readonly keys = new Set<string>();

  constructor() {
    window.addEventListener("keydown", (event) => {
      if (event.metaKey || event.target instanceof HTMLInputElement) return;
      this.keys.add(event.code);
      if (event.code.startsWith("Arrow")) event.preventDefault();
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.code));
    // Without these, a key can get stuck when its keyup goes elsewhere
    window.addEventListener("blur", () => this.keys.clear());
    window.addEventListener("contextmenu", (event) => {
      if (!event.defaultPrevented) this.keys.clear(); // the menu opens
    });
  }

  readMove(move: Vector2): boolean {
    const down = (...codes: string[]) =>
      Number(codes.some((code) => this.keys.has(code)));
    move.set(
      down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"),
      down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp"),
    );
    move.normalize(); // walking diagonally isn't faster
    if (this.keys.has("ShiftLeft")) move.multiplyScalar(2);
    return move.lengthSq() > 0;
  }
}

/** Hold one finger to walk forwards, two to walk backwards. */
export class TouchInput implements MovementInput {
  private fingers = 0;
  private since = 0;

  constructor(canvas: HTMLCanvasElement) {
    const update = (event: TouchEvent) => {
      if (this.fingers === 0) this.since = performance.now();
      this.fingers = event.targetTouches.length;
    };
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) {
      canvas.addEventListener(type, update, { passive: true });
    }
  }

  readMove(move: Vector2): boolean {
    const held = (performance.now() - this.since) / 1000;
    if (this.fingers === 0 || held < HOLD_DELAY) return false;
    move.set(0, this.fingers === 1 ? -1 : 1);
    return true;
  }
}

export class GamepadInput implements MovementInput {
  readMove(move: Vector2): boolean {
    const gamepad = this.find();
    if (!gamepad) return false;
    const { axes, buttons } = gamepad;
    const pressed = (index: number) => Number(buttons[index]?.pressed ?? false);
    move.set(
      pressed(15) - pressed(14) || axes[0] || 0,
      pressed(13) - pressed(12) || axes[1] || 0,
    );
    return ignoreDrift(move);
  }

  readTurn(turn: Vector2): boolean {
    const gamepad = this.find();
    if (!gamepad) return false;
    turn.set(gamepad.axes[2] ?? 0, gamepad.axes[3] ?? 0);
    return ignoreDrift(turn);
  }

  private find(): Gamepad | undefined {
    return navigator.getGamepads().find((gamepad) => gamepad !== null) ?? undefined;
  }
}

/** Sticks rarely rest at exactly zero. */
function ignoreDrift(stick: Vector2): boolean {
  if (Math.abs(stick.x) <= DEAD_ZONE) stick.x = 0;
  if (Math.abs(stick.y) <= DEAD_ZONE) stick.y = 0;
  return stick.lengthSq() > 0;
}
