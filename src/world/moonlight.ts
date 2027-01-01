import { Color, Vector3, type MeshStandardMaterial } from "three";

// The moon is part of the maze's materials instead of being a light. A real one
// would shine through the hotel's roof, cost time on every pixel in the hotel,
// and need its own version of every shader. The same goes for real fog.

export const moon = {
  /** Towards the moon: low over the hedges, from the side. */
  moonDirection: { value: new Vector3(-0.45, 0.6, 0.66).normalize() },
  moonColor: { value: new Color(0x9db8e8).multiplyScalar(0.3) },
};

const uniforms = {
  ...moon,
  /** Like the sky just above the hedges. */
  mistColor: { value: new Color(0x141d2e) },
};

interface MoonlightOptions {
  /** Share of the material's own glow that stays, as light from the sky. */
  glow: number;
  /** How much the moon adds. 0 leaves only the mist. */
  moon: number;
  /** Share of the mist, which gets thicker with distance. */
  mist: number;
}

/** Light a material by the moon, and let it fade into mist far away. */
export function addMoonlight(
  material: MeshStandardMaterial,
  { glow, moon, mist }: MoonlightOptions,
): void {
  const own = { glow: { value: glow }, moon: { value: moon }, mist: { value: mist } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, own);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 moonDirection;
        uniform vec3 moonColor;
        uniform vec3 mistColor;
        uniform float glow;
        uniform float moon;
        uniform float mist;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= glow;
        if (moon > 0.0) { // the flat hotel has no valid normals
          vec3 toMoon = normalize((viewMatrix * vec4(moonDirection, 0.0)).xyz);
          totalEmissiveRadiance +=
            diffuseColor.rgb * moonColor * moon * max(dot(normal, toMoon), 0.0);
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        `float mistDepth = length(vViewPosition) * 0.07 * mist;
        outgoingLight = mix(outgoingLight, mistColor, 1.0 - exp(-mistDepth * mistDepth));
        #include <opaque_fragment>`,
      );
  };
}
