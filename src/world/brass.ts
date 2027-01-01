import {
  Mesh,
  NoColorSpace,
  RepeatWrapping,
  Vector3,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from "three";

/** Metres of metal in the picture of the wear, from tools/brass-wear.mjs. */
const WEAR_SIZE = 0.15;

export interface BrassLook {
  /** 0 is polished, 1 is dark and green with age. */
  patina: number;
  /** How much of it is under ice. */
  frost: number;
}

/**
 * Makes the corridor's brass old: dark in the grooves, scratched, and with
 * uneven reflections. Everything it treats changes together.
 */
export class Brass {
  private readonly patina = { value: 0 };
  private readonly frost = { value: 0 };
  private readonly wear: Texture;
  private count = 0;

  constructor(wear: Texture) {
    wear.colorSpace = NoColorSpace;
    wear.wrapS = wear.wrapT = RepeatWrapping;
    this.wear = wear;
  }

  setLook({ patina, frost }: BrassLook): void {
    this.patina.value = patina;
    this.frost.value = frost;
  }

  /** Treat what is made of brass in here, and the paint on it. */
  age(object: Object3D): void {
    object.traverse((node) => {
      const mesh = node as Mesh<never, MeshStandardMaterial>;
      if (!mesh.isMesh) return;
      const { name } = mesh.material;
      if (name.endsWith("_brass")) this.treat(mesh, false);
      else if (name.startsWith("plate_")) this.treat(mesh, true);
    });
  }

  private treat(mesh: Mesh<never, MeshStandardMaterial>, isPaint: boolean): void {
    const original = mesh.material;
    const material = (mesh.material = original.clone());
    // Every object shows another part of the picture
    const shift = ++this.count * 0.0618;
    const offset = new Vector3(shift, shift * 1.7, shift * 2.3);
    const isLamp = material.name.startsWith("lamp_");
    material.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer); // such as the light of a lamp
      Object.assign(shader.uniforms, {
        wearMap: { value: this.wear },
        wearOffset: { value: offset },
        patina: this.patina,
        frost: this.frost,
      });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 wearOffset;
          varying vec3 vWearPoint;
          varying vec3 vWearSide;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vWearPoint = (position + wearOffset) / ${WEAR_SIZE.toFixed(3)};
          vWearSide = normal;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${UNIFORMS}`)
        .replace(
          "#include <color_fragment>",
          `${WEAR}\n${isPaint ? PAINT : METAL}\n${ICE}`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `float roughnessFactor = mix(roughness, 0.8, max(dull, ice));`,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `float metalnessFactor = metalness * (1.0 - max(dull, ice));`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>\n${isPaint ? "" : REFLECTION}`,
        );
    };
    // The function above is the same text for each of these
    material.customProgramCacheKey = () => `brass ${isPaint} ${isLamp}`;
  }
}

const UNIFORMS = `
  uniform sampler2D wearMap;
  uniform float patina;
  uniform float frost;
  varying vec3 vWearPoint;
  varying vec3 vWearSide;`;

/** Scratches, blotches and spots, seen from the side that a point faces. */
const WEAR = `
  vec3 side = pow(abs(vWearSide), vec3(4.0));
  side /= side.x + side.y + side.z;
  vec3 wear = texture2D(wearMap, vWearPoint.zy).grb * side.x
    + texture2D(wearMap, vWearPoint.xz).grb * side.y
    + texture2D(wearMap, vWearPoint.xy).grb * side.z;
  float groove = 0.0;
  #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    groove = 1.0 - vColor.r;
  #endif
  float scratch = wear.r;
  float dull = 0.0;`;

const METAL = `
  float tarnish = smoothstep(0.75 - 0.5 * patina, 1.25 - 0.5 * patina,
    wear.g + 0.9 * groove + 0.25 * (wear.b - 0.5));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.3, 0.24, 0.2), tarnish * 0.85);
  // Dirt settles in the grooves
  diffuseColor.rgb *= 1.0 - 0.6 * groove;
  float green = smoothstep(1.25, 1.55,
    0.75 * patina + 0.55 * wear.g + 0.35 * wear.b + 0.55 * groove);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.2, 0.15) * (0.6 + 0.8 * wear.b),
    green * 0.8);
  // Bare metal shows where it was scratched
  scratch *= 1.0 - 0.7 * green;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.36), scratch * 0.75);
  dull = max(green, 0.45 * tarnish) * (1.0 - scratch);`;

/** Paint wears off in spots and along scratches. */
const PAINT = `
  float chip = smoothstep(1.0, 1.12,
    0.5 * wear.b + 0.35 * wear.g + 0.55 * scratch + 0.42 * patina);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.135, 0.06), chip * 0.85);`;

const ICE = `
  float ice = frost * smoothstep(0.5, 1.15,
    0.55 * wear.g + 0.5 * wear.b + 0.45 * groove + 0.2 * vWearSide.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.5, 0.6) * (0.65 + 0.6 * wear.b),
    ice * 0.85);`;

/**
 * There is nothing around for metal to reflect, so make up a bright ceiling and
 * a dark floor. It only redistributes light that is there, so it goes out with
 * the lamps.
 */
const REFLECTION = `
  vec3 mirrored = reflect(-normalize(vViewPosition), normal);
  float up = (vec4(mirrored, 0.0) * viewMatrix).y;
  float mirror = smoothstep(-0.35, 0.45, up + 0.55 * (wear.g - 0.5) + 0.1 * (wear.b - 0.5));
  reflectedLight.directDiffuse *= mix(0.35 + 1.5 * mirror, 1.0, max(dull, ice));`;
