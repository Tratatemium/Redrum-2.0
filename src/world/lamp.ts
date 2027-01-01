import gsap from "gsap";
import {
  AdditiveBlending,
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  SRGBColorSpace,
  Vector3,
  type Box3,
  type ColorRepresentation,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { place, type Placement, type Vec3 } from "../engine/transform";
import type { Flickering } from "./glow";
import type { Room, RoomLight } from "./room";

interface Ring {
  count: number;
  radius: number;
}

interface LampType {
  model: string;
  /** Bulbs in a circle around the middle, the first one towards x. */
  ring?: Ring;
  /**
   * Wall lamps have no light source, because lights are expensive. They have a
   * patch of light on the wall instead.
   */
  halo?: boolean;
  light?: { position: Vec3; intensity: number; distance: number; decay: number };
}

const TYPES = {
  ceiling: {
    model: "/models/lamp-ceiling.glb",
    light: { position: [0, -0.17, 0], intensity: 1.2, distance: 6, decay: 1 },
  },
  wall: { model: "/models/lamp-wall.glb", halo: true },
  chandelier: {
    model: "/models/lamp-chandelier.glb",
    // As in tools/lamps.py
    ring: { count: 6, radius: 0.425 },
    light: { position: [0, -0.54, 0], intensity: 1, distance: 6, decay: 2 },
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
  normal: { glass: 0xffc980, glow: 6, light: 0xffdca4, brightness: 1.25 },
  red: { glass: 0xff0000, glow: 2.2, light: 0xff0000, brightness: 1 },
  decayed: { glass: 0xc8d27a, glow: 2.5, light: 0xb8c96a, brightness: 0.85 },
  frosted: { glass: 0xdde8ff, glow: 4, light: 0xd6e6ff, brightness: 0.85 },
} satisfies Record<string, LampLook>;

const OFF: LampLook = { glass: 0x6e6a60, glow: 0, light: 0x8a8568, brightness: 0 };

export type LampLookName = keyof typeof LOOKS;

/** A lamp that is about to give up: dimmer than others, and it stutters. */
export interface Failing {
  /** Share of a healthy lamp's brightness. */
  level: number;
  /** Shortest and longest time between stutters, in seconds. */
  pause: readonly [number, number];
}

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

/** Share of a failing lamp's brightness, and seconds to get there. */
const STUTTER: [share: number, seconds: number][] = [
  [0.35, 0.05],
  [0.9, 0.06],
  [0.15, 0.05],
  [0.25, 0.18],
  [1.1, 0.06],
  [0.6, 0.08],
  [1, 0.4],
];

const ONE_BULB: Ring = { count: 1, radius: 0 };

/** Narrow enough to end before a door frame or a corner. */
const HALO_SIZE = [0.84, 1.5] as const;
const HALO_BRIGHTNESS = 0.16;
const haloGeometry = new PlaneGeometry(...HALO_SIZE);
const haloTexture = createWallGlowTexture();

interface LampOptions extends Placement {
  type: keyof typeof TYPES;
  look?: LampLookName;
  parent?: Object3D;
}

export class Lamp implements Flickering {
  readonly light: RoomLight<PointLight> | null = null;
  private look: LampLook;
  private glass: MeshStandardMaterial | null = null;
  private readonly halo: MeshBasicMaterial | null = null;
  /** The lamp's own light on its metal, for lamps without a light source. */
  private readonly shine = new Color();
  /** Metal whose picture has the glow of the bulb on it. */
  private readonly glowingMetal: MeshStandardMaterial[] = [];
  private readonly intensity: number = 0;
  /** How bright it is now, where 1 is normal. */
  level = 1;
  private flickering: gsap.core.Timeline | null = null;
  private failing: Failing | null = null;

  static async create(room: Room, options: LampOptions): Promise<Lamp> {
    const model = await room.world.assets.model(TYPES[options.type].model);
    return new Lamp(room, options, model);
  }

  private constructor(room: Room, options: LampOptions, model: Object3D) {
    const group = place(model, options);
    (options.parent ?? room.group).add(group);
    const type: LampType = TYPES[options.type];
    const bulb = new Vector3();
    const metal: Mesh<never, MeshStandardMaterial>[] = [];
    model.traverse((node) => {
      const mesh = node as Mesh<never, MeshStandardMaterial>;
      if (!mesh.isMesh) return;
      if (!mesh.material.name.startsWith("lamp_glass")) {
        metal.push(mesh);
        return;
      }
      // Lamps share materials, but each one changes colour on its own
      this.glass = mesh.material = mesh.material.clone();
      const { geometry } = mesh as Mesh;
      geometry.computeBoundingBox();
      bulb.copy(addBulb(this.glass, geometry.boundingBox!, type.ring));
    });
    if (type.halo || type.ring) {
      for (const mesh of metal) {
        mesh.material = mesh.material.clone();
        addShine(mesh.material, bulb, this.shine, type.ring);
      }
    }
    for (const mesh of metal) {
      if (!mesh.material.emissiveMap) continue;
      mesh.material = mesh.material.clone();
      this.glowingMetal.push(mesh.material);
    }
    if (type.halo) {
      this.halo = new MeshBasicMaterial({
        map: haloTexture,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const halo = new Mesh(haloGeometry, this.halo);
      halo.position.set(0, bulb.y, 0.005); // behind the glass, just off the wall
      model.add(halo);
    }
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

  /** Make the lamp fail from now on, or repair it. Also switches it on. */
  setFailing(failing: Failing | null): void {
    this.failing = failing;
    this.on();
  }

  on(): void {
    this.flickering?.kill();
    this.apply(this.look, this.brightness);
    if (this.failing) this.stutter(this.failing);
  }

  off(): void {
    this.flickering?.kill();
    this.apply(OFF);
  }

  /** Flicker in bursts for some seconds, then stay on. */
  async flicker(seconds: number): Promise<void> {
    this.flickering?.kill();
    const { look, brightness: base } = this;
    const state = { brightness: base };
    const update = () => this.apply(look, state.brightness);
    const timeline = gsap.timeline();
    this.flickering = timeline;

    // Lamps start at different moments, so that they don't flicker in step
    let start = Math.random() * Math.min(0.4, Math.max(0, seconds - BURST_SECONDS));
    do {
      let time = start;
      for (const [target, duration] of BURST) {
        const brightness = target === "base" ? base : target;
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

  /** What the lamp burns at when nothing happens to it. */
  private get brightness(): number {
    return this.look.brightness * (this.failing?.level ?? 1);
  }

  /** Wait a while, stutter, and start over. */
  private stutter({ pause }: Failing): void {
    const { look, brightness: base } = this;
    const state = { brightness: base };
    const timeline = gsap.timeline({ delay: gsap.utils.random(...pause) });
    for (const [share, duration] of STUTTER) {
      timeline.to(state, {
        brightness: base * share,
        duration,
        onUpdate: () => this.apply(look, state.brightness),
      });
    }
    timeline.call(() => this.on());
    this.flickering = timeline;
  }

  private apply(look: LampLook, brightness = look.brightness): void {
    // 1 is the look's normal brightness
    const share = look.brightness > 0 ? brightness / look.brightness : 0;
    this.level = share;
    if (this.glass) {
      // Next to its own bulb, the light of other lamps hardly shows on glass
      this.glass.color.set(look.glass).multiplyScalar(look.glow > 0 ? 0.1 : 1);
      this.glass.emissive.set(look.glass);
      this.glass.emissiveIntensity = look.glow * share;
    }
    for (const metal of this.glowingMetal) metal.emissiveIntensity = share;
    this.halo?.color.set(look.light).multiplyScalar(HALO_BRIGHTNESS * brightness);
    this.shine.set(look.light).multiplyScalar(brightness);
    if (this.light) {
      this.light.light.color.set(look.light);
      this.light.intensity = this.intensity * brightness;
    }
  }
}

/**
 * Make glass brightest where the bulb is behind it, and deeper in colour towards
 * its edges. Works from any side, because it follows the line of sight. Returns
 * where the bulb is.
 */
function addBulb(
  glass: MeshStandardMaterial,
  { min, max }: Box3,
  ring: Ring = ONE_BULB,
): Vector3 {
  const center = new Vector3().addVectors(min, max).divideScalar(2);
  const size = (max.x - min.x - 2 * ring.radius) * 0.21;
  glass.onBeforeCompile = (shader) => {
    shader.uniforms.bulb = { value: center };
    shader.uniforms.bulbSize = { value: size };
    shader.uniforms.bulbCount = { value: ring.count };
    shader.uniforms.ringRadius = { value: ring.radius };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 bulb;
        uniform float bulbCount;
        uniform float ringRadius;
        varying vec3 vBulb;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        // The bulb of the glass that this point belongs to
        float between = PI2 / bulbCount;
        float angle = floor(atan(position.z, position.x) / between + 0.5) * between;
        vec3 ownBulb = bulb + ringRadius * vec3(cos(angle), 0.0, sin(angle));
        vBulb = (modelViewMatrix * vec4(ownBulb, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float bulbSize;\nvarying vec3 vBulb;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float fromBulb = length(cross(normalize(vViewPosition), vBulb)) / bulbSize;
        totalEmissiveRadiance *= 0.1 + 0.9 * exp(-fromBulb * fromBulb);
        // Glass that is seen at an angle is thicker, which shows its shape
        totalEmissiveRadiance *= 0.45 + 0.55 * abs(dot(normal, normalize(vViewPosition)));`,
      );
  };
  return center;
}

/**
 * Let a bulb light the metal around it, without a real light. Bulbs in a ring count
 * as one round tube, which is close enough for what is between them.
 */
function addShine(
  metal: MeshStandardMaterial,
  bulb: Vector3,
  light: Color,
  ring: Ring = ONE_BULB,
): void {
  metal.onBeforeCompile = (shader) => {
    shader.uniforms.bulb = { value: bulb };
    shader.uniforms.bulbLight = { value: light };
    shader.uniforms.ringRadius = { value: ring.radius };
    // Squared metres. Several bulbs together reach further.
    shader.uniforms.bulbReach = { value: ring.count > 1 ? 0.03 : 0.008 };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 bulb;
        uniform float ringRadius;
        varying vec3 vToBulb;`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec2 outwards = position.xz / max(length(position.xz), 0.0001);
        vec3 nearBulb = bulb + ringRadius * vec3(outwards.x, 0.0, outwards.y);
        vToBulb = (modelViewMatrix * vec4(nearBulb, 1.0)).xyz - mvPosition.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 bulbLight;\nuniform float bulbReach;\nvarying vec3 vToBulb;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 toBulb = normalize(vToBulb);
        float near = 1.0 / (1.0 + dot(vToBulb, vToBulb) / bulbReach);
        float facing = max(0.0, 0.25 + 0.75 * dot(normal, toBulb));
        vec3 between = normalize(toBulb + normalize(vViewPosition));
        float gleam = pow(max(0.0, dot(normal, between)), 24.0);
        totalEmissiveRadiance += diffuseColor.rgb * bulbLight * near
          * (0.5 * facing + 1.2 * gleam);`,
      );
  };
}

/**
 * The light of a wall lamp on the wall behind it: bright next to the glass, with
 * a long soft edge. The lamp's cap keeps most of it from going up.
 */
function createWallGlowTexture(): DataTexture {
  const [width, height] = [128, 228];
  const bulbToWall = 0.13;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const u = (((i % width) + 0.5) / width) * 2 - 1;
    const v = ((Math.floor(i / width) + 0.5) / height) * 2 - 1; // -1 is the bottom
    const x = (u * HALO_SIZE[0]) / 2;
    const y = (v * HALO_SIZE[1]) / 2;
    const angle = Math.atan2(y, x);
    const near = (1 + (x * x + y * y) / bulbToWall ** 2) ** -1.1;
    const cap = 1 - 0.5 * Math.max(0, Math.sin(angle)) ** 2;
    // Old glass is uneven, which shows as faint rays
    const uneven = 1 + 0.07 * Math.sin(angle * 5 + 1) + 0.05 * Math.sin(angle * 9);
    const edge = Math.max(0, 1 - u * u) ** 1.5 * Math.max(0, 1 - v * v) ** 1.5;
    // The noise hides the steps between such dark shades
    const light = near * cap * uneven * edge * (0.96 + 0.08 * Math.random());
    data.fill(255 * Math.min(1, light) ** (1 / 2.2), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return toTexture(data, width, height);
}

/** A round patch of light that fades to nothing at the edges. */
export function createHaloTexture(): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / (size / 2) - 1;
    const y = (Math.floor(i / size) + 0.5) / (size / 2) - 1;
    const edge = Math.max(0, 1 - Math.hypot(x, y));
    data.fill(255 * edge * edge * (3 - 2 * edge), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  return toTexture(data, size, size);
}

function toTexture(data: Uint8Array, width: number, height: number): DataTexture {
  const texture = new DataTexture(data, width, height);
  texture.colorSpace = SRGBColorSpace; // or the edge would show
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
