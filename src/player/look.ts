import { Euler, MathUtils, Quaternion } from "three";

const MOUSE_SPEED = 0.002; // radians per pixel
const TILT_SPEED = Math.PI; // radians per screen width, for touch
const LIMIT = Math.PI / 2;

/** Turns mouse drags, touch drags and phone tilting into a view direction. */
export class Look {
  yaw = 0;
  pitch = 0;
  private readonly tilt = new Tilt();

  constructor(canvas: HTMLCanvasElement) {
    let last: { x: number; y: number } | null = null;
    canvas.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      last = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId); // keep turning off the edge
      canvas.classList.add("looking");
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!event.isPrimary || !last) return;
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      last = { x: event.clientX, y: event.clientY };
      if (event.pointerType === "touch") {
        // A finger drags the world, a mouse turns the head
        const speed = TILT_SPEED / canvas.clientWidth;
        this.turn(dx * speed, this.tilt.active ? 0 : dy * speed);
      } else {
        this.turn(-dx * MOUSE_SPEED, -dy * MOUSE_SPEED);
      }
    });
    const end = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      last = null;
      canvas.classList.remove("looking");
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = MathUtils.clamp(this.pitch + pitch, -LIMIT, LIMIT);
  }

  /** Follow the phone's own movement. Has to be called from a click on iOS. */
  enableTilt(): void {
    if (window.matchMedia("(pointer: coarse)").matches) void this.tilt.enable();
  }

  /** The direction to apply this frame, as angles for the rig and the camera. */
  update(): { yaw: number; pitch: number; roll: number } {
    const tilt = this.tilt.read();
    this.yaw += tilt.turned;
    return {
      yaw: this.yaw,
      pitch: MathUtils.clamp(this.pitch + tilt.pitch, -LIMIT, LIMIT),
      roll: tilt.roll,
    };
  }
}

/** Reads the phone's orientation sensor. */
class Tilt {
  active = false;
  private event: DeviceOrientationEvent | null = null;
  private lastYaw: number | null = null;
  private readonly rotation = new Quaternion();
  private readonly euler = new Euler();
  private readonly step = new Quaternion();

  async enable(): Promise<void> {
    if (typeof DeviceOrientationEvent === "undefined") return;
    // Only iOS asks for permission
    const { requestPermission } = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<PermissionState>;
    };
    try {
      if (requestPermission && (await requestPermission()) !== "granted") return;
    } catch {
      return;
    }
    window.addEventListener("deviceorientation", (event) => {
      if (event.alpha === null) return; // no sensor
      this.event = event;
      this.active = true;
    });
  }

  read(): { turned: number; pitch: number; roll: number } {
    if (!this.event) return { turned: 0, pitch: 0, roll: 0 };
    const [alpha, beta, gamma, screen] = [
      this.event.alpha ?? 0,
      this.event.beta ?? 0,
      this.event.gamma ?? 0,
      window.screen.orientation?.angle ?? 0,
    ].map(MathUtils.degToRad);
    this.rotation.setFromEuler(this.euler.set(beta, alpha, -gamma, "YXZ"));
    // The camera looks out of the back of the phone, not out of the top
    this.rotation.multiply(this.step.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
    this.rotation.multiply(
      this.step.set(0, 0, -Math.sin(screen / 2), Math.cos(screen / 2)),
    );
    const { x, y, z } = this.euler.setFromQuaternion(this.rotation, "YXZ");
    const delta = y - (this.lastYaw ?? y);
    this.lastYaw = y;
    return {
      turned: MathUtils.euclideanModulo(delta + Math.PI, Math.PI * 2) - Math.PI,
      pitch: x,
      roll: z,
    };
  }
}
