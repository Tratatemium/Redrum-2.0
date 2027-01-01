import { Group, MathUtils, Vector2, Vector3 } from "three";
import type { CollisionWorld } from "../engine/collision";
import type { Engine } from "../engine/engine";
import type { MouseLock } from "../engine/mouse-lock";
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
 * and looks up and down.
 */
export class Player {
  readonly rig = new Group();
  readonly screen: PlayerScreen;
  readonly frost: Frost;
  readonly look: Look;
  /** Where the player is, seen from above (x and z). */
  readonly position = new Vector2();
  /** Where it was one frame ago. */
  readonly previous = new Vector2();
  /** Whether the player is getting anywhere, for footsteps. */
  isWalking = false;
  canMove = false;
  /** From 0, upright, to 1, ducked. */
  crouch = 0;

  private readonly engine: Engine;
  private readonly collision: CollisionWorld;
  private readonly inputs: MovementInput[];
  private readonly stick = new Vector2();
  private readonly head = new Vector3();
  private readonly forward = new Vector3();
  private readonly toPoint = new Vector3();

  constructor(engine: Engine, collision: CollisionWorld, mouse: MouseLock) {
    this.engine = engine;
    this.collision = collision;
    const { camera, renderer, scene } = engine;
    camera.position.y = EYE_HEIGHT;
    camera.rotation.order = "YXZ";
    this.rig.add(camera);
    scene.add(this.rig);

    this.screen = new PlayerScreen(camera);
    this.frost = new Frost(camera);
    this.look = new Look(renderer.domElement, mouse);
    // The first one in use wins
    this.inputs = [
      new GamepadInput(),
      new KeyboardInput(),
      new TouchInput(renderer.domElement),
    ];
  }

  /** Put the player somewhere. `yaw` is in degrees, 0 looks along -z. */
  teleport(x: number, z: number, yaw?: number): void {
    this.rig.position.set(x, 0, z);
    this.position.set(x, z);
    this.previous.set(x, z);
    if (yaw !== undefined) this.look.yaw = (yaw * Math.PI) / 180;
  }

  /** Whether a point is within this many degrees of the middle of the view. */
  isLookingAt(point: Vector3, degrees: number): boolean {
    this.engine.camera.getWorldPosition(this.head);
    this.engine.camera.getWorldDirection(this.forward);
    const angle = this.toPoint.subVectors(point, this.head).angleTo(this.forward);
    return MathUtils.radToDeg(angle) < degrees;
  }

  update(dt: number): void {
    this.turn(dt);
    this.walk(dt);
    this.screen.update();
    this.frost.update();
  }

  private turn(dt: number): void {
    const { camera } = this.engine;
    for (const input of this.inputs) {
      if (!this.canMove || !input.readTurn?.(this.stick)) continue;
      const { x, y } = this.stick.multiplyScalar(-TURN_SPEED * dt);
      this.look.turn(x, y);
      break;
    }
    const { yaw, pitch, roll } = this.look.update();
    this.rig.rotation.y = yaw;
    camera.rotation.set(pitch, 0, roll);
    camera.position.y = MathUtils.lerp(EYE_HEIGHT, CROUCH_HEIGHT, this.crouch);
  }

  private walk(dt: number): void {
    this.previous.copy(this.position);
    const input = this.canMove && this.inputs.some((i) => i.readMove(this.stick));
    if (input) {
      const speed = MathUtils.lerp(WALK_SPEED, CROUCH_SPEED, this.crouch);
      const { x, y } = this.stick
        .rotateAround(ORIGIN, -this.rig.rotation.y)
        .multiplyScalar(speed * dt);
      this.collision.move(this.position, x, y, PLAYER_RADIUS);
      this.rig.position.set(this.position.x, 0, this.position.y);
    }
    const speed = this.position.distanceTo(this.previous) / Math.max(dt, 1e-3);
    this.isWalking = input && speed > 0.1;
  }
}

const ORIGIN = new Vector2();
