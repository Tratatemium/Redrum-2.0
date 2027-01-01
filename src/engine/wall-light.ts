import { ShaderChunk } from "three";

// Lamps without shadows shine straight through walls. Real shadows would mean
// drawing the surroundings of every lamp in six directions. Instead, the shader
// checks whether the line from a lamp to a point crosses one of a few known
// walls, and if so, whether it does so inside the doorway.

export interface Doorway {
  /** Which way the wall faces, and where it is along that axis. */
  axis: "x" | "z";
  wall: number;
  /** Where the opening is along the wall, and how high it is. */
  from: number;
  to: number;
  height: number;
}

/**
 * Let light through these walls only at their doorways. The walls have no end.
 * Call this before anything is drawn. Doors themselves are ignored, because the
 * lights behind a closed door are off.
 */
export function blockLightAtWalls(doorways: readonly Doorway[]): void {
  const float = (value: number) => value.toFixed(4);
  const checks = doorways.map(({ axis, wall, from, to, height }) => {
    const along = axis === "x" ? "z" : "x";
    return `
      before = point.${axis} - ${float(wall)};
      after = lamp.${axis} - ${float(wall)};
      if (before * after < 0.0) {
        vec3 hit = mix(point, lamp, before / (before - after));
        float blur = 0.02 + 0.12 * distance(hit, point); // softer further away
        float side = ${float((to - from) / 2)} - abs(hit.${along} - ${float((from + to) / 2)});
        light *= smoothstep(-blur, blur, side)
          * smoothstep(-blur, blur, ${float(height)} - hit.y);
      }`;
  });
  ShaderChunk.lights_pars_begin += `
    vec3 viewToWorld(vec3 position) {
      return (position - viewMatrix[3].xyz) * mat3(viewMatrix);
    }
    float lightThroughWalls(vec3 point, vec3 lamp) {
      float light = 1.0;
      float before;
      float after;
      ${checks.join("")}
      return light;
    }
  `;
  insertAfter(
    "vec3 geometryPosition = - vViewPosition;",
    "vec3 worldPoint = viewToWorld(geometryPosition);",
  );
  for (const type of ["Point", "Spot"]) {
    const light = `${type.toLowerCase()}Light`;
    insertAfter(
      `get${type}LightInfo( ${light}, geometryPosition, directLight );`,
      `if (directLight.visible) {
        float through = lightThroughWalls(worldPoint, viewToWorld(${light}.position));
        directLight.color *= through;
        directLight.visible = through > 0.0;
      }`,
    );
  }
  // Leave out lamps that don't reach a point, which makes up for the checks
  ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replaceAll(
    "RE_Direct( directLight,",
    "if (directLight.visible) RE_Direct( directLight,",
  );
}

function insertAfter(code: string, addition: string): void {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(code)) {
    console.warn("wall-light: three.js has changed, light will shine through walls");
    return;
  }
  ShaderChunk.lights_fragment_begin = chunk.replace(code, `${code}\n${addition}`);
}
