import {
  BufferAttribute,
  BufferGeometry,
  MathUtils,
  Points,
  PointsMaterial,
  Vector3,
} from "three";
import type { Vec3 } from "../engine/transform";

const FALL_SPEED = 1.5; // metres per second
const WIND_STRENGTH = 0.4;
const SWAY = 0.15;

/**
 * Falling snow in a box around its own position. The graphics card moves the
 * flakes: each one wraps around the box, so nothing has to be updated per flake.
 */
export class Snow extends Points<BufferGeometry, PointsMaterial> {
  private readonly uniforms = {
    travelled: { value: new Vector3() },
    snowTime: { value: 0 },
    box: { value: new Vector3() },
  };
  private readonly wind = { x: 0, z: 0, targetX: 0, targetZ: 0, left: 0 };

  constructor(count: number, box: Vec3) {
    const positions = Float32Array.from({ length: count * 3 }, (_, i) =>
      MathUtils.randFloatSpread(box[i % 3]),
    );
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    super(
      geometry,
      new PointsMaterial({
        color: 0xffffff,
        size: 0.02,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    this.uniforms.box.value.set(...box);
    this.renderOrder = 999;
    geometry.computeBoundingSphere();

    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 travelled;
          uniform vec3 box;
          uniform float snowTime;`,
        )
        .replace(
          "#include <begin_vertex>",
          `vec3 phase = fract(position.zxy * 7.31) * PI2;
          vec3 sway = vec3(sin(snowTime * 0.8 + phase.x), 0.0, cos(snowTime * 0.6 + phase.z));
          vec3 transformed = position + travelled + sway * ${(SWAY * 1.4).toFixed(3)};
          transformed = mod(transformed + box * 0.5, box) - box * 0.5;`,
        );
    };
  }

  update(dt: number): void {
    const { wind, uniforms } = this;
    wind.left -= dt;
    if (wind.left <= 0) {
      wind.targetX = MathUtils.randFloatSpread(2);
      wind.targetZ = MathUtils.randFloatSpread(2);
      wind.left = MathUtils.randFloat(3, 7);
    }
    wind.x = MathUtils.damp(wind.x, wind.targetX, 0.6, dt);
    wind.z = MathUtils.damp(wind.z, wind.targetZ, 0.6, dt);

    uniforms.snowTime.value += dt;
    const { value: travelled } = uniforms.travelled;
    const { value: box } = uniforms.box;
    // Kept within one box, or the numbers would lose precision over time
    travelled.x = (travelled.x + wind.x * WIND_STRENGTH * dt) % box.x;
    travelled.y = (travelled.y - FALL_SPEED * dt) % box.y;
    travelled.z = (travelled.z + wind.z * WIND_STRENGTH * dt) % box.z;
  }
}
