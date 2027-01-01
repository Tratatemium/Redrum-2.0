import gsap from "gsap";
import {
  AdditiveBlending,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  type SpotLight,
} from "three";
import { createHaloTexture } from "./lamp";
import type { RoomLight } from "./room";

/** Brightness of the light: of embers alone, and with flames. */
const EMBERS = 7;
const FLAMES = 20;

/**
 * A fire that has burned down to its embers, until `flare()` brings it back.
 * It is the flames, and it drives the embers and the light that belong to them.
 */
export class Fire extends Group {
  /** From 0, embers, to 1, burning. */
  private readonly heat = { value: 0 };
  private readonly time = { value: 0 };
  private power = 1;
  private readonly light: RoomLight<SpotLight>;
  private readonly embers: MeshBasicMaterial;
  /** The glow on the hearth, where the light itself doesn't reach. */
  private readonly hearth = new MeshBasicMaterial({
    map: createHaloTexture(),
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  private readonly flames = new Group();

  constructor(light: RoomLight<SpotLight>, embers: MeshBasicMaterial) {
    super();
    this.light = light;
    this.embers = embers;
    const material = this.createMaterial();
    const geometry = new PlaneGeometry(0.8, 0.72);
    geometry.translate(0, 0.36, 0);
    for (const [z, turn] of [
      [0, 0],
      [0.07, 0.5],
      [-0.05, -0.45],
    ]) {
      const flame = new Mesh(geometry, material);
      flame.position.z = z;
      flame.rotation.y = turn;
      this.flames.add(flame);
    }
    // On the stones in front, and on the back of the fireplace
    const floor = new Mesh(new PlaneGeometry(2, 1.5), this.hearth);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.095, 0.25); // clear of the floor, or it flickers
    const back = new Mesh(new PlaneGeometry(1.14, 1.1), this.hearth);
    back.position.set(0, 0.2, -0.18);
    this.add(this.flames, floor, back);
  }

  flare(): void {
    gsap
      .timeline()
      .to(this.heat, { value: 1.5, duration: 0.35, ease: "power3.out" })
      .to(this.heat, { value: 1, duration: 1.8, ease: "sine.inOut" });
  }

  /** 0 when the lights of the hotel fail, 1 otherwise. */
  setPower(power: number): void {
    this.power = power;
    this.apply();
  }

  update(dt: number): void {
    this.time.value += dt;
    this.apply();
  }

  private apply(): void {
    const t = this.time.value;
    const { value: heat } = this.heat;
    // Embers breathe slowly, flames jump
    const breath = 1 + 0.16 * Math.sin(t * 1.3) + 0.08 * Math.sin(t * 3.1 + 1);
    const jump = 1 + 0.1 * Math.sin(t * 11) + 0.08 * Math.sin(t * 17.3 + 2);
    const share = Math.min(heat, 1);
    const flicker = MathUtils.lerp(breath, jump, share);
    this.light.intensity = MathUtils.lerp(EMBERS, FLAMES, heat) * flicker * this.power;
    this.embers.color.setScalar((1 + 0.6 * heat) * breath * this.power);
    const glow = MathUtils.lerp(0.1, 0.42, heat) * flicker * this.power;
    this.hearth.color.setRGB(glow, glow * 0.3, glow * 0.06);
    this.flames.visible = heat * this.power > 0.01;
  }

  private createMaterial(): ShaderMaterial {
    return new ShaderMaterial({
      uniforms: { time: this.time, heat: this.heat },
      vertexShader: /* glsl */ `
        varying vec2 spot;
        varying float seed;
        void main() {
          spot = uv;
          seed = modelMatrix[0][0] * 7.0 + modelMatrix[2][0] * 13.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        uniform float heat;
        varying vec2 spot;
        varying float seed;
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 p = vec2(spot.x * 5.0 + seed, spot.y * 3.0 - time * 2.6);
          float n = noise(p) * 0.65 + noise(p * 2.3 + 4.0) * 0.35;
          float side = abs(spot.x - 0.5) * 2.0;
          float tongues = 0.35 + 0.65 * noise(vec2(spot.x * 6.0 + seed, time * 1.4));
          float height = min(heat, 1.4) * 0.72 * tongues * (1.0 - side * side);
          float body = height - spot.y + (n - 0.5) * 0.5 * smoothstep(0.0, 0.3, spot.y);
          float glow = smoothstep(0.0, 0.3, body) * (1.0 - smoothstep(0.7, 1.0, side));
          glow *= 1.0 - smoothstep(0.85, 1.0, spot.y);
          vec3 color = mix(vec3(0.75, 0.07, 0.005), vec3(1.0, 0.5, 0.11), smoothstep(0.1, 0.55, body));
          gl_FragColor = vec4(color * glow * 0.75, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: 2,
    });
  }
}
