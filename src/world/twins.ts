import {
  Color,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { place, type Vec3 } from "../engine/transform";
import { createHaloTexture } from "./lamp";
import { moon } from "./moonlight";

/** A faint cold light in front of them, which reaches nothing else. */
const LIGHT = new Color(0xb6c4c8).multiplyScalar(0.06);
/**
 * What the average colour of their skin becomes, and how much of it. Everything that
 * differs from the average stays different, or their faces would look like china.
 */
const SKIN = new Color().setRGB(0.753, 0.479, 0.309); // measured in the model
const PALE = new Color(0xc4bfb9);
const PALLOR = 0.7;
/** Share of that light on their dresses, which would look lit from inside. */
const ON_CLOTHES = 0.3;
/** What the colour of their lips becomes in the maze, and how much of it. */
const LIPS = new Color(0x6f6268);
const LIPS_PALLOR = 0.8;
/** How much more the moon lights them than the hedges. */
const MOON = 1.9;
/** Roughness of their hair and shoes, which are polished in the model. */
const DULL = 0.75;
/** The middle of each pair of shoes, on the floor. */
const FEET: Vec3[] = [
  [-0.05, 0.012, -0.19],
  [-0.05, 0.012, 0.19],
];
const SHADOW_SIZE = [0.85, 0.66] as const;

/**
 * Makes the twins look dead. Their lamp hangs almost above them, which would leave
 * their faces black, so they also get some light of their own.
 */
export class Twins {
  private readonly level = { value: 1 };
  /** From 0, in the hotel, to 1, under the moon. */
  private readonly outside = { value: 0 };

  constructor(model: Object3D) {
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.material.transparent = true; // prepared for the ending, where they fade in
      this.treat(node.material);
    });
    // The lamp casts no shadows, and without any they seem to float
    const shadow = new MeshBasicMaterial({
      color: 0x000000,
      alphaMap: createHaloTexture(),
      transparent: true,
      depthWrite: false,
    });
    for (const position of FEET) {
      const mesh = new Mesh(new PlaneGeometry(...SHADOW_SIZE), shadow);
      model.add(place(mesh, { position, rotation: [-90, 0, 0] }));
    }
  }

  /** Light them by the moon from now on, like the maze around them. */
  goOutside(): void {
    this.outside.value = 1;
  }

  /** How bright their lamp is, where 1 is normal. Their own light fails with it. */
  setLight(level: number): void {
    this.level.value = level;
  }

  private treat(material: MeshStandardMaterial): void {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vOnBody;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvOnBody = mat3(modelMatrix) * position;",
        );
      shader.uniforms.ownLight = { value: LIGHT };
      shader.uniforms.ownLevel = this.level;
      shader.uniforms.averageSkin = { value: SKIN };
      shader.uniforms.pale = { value: PALE };
      shader.uniforms.lips = { value: LIPS };
      shader.uniforms.outside = this.outside;
      Object.assign(shader.uniforms, moon);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 ownLight;
          uniform float ownLevel;
          uniform vec3 averageSkin;
          uniform vec3 pale;
          uniform vec3 lips;
          uniform float outside;
          uniform vec3 moonDirection;
          uniform vec3 moonColor;
          varying vec3 vOnBody;
          float bodyHash(vec3 p) {
            p = fract(p * 0.3183 + 0.1);
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }
          float bodyNoise(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec2 o = vec2(0.0, 1.0);
            return mix(
              mix(mix(bodyHash(i), bodyHash(i + o.yxx), f.x),
                  mix(bodyHash(i + o.xyx), bodyHash(i + o.yyx), f.x), f.y),
              mix(mix(bodyHash(i + o.xxy), bodyHash(i + o.yxy), f.x),
                  mix(bodyHash(i + o.xyy), bodyHash(i + o.yyy), f.x), f.y),
              f.z);
          }`,
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          // Skin, and the lace next to it, is warm. Hair is darker and lips are redder.
          vec3 own = diffuseColor.rgb;
          float warmth = (own.r - own.b) / max(own.r, 0.001);
          float redness = (own.r - own.g) / max(own.r, 0.001);
          float skin = smoothstep(0.3, 0.5, warmth) * smoothstep(0.03, 0.12, own.g)
            * (1.0 - smoothstep(0.6, 0.75, redness));
          float shade = dot(own, vec3(0.3, 0.5, 0.2)) / 0.5;
          vec3 uneven = pow(own / averageSkin, vec3(1.25));
          // Blotches, as the blood has left some places more than others
          float blotch = 0.65 * bodyNoise(vOnBody * 38.0) + 0.35 * bodyNoise(vOnBody * 130.0);
          uneven *= mix(vec3(1.06, 1.05, 1.02), vec3(0.84, 0.7, 0.72), smoothstep(0.35, 0.8, blotch));
          diffuseColor.rgb = mix(own, pale * uneven, skin * ${PALLOR});
          float lip = smoothstep(0.55, 0.7, redness) * smoothstep(0.05, 0.15, own.r);
          diffuseColor.rgb =
            mix(diffuseColor.rgb, lips * min(shade * 2.5, 1.0), lip * outside * ${LIPS_PALLOR});
          float dark = 1.0 - smoothstep(0.02, 0.06, max(own.r, max(own.g, own.b)));`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, max(roughnessFactor, ${DULL}), max(dark, skin));`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `#include <metalnessmap_fragment>
          metalnessFactor *= 1.0 - dark;`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          // From where the player comes from, a little above the floor
          vec3 toOwnLight = normalize((viewMatrix * vec4(-1.0, -0.15, 0.0, 0.0)).xyz);
          float facing = max(0.0, 0.25 + 0.75 * dot(normal, toOwnLight));
          // Light that goes through skin comes out redder, where it gets dark
          vec3 through = mix(vec3(1.3, 0.92, 0.85), vec3(1.0), smoothstep(0.2, 0.8, facing));
          reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(1.0), through, skin) * ownLight * ownLevel * facing
            * mix(${ON_CLOTHES}, 1.0, skin);
          vec3 toMoon = normalize((viewMatrix * vec4(moonDirection, 0.0)).xyz);
          reflectedLight.directSpecular *= 1.0 - 0.6 * max(dark, skin);
          reflectedLight.directDiffuse += diffuseColor.rgb * moonColor
            * (max(dot(normal, toMoon), 0.0) * outside * ${MOON.toFixed(1)});`,
        );
    };
  }
}
