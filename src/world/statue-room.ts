import gsap from "gsap";
import { MathUtils, Mesh, Object3D, SpotLight, type ColorRepresentation } from "three";
import { place, type Vec3 } from "../engine/transform";
import { Lamp } from "./lamp";
import { Room } from "./room";

const STATUE_MODEL = "/models/statue-room/statue.glb";
const STEP = 45; // degrees per click
const SOLVED_ANGLE = 90;

const PIECES = [
  { node: "statue-head", angle: 180, sound: "stone-heavy" },
  { node: "statue-torso", angle: -90, sound: "stone-light" },
  { node: "statue-legs", angle: 135, sound: "stone-heavy" },
] as const;

interface SpotOptions {
  color: ColorRepresentation;
  intensity: number;
  angle: number;
  distance: number;
  position: Vec3;
  rotation: Vec3;
}

/** First puzzle: turn the pieces of the statue until they line up. */
export class StatueRoom extends Room {
  override readonly ambient = 0.5;
  override readonly dimsCorridor = true;
  private statueLamp!: Lamp;
  private shadowLight!: SpotLight;
  private angles: number[] = PIECES.map(({ angle }) => angle);
  private solved = false;

  protected async build(): Promise<void> {
    const { assets, collision, interaction } = this.world;
    this.group.position.set(4.524, 0, 7.6);
    this.group.rotation.y = Math.PI / 2;

    const statue = place(null, { position: [0, -0.9, 0] });
    this.group.add(statue);
    const [room, base, lamp, ...pieces] = await Promise.all([
      assets.model("/models/statue-room/room.glb"),
      assets.model(STATUE_MODEL, "statue-bottom"),
      Lamp.create(this, {
        type: "chandelier",
        look: "red",
        position: [0, 1.5, 0],
        parent: statue,
      }),
      ...PIECES.map(({ node }) => assets.model(STATUE_MODEL, node)),
    ]);
    this.statueLamp = lamp;

    this.group.add(room);
    setShadows(room, { cast: false });
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(room);
    collision.add(room);

    statue.add(place(base, { position: [0, 0.9, 0], rotation: [0, 90, 0] }));
    setShadows(base, { cast: true });
    pieces.forEach((model, index) => {
      const { angle } = PIECES[index];
      const piece = place(model, { position: [0, 0.9, 0], rotation: [0, angle, 0] });
      setShadows(model, { cast: true });
      statue.add(piece);
      interaction.add(piece, () => this.turn(index, piece));
    });
    collision.addCircle(this.group.position.x, this.group.position.z, 0.42);

    this.shadowLight = this.addSpot({
      color: 0xfeffa8,
      intensity: 5,
      angle: 50,
      distance: 8,
      position: [0.678, 1.4, 4],
      rotation: [-90, 0, 0],
    });
    this.shadowLight.castShadow = true;
    this.shadowLight.shadow.mapSize.set(2048, 2048);
    this.shadowLight.shadow.bias = -0.001;
    // Shadows are only redrawn when something has moved
    this.shadowLight.shadow.autoUpdate = false;
    this.redrawShadows();

    this.addSpot({
      color: 0xfeffa8,
      intensity: 0.25,
      angle: 70,
      distance: 0.5,
      position: [-4.2, 1, 1.25],
      rotation: [-80, 3.3, 24],
    });
  }

  override onShown(): void {
    this.redrawShadows();
  }

  private turn(index: number, piece: Object3D): void {
    if (this.solved || gsap.isTweening(piece.rotation)) return;
    this.world.sounds.play(PIECES[index].sound);
    this.angles[index] -= STEP;
    gsap.to(piece.rotation, {
      y: MathUtils.degToRad(this.angles[index]),
      duration: 1,
      ease: "power2.out",
      onUpdate: () => this.redrawShadows(),
      onComplete: () => this.check(),
    });
  }

  private check(): void {
    const aligned = this.angles.every(
      (angle) => MathUtils.euclideanModulo(angle, 360) === SOLVED_ANGLE,
    );
    if (!aligned || this.solved) return;
    this.solved = true;
    this.statueLamp.setLook("normal");
    this.world.sounds.play("heres-johnny");
    this.world.events.emit("statue-solved");
  }

  private redrawShadows(): void {
    this.shadowLight.shadow.needsUpdate = true;
  }

  private addSpot(options: SpotOptions): SpotLight {
    const { color, intensity, distance, position, rotation } = options;
    const angle = MathUtils.degToRad(options.angle);
    const light = new SpotLight(color, intensity, distance, angle, 0.4, 2);
    // The light shines along its own -z axis
    const direction = new Object3D();
    const holder = place(direction, { position, rotation });
    direction.position.z = -1;
    this.group.add(holder);
    light.position.set(0, 0, 0); // three.js starts spotlights one metre up
    this.addLight(light, holder);
    direction.getWorldPosition(light.target.position);
    this.lightGroup.add(light.target);
    holder.removeFromParent();
    return light;
  }
}

function setShadows(root: Object3D, { cast }: { cast: boolean }): void {
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = cast;
    node.receiveShadow = true;
  });
}
