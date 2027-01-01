import { Group, MathUtils, Vector2, Vector3 } from "three";
import type { CollisionWorld } from "../engine/collision";
import type { Engine } from "../engine/engine";
import { Frost } from "./frost";
import { Look } from "./look";
import {
  GamepadInput,
  KeyboardInput,
  TouchInput,
  type MovementInput,
} from "./movement-input";
import { PlayerScreen } from "./screen";

const EYE_HEIGHT = 1.6;
const CROUCH_HEIGHT = 1.1;
const WALK_SPEED = 5; // metres per second
const CROUCH_SPEED = 2;
const TURN_SPEED = 2; // radians per second, with a stick
export const PLAYER_RADIUS = 0.25;

/**
 * The rig stands on the floor and turns left and right. The camera is inside it
 * and looks up and down, or follows the headset in VR.
 */
export class Player {
  readonly rig = new Group();
  readonly screen: PlayerScreen;
  readonly frost: Frost;
  readonly look: Look;
  /** Where the player's head is, seen from above (x and z). */
  readonly position = new Vector2();
  /** Where it was one frame ago. */
  readonly previous = new Vector2();
  /** Whether the player is getting anywhere, for footsteps. */
  isWalking = false;
  canMove = false;
  /** From 0, upright, to 1, ducked. In VR players duck themselves. */
  crouch = 0;

  private readonly engine: Engine;
  private readonly collision: CollisionWorld;
  private readonly inputs: MovementInput[];
  private readonly stick = new Vector2();
  private readonly head = new Vector3();
  private readonly forward = new Vector3();
  private readonly toPoint = new Vector3();
  private recentreIn = 0; // frames

  constructor(engine: Engine, collision: CollisionWorld) {
    this.engine = engine;
    this.collision = collision;
    const { camera, renderer, scene } = engine;
    camera.position.y = EYE_HEIGHT;
    camera.rotation.order = "YXZ";
    this.rig.add(camera);
    scene.add(this.rig);

    this.screen = new PlayerScreen(camera);
    this.frost = new Frost(camera);
    this.look = new Look(renderer.domElement);
    // The first one in use wins
    this.inputs = [
      new GamepadInput(engine),
      new KeyboardInput(),
      new TouchInput(renderer.domElement),
    ];
    renderer.xr.addEventListener("sessionstart", () => (this.recentreIn = 2));
    renderer.xr.addEventListener("sessionend", () => {
      this.rig.position.set(this.position.x, 0, this.position.y);
      camera.position.set(0, EYE_HEIGHT, 0);
      camera.scale.set(1, 1, 1);
    });
  }

  /** Put the player somewhere. `yaw` is in degrees, 0 looks along -z. */
  teleport(x: number, z: number, yaw?: number): void {
    this.updateHead();
    this.rig.position.x += x - this.head.x;
    this.rig.position.z += z - this.head.z;
    this.position.set(x, z);
    this.previous.set(x, z);
    if (yaw !== undefined) this.look.yaw = (yaw * Math.PI) / 180;
  }

  /** Whether a point is within this many degrees of the middle of the view. */
  isLookingAt(point: Vector3, degrees: number): boolean {
    this.updateHead();
    this.engine.camera.getWorldDirection(this.forward);
    const angle = this.toPoint.subVectors(point, this.head).angleTo(this.forward);
    return MathUtils.radToDeg(angle) < degrees;
  }

  update(dt: number): void {
    this.turn(dt);
    this.walk(dt);
    this.screen.update();
    this.frost.update(this.engine.presenting);
  }

  private turn(dt: number): void {
    const { camera, presenting } = this.engine;
    for (const input of this.inputs) {
      if (!this.canMove || !input.readTurn?.(this.stick)) continue;
      const { x, y } = this.stick.multiplyScalar(-TURN_SPEED * dt);
      this.look.turn(x, y);
      break;
    }
    const { yaw, pitch, roll } = this.look.update();
    if (presenting) {
      // Turn around the head, which may not be in the middle of the rig
      this.updateHead();
      const { x, z } = this.head;
      this.rig.rotation.y = yaw;
      this.updateHead();
      this.rig.position.x += x - this.head.x;
      this.rig.position.z += z - this.head.z;
    } else {
      this.rig.rotation.y = yaw;
      camera.rotation.set(pitch, 0, roll);
      camera.position.y = MathUtils.lerp(EYE_HEIGHT, CROUCH_HEIGHT, this.crouch);
    }
  }

  private walk(dt: number): void {
    this.previous.copy(this.position);
    this.updateHead();
    if (this.recentreIn > 0) {
      // The headset may be anywhere in the real room. Once its first pose has
      // arrived, move the rig so that the player continues where they were.
      this.recentreIn--;
      if (this.recentreIn > 0) return;
      this.rig.position.x += this.position.x - this.head.x;
      this.rig.position.z += this.position.y - this.head.z;
      this.updateHead();
    }

    const input = this.canMove && this.inputs.some((i) => i.readMove(this.stick));
    let [dx, dz] = [0, 0];
    if (input) {
      this.engine.camera.getWorldDirection(this.forward);
      const yaw = Math.atan2(-this.forward.x, -this.forward.z);
      const crouch = this.engine.presenting ? 0 : this.crouch;
      const speed = MathUtils.lerp(WALK_SPEED, CROUCH_SPEED, crouch);
      this.stick.rotateAround(ORIGIN, -yaw).multiplyScalar(speed * dt);
      dx = this.stick.x;
      dz = this.stick.y;
    }

    // Real steps in VR count too, so walls stop those as well: when the head
    // can't follow, the rig moves back by the difference
    dx += this.head.x - this.position.x;
    dz += this.head.z - this.position.y;
    if (dx !== 0 || dz !== 0) {
      this.collision.move(this.position, dx, dz, PLAYER_RADIUS);
      this.rig.position.x += this.position.x - this.head.x;
      this.rig.position.z += this.position.y - this.head.z;
    }
    const speed = this.position.distanceTo(this.previous) / Math.max(dt, 1e-3);
    this.isWalking = input && speed > 0.1;
  }

  private updateHead(): void {
    this.engine.camera.getWorldPosition(this.head);
  }
}

const ORIGIN = new Vector2();
