import {
  NoColorSpace,
  RepeatWrapping,
  type MeshStandardMaterial,
  type Texture,
} from "three";

/** Metres of carpet in the picture of the pile, from tools/carpet-pile.mjs. */
const PILE_SIZE = 0.7;
/** The average height in that picture. */
const AVERAGE = 0.613;
/** Keeps the floor as dark as it was before it was carpet. */
const BRIGHTNESS = 0.31;

/**
 * Turn a printed floor into carpet. Tufts catch the light and shade each other,
 * and each has one colour, which makes the edges of the pattern slightly ragged.
 * Ice and bare floor in the pattern have little colour, and stay smooth.
 */
export function addPile(material: MeshStandardMaterial, pile: Texture): void {
  if (!pile.image) return; // it failed to load, so the floor stays a flat print
  pile.colorSpace = NoColorSpace;
  pile.wrapS = pile.wrapT = RepeatWrapping;
  material.metalness = 0; // wool, so light spreads instead of being reflected
  material.roughness = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pileMap = { value: pile };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFloor;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vFloor = (modelMatrix * vec4(transformed, 1.0)).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec2 vFloor;
        uniform sampler2D pileMap;`,
      )
      .replace(
        "#include <map_fragment>",
        `vec3 tuft = texture2D(pileMap, vFloor / ${PILE_SIZE.toFixed(2)}).xyz;
        vec2 slope = tuft.xy - 0.5;
        vec3 dye = vec3(1.0);
        #ifdef USE_MAP // not yet while the first look is loading
        dye = texture2D(map, vMapUv + slope * 0.008).rgb;
        #endif
        float most = max(dye.r, max(dye.g, dye.b));
        float least = min(dye.r, min(dye.g, dye.b));
        float wool = smoothstep(0.15, 0.5, (most - least) / max(most, 0.001));
        // Trodden and brushed patches, much larger than the tufts
        float trodden = texture2D(pileMap, vFloor * 0.037, 5.0).z
          + texture2D(pileMap, vFloor.yx * 0.013 + 0.3, 5.0).z;
        float shade = 1.0 + (tuft.z - ${AVERAGE.toFixed(3)}) * 2.6
          + (trodden - ${(AVERAGE * 2).toFixed(3)}) * 2.0;
        diffuseColor.rgb *= dye * mix(1.0, max(shade, 0.12), wool) * ${BRIGHTNESS.toFixed(2)};`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(normal
          + (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xyz * 2.2 * wool);`,
      );
  };
}
