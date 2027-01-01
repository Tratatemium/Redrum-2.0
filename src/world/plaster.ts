import {
  MirroredRepeatWrapping,
  NoColorSpace,
  RepeatWrapping,
  ShaderChunk,
  Vector3,
  type Mesh,
  type MeshStandardMaterial,
  type Texture,
} from "three";

/** Metres of wall or ceiling in one picture. */
const PICTURE_SIZE = 3;
const HEIGHT = 3;
const WIDTH = 3;

export interface PlasterLook {
  /** Brightness of the ceiling. */
  ceiling: number;
  /** How strongly the pattern shows, where 1 is as in the picture. */
  contrast: number;
  /** Stains that run across the joins. */
  stains: number;
  /** Dirt in the corners, along the ceiling and the floor. */
  grime: number;
  /** Cover one side of each mirrored join with a calm part of the picture, 0 or 1. */
  patches: number;
  /** How glossy the pale parts are. Above 0, ice crystals also catch the light. */
  ice: number;
}

export type PlasterSurface = "Wall" | "Ceiling";

/** Keeps the walls as bright as they were as metal. The ceiling was too dark. */
const BRIGHTNESS: Record<PlasterSurface, number> = { Wall: 0.33, Ceiling: 1.6 };

/**
 * Lay the picture along the whole corridor instead of once per section. It is
 * mirrored at every join, so that its edges meet. Opposite walls are shifted, to
 * show different damage.
 */
export function layPicture(mesh: Mesh, surface: PlasterSurface): void {
  const geometry = (mesh.geometry = mesh.geometry.clone()); // sections share it
  const { position, uv } = geometry.attributes;
  const point = new Vector3();
  mesh.updateWorldMatrix(true, false);
  const middle = new Vector3();
  geometry.computeBoundingBox();
  geometry.boundingBox!.getCenter(middle).applyMatrix4(mesh.matrixWorld);
  const shift = surface === "Wall" && middle.z > WIDTH / 2 ? 1.37 : 0;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    if (surface === "Ceiling") {
      uv.setXY(i, 1 - point.z / PICTURE_SIZE, -point.x / PICTURE_SIZE);
    } else {
      // Adding z makes it turn the corner, also into the doorways
      uv.setXY(i, point.y / PICTURE_SIZE, (point.x + point.z) / PICTURE_SIZE + shift);
    }
  }
  uv.needsUpdate = true;
}

/** Prepare a picture, or the relief that belongs to it, for layPicture(). */
export function makeEndless(texture: Texture, isRelief: boolean): void {
  texture.wrapS = texture.wrapT = MirroredRepeatWrapping;
  if (isRelief) texture.colorSpace = NoColorSpace;
}

/**
 * What covers one side of a join, in parts of a picture. Both pictures of a wall
 * have a torn patch on either side of a calm middle. At an even join the lower one
 * meets its mirror image, at an odd join the upper one. `middle` is the place
 * in the picture that the join itself would show, chosen so that the stripes of the
 * paper, or the frames of the ceiling, go on.
 */
const COVERS: Record<PlasterSurface, Record<"even" | "odd", string>> = {
  // vec3(middle, from, to)
  Wall: { even: "vec3(0.678, -0.06, 0.30)", odd: "vec3(0.678, -0.04, 0.30)" },
  Ceiling: { even: "vec3(0.515, 0.0, 0.32)", odd: "vec3(0.515, 0.0, 0.32)" },
};

/** The relief, blended like the picture, and turned over where it is mirrored. */
const RELIEF = ShaderChunk.normal_fragment_maps.replace(
  "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
  `vec3 mapN = mirroredRelief(normalMap, vNormalMapUv);
  if (patches > 0.0) {
    mapN = mix(mapN, mirroredRelief(normalMap, coverPlace) * vec3(1.0, coverTurn, 1.0), patched);
  }`,
);

/** Turns printed metal into paper and plaster. */
export class Plaster {
  private readonly ceiling = { value: 1 };
  private readonly contrast = { value: 1 };
  private readonly stains = { value: 0 };
  private readonly grime = { value: 0 };
  private readonly patches = { value: 0 };
  private readonly ice = { value: 0 };
  private readonly blotches: Texture;

  /** `blotches` is any noise that repeats, in its red channel. */
  constructor(blotches: Texture) {
    // Before anything is drawn, or the picture would stay without repeats
    blotches.colorSpace = NoColorSpace;
    blotches.wrapS = blotches.wrapT = RepeatWrapping;
    this.blotches = blotches;
  }

  setLook({ ceiling, contrast, stains, grime, patches, ice }: PlasterLook): void {
    this.ceiling.value = ceiling;
    this.contrast.value = contrast;
    this.stains.value = stains;
    this.grime.value = grime;
    this.patches.value = patches;
    this.ice.value = ice;
  }

  treat(material: MeshStandardMaterial, surface: PlasterSurface): void {
    material.metalness = 0;
    material.roughness = 0.95;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        blotches: { value: this.blotches },
        ceilingBrightness: this.ceiling,
        contrast: this.contrast,
        stains: this.stains,
        grimeAmount: this.grime,
        patches: this.patches,
        iceGloss: this.ice,
      });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vPlace = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vPlace;
          uniform sampler2D blotches;
          uniform float ceilingBrightness;
          uniform float contrast;
          uniform float stains;
          uniform float grimeAmount;
          uniform float patches;
          uniform float iceGloss;
          vec3 mirroredRelief(sampler2D relief, vec2 place) {
            vec3 n = texture2D(relief, place).xyz * 2.0 - 1.0;
            if (mod(floor(place.y), 2.0) > 0.5) n.y = -n.y;
            return n;
          }`,
        )
        .replace(
          "#include <map_fragment>",
          `vec2 spot = ${surface === "Wall" ? "vec2(vPlace.x + vPlace.z * 1.7, vPlace.y * 0.6)" : "vPlace.xz"};
          #include <map_fragment>
          float patched = 0.0;
          vec2 coverPlace = vec2(0.0);
          float coverTurn = 1.0;
          float crystals = 0.0;
          #ifdef USE_MAP // there is none until the first look is set
          if (patches > 0.0) {
            float join = floor(vMapUv.y + 0.5);
            vec3 cover = mod(join, 2.0) < 0.5 ? ${COVERS[surface].even} : ${COVERS[surface].odd};
            // Either side, without a pattern
            coverTurn = fract(sin(join * 12.9898) * 43758.5453) > 0.5 ? 1.0 : -1.0;
            float fromJoin = (join - vMapUv.y) * coverTurn;
            coverPlace = vec2(vMapUv.x, cover.x - fromJoin);
            float ragged = 0.08 * (texture2D(blotches, spot * 0.27).r - 0.5);
            patched = patches * smoothstep(cover.y - 0.02, cover.y + 0.02, fromJoin + ragged)
              * (1.0 - smoothstep(cover.z - 0.02, cover.z + 0.02, fromJoin + ragged));
            diffuseColor.rgb = mix(diffuseColor.rgb,
              diffuse * texture2D(map, coverPlace).rgb, patched);
          }
          if (iceGloss > 0.0) {
            // Crystals are paler than what is around them
            float around = texture2D(map, vMapUv, 4.0).g;
            crystals = smoothstep(0.02, 0.22, sampledDiffuseColor.g - around) * (1.0 - patched);
            float film = smoothstep(0.03, 0.2, diffuseColor.b - diffuseColor.r);
            diffuseColor.rgb *= 1.0 + 0.7 * film;
            diffuseColor.rgb += vec3(1.1, 1.3, 1.5) * crystals;
          }
          #endif
          // The average colour of the normal look, which is the only one to change
          const vec3 PAPER = vec3(0.65, 0.61, 0.51);
          diffuseColor.rgb = max(vec3(0.0), PAPER + (diffuseColor.rgb - PAPER) * contrast);
          float pale = smoothstep(0.35, 0.7, diffuseColor.b);
          float stain = texture2D(blotches, spot * 0.113).r
            + texture2D(blotches, spot.yx * 0.047 + 0.37).r;
          ${
            surface === "Wall"
              ? `float corner = min(vPlace.y - 0.1, ${HEIGHT.toFixed(1)} - vPlace.y);`
              : `float corner = min(vPlace.z, ${WIDTH.toFixed(1)} - vPlace.z);`
          }
          float grime = 1.0 - smoothstep(0.0, 0.25 + 0.35 * stain, corner);
          diffuseColor.rgb *= 1.0 - stains * 0.45 * (smoothstep(0.55, 1.5, stain) - 0.45)
            - grimeAmount * 0.4 * grime;
          ${
            surface === "Ceiling"
              ? "diffuseColor.rgb *= 0.9 + 0.2 * texture2D(blotches, spot * 2.3).r; // dry grain"
              : ""
          }
          diffuseColor.rgb *= ${BRIGHTNESS[surface].toFixed(2)}${surface === "Ceiling" ? " * ceilingBrightness" : ""};`,
        )
        .replace("#include <normal_fragment_maps>", RELIEF)
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor = roughness - iceGloss * pale;",
        )
        // Metal didn't catch the light that is everywhere, which kept corners dark
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse = vec3(0.0);
          ${
            // Dry plaster doesn't shine, only the ice on it
            surface === "Ceiling"
              ? "reflectedLight.directSpecular *= 2.0 * iceGloss * pale;"
              : ""
          }`,
        );
    };
    material.customProgramCacheKey = () => `plaster ${surface}`;
  }
}
