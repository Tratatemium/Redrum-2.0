import { ShaderChunk } from "three";

// Newer versions of three.js make metals brighter in two ways. It is more
// realistic, but the corridor's materials are fully metallic and its lamps were
// tuned without it: with it, the hotel is about twice as bright and loses its
// dark corners. So take both out again. To adopt the new lighting instead,
// delete this file and lower the lamps in world/lamp.ts.

type Chunk = "lights_fragment_begin" | "lights_physical_pars_fragment";

function remove(chunk: Chunk, code: string, replacement: string): void {
  if (!ShaderChunk[chunk].includes(code)) {
    console.warn(
      `lighting-model: ${chunk} has changed, check the corridor's brightness`,
    );
    return;
  }
  ShaderChunk[chunk] = ShaderChunk[chunk].replace(code, replacement);
}

// Extra light bouncing around inside rough metal
remove(
  "lights_physical_pars_fragment",
  "specularBRDF * material.multiScatteringCompensation",
  "specularBRDF",
);
// Reflections of ambient light
remove(
  "lights_fragment_begin",
  "vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );",
  "vec3 radiance = vec3( 0.0 );",
);
