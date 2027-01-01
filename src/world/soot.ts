import gsap from "gsap";
import {
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MathUtils,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
} from "three";

const WISPS = 20;
/** From the seam to the edge of the body that comes through it, in metres. */
const BODY = 0.24;
/** How far the stain reaches from the seam, in metres. */
const REACH = 0.62;
/** Brightness of the smoke. Pure black would not show in the dark. */
const SMOKE_COLOR = "vec3(0.0095, 0.0062, 0.0036)";

const NOISE = /* glsl */ `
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
  float cloud(vec2 p) {
    return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 3.1) * 0.15;
  }`;

/** Ends like three.js's own materials, so that colours match the rest. */
const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

/**
 * Where something comes through a wall: a black stain spreads over the wall and
 * smoke creeps over it, away from the body and never in front of it. The wall is the plane z = 0 and faces +z. The seam is a
 * line of four points on it. The graphics card does all the moving.
 */
export class Soot extends Group {
  private readonly time = { value: 0 };
  private readonly spread = { value: 0 };
  private readonly smoke = { value: 0 };

  /** `left` and `right` are where the stain has to stop, such as in a corner. */
  constructor(
    seam: readonly [Vector2, Vector2, Vector2, Vector2],
    left: number,
    right: number,
  ) {
    super();
    this.add(this.createStain(seam, left, right), this.createSmoke(seam));
    this.visible = false;
  }

  appear(): void {
    this.visible = true;
    gsap.to(this.spread, { value: 1, duration: 3.5, ease: "power2.out" });
    gsap
      .timeline()
      .to(this.smoke, { value: 1, duration: 0.8, ease: "power2.out" })
      .to(this.smoke, { value: 0.65, duration: 6, ease: "sine.inOut" });
  }

  vanish(): void {
    const levels = [this.spread, this.smoke];
    gsap.killTweensOf(levels);
    gsap.to(levels, {
      value: 0,
      duration: 1.2,
      onComplete: () => void (this.visible = false),
    });
  }

  update(dt: number): void {
    if (this.visible) this.time.value += dt;
  }

  private createStain(seam: readonly Vector2[], left: number, right: number): Mesh {
    const [bottom, top] = [0.06, 2.75];
    const geometry = new PlaneGeometry(right - left, top - bottom);
    geometry.translate((left + right) / 2, (top + bottom) / 2, 0);
    const material = new ShaderMaterial({
      uniforms: { seam: { value: seam }, spread: this.spread },
      vertexShader: /* glsl */ `
        varying vec2 spot;
        void main() {
          spot = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 seam[4];
        uniform float spread;
        varying vec2 spot;
        ${NOISE}
        float toLine(vec2 p, vec2 a, vec2 b) {
          vec2 along = b - a;
          return distance(p, a + along * clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0));
        }
        void main() {
          float away = min(toLine(spot, seam[0], seam[1]),
                           min(toLine(spot, seam[1], seam[2]), toLine(spot, seam[2], seam[3])));
          if (away > 1.7) discard;
          // Soot climbs, and runs down in streaks
          float above = smoothstep(1.2, 2.3, spot.y);
          float streaks = pow(noise(vec2(spot.x * 17.0, spot.y * 0.9)), 2.0);
          float below = 1.0 - smoothstep(0.3, 1.5, spot.y);
          float reach = ${REACH.toFixed(2)} * (1.0 + 0.5 * above) + 0.75 * streaks * below;
          float edge = away + (cloud(spot * 5.0) - 0.5) * 0.6;
          float alpha = 1.0 - smoothstep(0.35, 1.0, edge / max(reach * spread, 0.001));
          gl_FragColor = vec4(vec3(0.0006), alpha * 0.97 * smoothstep(0.0, 0.15, spread));
          ${OUTPUT}
        }`,
      transparent: true,
      depthWrite: false,
    });
    return new Mesh(geometry, material);
  }

  private createSmoke(seam: readonly Vector2[]): Mesh {
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute("position", quad.getAttribute("position"));
    const wisps = new Float32Array(WISPS * 3);
    const directions = new Float32Array(WISPS * 2);
    const spot = new Vector2();
    const away = new Vector2();
    for (let i = 0; i < WISPS; i++) {
      // Around the body: above it, below it, and now and then past its end
      const along = MathUtils.lerp(0.3, 2.99, (i * 0.618) % 1);
      const part = Math.floor(along);
      away.subVectors(seam[part + 1], seam[part]).normalize();
      spot.lerpVectors(seam[part], seam[part + 1], along - part);
      if (i % 6 === 5) spot.copy(seam[3]);
      else away.set(-away.y, away.x).multiplyScalar(i % 2 ? -1 : 1);
      spot.addScaledVector(away, BODY);
      wisps.set([spot.x, spot.y, i / WISPS], i * 3);
      directions.set([away.x, away.y], i * 2);
    }
    geometry.setAttribute("wisp", new InstancedBufferAttribute(wisps, 3));
    geometry.setAttribute("direction", new InstancedBufferAttribute(directions, 2));
    geometry.boundingSphere = new Sphere(new Vector3(seam[1].x, seam[1].y, 0), 2.5);

    const material = new ShaderMaterial({
      uniforms: { time: this.time, smoke: this.smoke },
      vertexShader: /* glsl */ `
        attribute vec3 wisp; // where it starts on the wall, and when
        attribute vec2 direction; // away from the body
        uniform float time;
        varying vec2 corner;
        varying vec2 drift;
        varying float fade;
        void main() {
          float seed = wisp.z * 91.7;
          float age = fract(time / (5.0 + fract(seed * 1.7) * 2.5) + wisp.z);
          float turn = seed + time * (fract(seed) - 0.5) * 0.3;
          mat2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
          // Flat against the wall, so that it stays behind what sticks out of it
          float size = mix(0.13, 0.42, sqrt(age));
          vec2 middle = wisp.xy + direction * 0.6 * (1.0 - pow(1.0 - age, 2.0));
          middle.x += 0.07 * sin(time * 0.5 + seed) * age;
          middle.y -= 0.18 * age * age;
          vec3 place = vec3(middle + turned * position.xy * size, 0.01 + 0.05 * fract(seed * 3.1));
          vec4 view = modelViewMatrix * vec4(place, 1.0);
          corner = position.xy;
          drift = vec2(seed, seed * 0.37 - time * 0.12);
          fade = smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.45, 1.0, age));
          fade *= smoothstep(0.45, 1.1, -view.z); // flat smoke looks wrong up close
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: /* glsl */ `
        uniform float smoke;
        varying vec2 corner;
        varying vec2 drift;
        varying float fade;
        ${NOISE}
        void main() {
          float shape = 1.0 - smoothstep(0.1, 1.0, length(corner));
          if (shape * fade * smoke < 0.004) discard;
          float density = smoothstep(0.2, 0.62, cloud(corner * 1.6 + drift) * (0.45 + 0.75 * shape));
          gl_FragColor = vec4(${SMOKE_COLOR}, density * shape * fade * smoke * 0.95);
          ${OUTPUT}
        }`,
      transparent: true,
      depthWrite: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 1; // over the stain
    return mesh;
  }
}
