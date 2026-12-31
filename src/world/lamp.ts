import gsap from "gsap";
import {
  PointLight,
  type ColorRepresentation,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { place, type Placement, type Vec3 } from "../engine/transform";
import type { Room, RoomLight } from "./room";

interface LampType {
  model: string;
  /** Wall lamps glow but have no light source, because lights are expensive. */
  light?: { position: Vec3; intensity: number; distance: number; decay: number };
}

const TYPES = {
  ceiling: {
    model: "/models/lamp-ceiling.glb",
    light: { position: [0, -0.17, 0], intensity: 1.2, distance: 6, decay: 1 },
  },
  wall: { model: "/models/lamp-wall.glb" },
  chandelier: {
    model: "/models/lamp-chandelier.glb",
    light: { position: [0, 1.96, 0], intensity: 1, distance: 6, decay: 2 },
  },
} satisfies Record<string, LampType>;

interface LampLook {
  glass: ColorRepresentation;
  glow: number;
  light: ColorRepresentation;
  /** Share of the lamp type's own intensity. */
  brightness: number;
}

const LOOKS = {
  normal: { glass: 0xffffaa, glow: 6, light: 0xffffaa, brightness: 1 },
  red: { glass: 0xff0000, glow: 6, light: 0xff0000, brightness: 1 },
  decayed: { glass: 0xc8d27a, glow: 2.5, light: 0xb8c96a, brightness: 0.65 },
  frosted: { glass: 0xdde8ff, glow: 4, light: 0xd6e6ff, brightness: 0.85 },
} satisfies Record<string, LampLook>;

const OFF: LampLook = { glass: 0x2a2a02, glow: 0, light: 0x8a8568, brightness: 0 };

export type LampLookName = keyof typeof LOOKS;

/** One burst of flickering: brightness to reach, seconds to get there. */
const BURST: [brightness: number | "base", seconds: number][] = [
  [0.1, 0.05],
  [1.4, 0.05],
  [0, 0.04],
  [1.6, 0.08],
  [0.3, 0.04],
  ["base", 0.2],
];
const BURST_SECONDS = BURST.reduce((sum, [, seconds]) => sum + seconds, 0);

interface LampOptions extends Placement {
  type: keyof typeof TYPES;
  look?: LampLookName;
  parent?: Object3D;
}

export class Lamp {
  readonly light: RoomLight<PointLight> | null = null;
  private look: LampLook;
  private glass: MeshStandardMaterial | null = null;
  private readonly intensity: number = 0;
  private flickering: gsap.core.Timeline | null = null;

  static async create(room: Room, options: LampOptions): Promise<Lamp> {
    const model = await room.world.assets.model(TYPES[options.type].model);
    return new Lamp(room, options, model);
  }

  private constructor(room: Room, options: LampOptions, model: Object3D) {
    const group = place(model, options);
    (options.parent ?? room.group).add(group);
    model.traverse((node) => {
      const mesh = node as Mesh<never, MeshStandardMaterial>;
      if (!mesh.isMesh || !mesh.material.name.startsWith("lamp_glass")) return;
      // Lamps share materials, but each one changes colour on its own
      this.glass = mesh.material = mesh.material.clone();
    });
    const type: LampType = TYPES[options.type];
    if (type.light) {
      const { position, intensity, distance, decay } = type.light;
      const light = new PointLight(0xffffff, intensity, distance, decay);
      light.position.set(...position);
      this.light = room.addLight(light, group);
      this.intensity = intensity;
    }
    this.look = LOOKS[options.look ?? "normal"];
    this.on();
    room.lamps.push(this);
  }

  /** What the lamp looks like when it is on. Also switches it on. */
  setLook(name: LampLookName): void {
    this.look = LOOKS[name];
    this.on();
  }

  on(): void {
    this.flickering?.kill();
    this.apply(this.look);
  }

  off(): void {
    this.flickering?.kill();
    this.apply(OFF);
  }

  /** Flicker in bursts for some seconds, then stay on. */
  async flicker(seconds: number): Promise<void> {
    this.flickering?.kill();
    const { look } = this;
    const state = { brightness: look.brightness };
    const update = () => this.apply(look, state.brightness);
    const timeline = gsap.timeline();
    this.flickering = timeline;

    // Lamps start at different moments, so that they don't flicker in step
    let start = Math.random() * Math.min(0.4, Math.max(0, seconds - BURST_SECONDS));
    do {
      let time = start;
      for (const [target, duration] of BURST) {
        const brightness = target === "base" ? look.brightness : target;
        timeline.to(state, { brightness, duration, onUpdate: update }, time);
        time += duration;
      }
      timeline.call(() => this.apply(OFF), [], time);
      start = time + 0.4 + Math.random() * 0.2;
    } while (start + BURST_SECONDS <= seconds);
    // On a tie with the last off(), being added later makes this one win
    timeline.call(() => this.on(), [], Math.max(seconds, timeline.duration()));

    // Not awaiting the timeline: on() and off() kill it, and that would hang
    await gsap.delayedCall(timeline.duration(), () => {});
  }

  private apply(look: LampLook, brightness = look.brightness): void {
    if (this.glass) {
      this.glass.color.set(look.glass);
      this.glass.emissive.set(look.glass);
      this.glass.emissiveIntensity =
        look.glow * (look.brightness > 0 ? brightness / look.brightness : 0);
    }
    if (this.light) {
      this.light.light.color.set(look.light);
      this.light.intensity = this.intensity * brightness;
    }
  }
}
