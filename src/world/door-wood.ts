import { Vector2, type Mesh, type MeshStandardMaterial, type Texture } from "three";
import { BUMP } from "../engine/bump";

export interface DoorWoodLook {
  /** From 0, as in the picture, to 1. */
  rot: number;
  /** How much ice has grown on it, from 0 to 1. */
  frost: number;
}

/**
 * The wood of the corridor's doors and their frames. Gives it grain and uneven
 * polish, and lets it rot, when the varnish turns dull and peels off and damp creeps up
 * from the floor, or freeze. Their metal stays as it is.
 */
export class DoorWood {
  private readonly rot = { value: 0 };
  private readonly frost = { value: 0 };
  private readonly wood: Texture;
  private readonly blotches: Texture;
  private count = 0;

  /**
   * `wood` is from tools/woodwork.mjs. `blotches` is noise, large in its red and
   * fine in its blue channel.
   */
  constructor(wood: Texture, blotches: Texture) {
    this.wood = wood;
    this.blotches = blotches;
  }

  setLook({ rot, frost }: DoorWoodLook): void {
    this.rot.value = rot;
    this.frost.value = frost;
  }

  /**
   * `floor` is the height of the floor, measured in the mesh. The grain is upright,
   * but lies flat above `lintel`.
   */
  treat(mesh: Mesh, floor: number, lintel = 100): void {
    const material = mesh.material as MeshStandardMaterial;
    // No two doors are worn in the same places
    const shift = new Vector2(0.37, 0.61).multiplyScalar(++this.count);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        rot: this.rot,
        frost: this.frost,
        doorWood: { value: this.wood },
        doorBlotches: { value: this.blotches },
        doorShift: { value: shift },
        doorFloor: { value: floor },
        doorLintel: { value: lintel },
      });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vDoorPoint;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvDoorPoint = position;",
        );
      shader.fragmentShader = shader.fragmentShader
        // After the chunk that declares what this needs
        .replace("void main() {", `${UNIFORMS}\n${BUMP}\nvoid main() {`)
        .replace("#include <color_fragment>", `#include <color_fragment>\n${ROT}`)
        .replace(
          "#include <metalnessmap_fragment>",
          `#include <metalnessmap_fragment>\n${FINISH}`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>\n${DEPTH}`,
        );
    };
    // The function above is the same text for each of these
    material.customProgramCacheKey = () => "door wood";
  }
}

const UNIFORMS = `
  varying vec3 vDoorPoint;
  uniform float rot;
  uniform float frost;
  uniform sampler2D doorWood;
  uniform sampler2D doorBlotches;
  uniform vec2 doorShift;
  uniform float doorFloor;
  uniform float doorLintel;`;

const ROT = `
  vec2 spot = vec2(vDoorPoint.x + vDoorPoint.z, vDoorPoint.y);
  vec2 along = (vDoorPoint.y > doorLintel ? spot : spot.yx) / vec2(3.0, 0.17) + doorShift;
  vec3 grain = texture2D(doorWood, along).rgb;
  float large = texture2D(doorBlotches, spot * vec2(0.45, 0.22) + doorShift).r;
  float middle = texture2D(doorBlotches, spot * vec2(1.1, 0.55) + doorShift).r;
  vec3 fine = texture2D(doorBlotches, spot * vec2(2.9, 1.6) + doorShift.yx).rgb;
  float small = fine.r;
  float height = vDoorPoint.y - doorFloor;
  float damp = 1.0 - smoothstep(0.1, 1.0, height + 0.9 * (large - 0.5));
  // Small patches, and more near the floor
  float loose = 0.45 * middle + 0.3 * small + 0.2 * grain.g + 0.16 * (grain.b - 0.5)
    + 0.08 * damp;
  float peeled = 0.0;
  if (rot > 0.0) {
    // Wood is orange in the picture, metal is grey
    float most = max(diffuseColor.r, 0.001);
    float isWood = rot * smoothstep(0.3, 0.6, (most - diffuseColor.b) / most);
    peeled = isWood * smoothstep(0.68, 0.74, loose);

    // All of it stays reddish: the lamps are green here, and grey wood would be too
    vec3 rotten = mix(diffuseColor.rgb,
      dot(diffuseColor.rgb, vec3(0.4, 0.5, 0.1)) * vec3(1.4, 0.9, 0.55), 0.35);
    // The varnish curls up where it ends, and is a little paler there
    rotten *= 1.0 + 0.12 * smoothstep(0.63, 0.68, loose);
    rotten = mix(rotten, vec3(0.075, 0.04, 0.021) * (0.4 + 1.1 * grain.r), peeled * 0.7);
    rotten *= 1.0 - 0.6 * damp * (0.6 + 0.4 * small);
    rotten *= 0.75 + 0.5 * small;
    diffuseColor.rgb = mix(diffuseColor.rgb, rotten, isWood);
  }`;

const FINISH = `
  float isTimber = 1.0 - smoothstep(0.2, 0.6, metalnessFactor);
  // Polish is left in some places and gone in others, and never stays in the pores
  float polish = smoothstep(0.35, 0.7, 0.6 * large + 0.4 * middle) * (1.0 - rot);
  roughnessFactor += isTimber * (0.16 - 0.26 * polish + 0.25 * (0.5 - grain.r)
    + 0.2 * rot + 0.3 * peeled);
  // Ice grows from the edges that the picture shows pale, and from the floor and the top
  float ice = 0.0;
  if (frost > 0.0) {
    float pale = smoothstep(0.1, 0.3, diffuseColor.b);
    float cover = smoothstep(0.38, 0.72, 0.4 * middle + 0.3 * small + 0.16 * pale
      + 0.24 * damp + 0.14 * smoothstep(1.4, 2.0, height));
    // Needles in all directions, and grains between them
    vec3 one = texture2D(doorBlotches, mat2(0.8, 0.6, -0.6, 0.8) * spot * 3.1).rgb;
    vec3 two = texture2D(doorBlotches, mat2(0.5, -0.87, 0.87, 0.5) * spot * 4.7).rgb;
    float crystals = 0.9 * max(one.g, two.g) + 0.55 * one.b + 0.45 * two.b;
    ice = frost * cover * (0.12 + 0.88 * smoothstep(0.85 - 0.35 * cover, 1.25 - 0.35 * cover, crystals));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.58, 0.68), 0.8 * ice);
    roughnessFactor = mix(roughnessFactor, 0.6, ice);
  }
  roughnessFactor = clamp(roughnessFactor, 0.25, 1.0);`;

const DEPTH = `
  // Bare wood shows its grain the most, varnish and ice fill it
  float layers = 0.0005 * smoothstep(0.61, 0.68, loose) * rot * isTimber
    - 0.001 * peeled + 0.001 * ice;
  float deep = (0.0003 + 0.0006 * peeled) * (1.0 - 0.7 * ice) * isTimber;
  normal = bumped(normal, deep * slope(doorWood, along, grain.r)
    + vec2(dFdx(layers), dFdy(layers)), faceDirection);`;
