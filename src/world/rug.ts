import {
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  RepeatWrapping,
  type Texture,
} from "three";

/** Metres that the whole picture covers. The rug fills only part of it. */
const PICTURE_SIZE = 2.56;
/** Where the rug's edges are in its picture, from 0 to 1. */
const EDGES = { left: 0.209, right: 0.768, top: 0.017, bottom: 0.976 };
/** Room around the rug for its shadow. */
const MARGIN = 0.016;
const THICKNESS = 0.012;
/** Metres of knots in the picture of the pile. The corridor's tufts are larger. */
const PILE_SIZE = 0.3;
/** The average height in that picture, as in carpet.ts. */
const AVERAGE = 0.613;
const BRIGHTNESS = 1;

/**
 * An old knotted rug that lies on the floor: thick, a little wavy, and made of wool.
 * The top of its picture points towards -z.
 */
export function createRug(
  picture: Texture,
  folds: Texture | null,
  pile: Texture,
): Mesh {
  const rug = new Mesh(createShape(), createWool(picture, folds, pile));
  rug.name = "rug";
  rug.receiveShadow = true;
  return rug;
}

function createShape(): PlaneGeometry {
  const { left, right, top, bottom } = EDGES;
  const geometry = new PlaneGeometry(1, 1, 64, 110);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = MathUtils.lerp(left - MARGIN, right + MARGIN, position.getX(i) + 0.5);
    const v = MathUtils.lerp(top - MARGIN, bottom + MARGIN, 0.5 - position.getY(i));
    const inside =
      Math.min(u - left, right - u, v - top, bottom - v) * PICTURE_SIZE + 0.005;
    const [x, z] = [(u - 0.5) * PICTURE_SIZE, (v - 0.5) * PICTURE_SIZE];
    // It never lies quite flat, and feet have pushed up a soft fold
    const waves = 1 + Math.sin(x * 5.1 + z * 2.3) * Math.sin(z * 3.7 - x * 1.9 + 1);
    const fold = Math.exp(-(((z + 0.62 + 0.16 * x) / 0.07) ** 2));
    const height =
      THICKNESS + 0.002 * waves + 0.011 * fold * (0.6 + 0.4 * Math.sin(x * 4));
    position.setXYZ(i, x, 0.003 + height * MathUtils.smoothstep(inside, 0, 0.035), z);
    uv.setXY(i, u, v);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Each knot has one colour, catches the light and shades its neighbours. The pile
 * leans towards one end, so the rug is paler when seen from there.
 */
function createWool(
  picture: Texture,
  folds: Texture | null,
  pile: Texture,
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: "rug",
    map: picture,
    normalMap: folds,
    roughness: 1,
    metalness: 0,
    transparent: true, // for the fringe and the shadow
  });
  material.normalScale.set(1, -1); // because the picture isn't flipped
  if (!pile.image) return material; // it failed to load
  pile.colorSpace = NoColorSpace;
  pile.wrapS = pile.wrapT = RepeatWrapping;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pileMap = { value: pile };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vAcross;\nvarying vec3 vAlong;",
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vAcross = (modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
        vAlong = (modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vAcross;
        varying vec3 vAlong;
        uniform sampler2D pileMap;`,
      )
      .replace(
        "#include <map_fragment>",
        `vec2 spot = vMapUv * ${PICTURE_SIZE.toFixed(2)};
        vec3 knot = texture2D(pileMap, spot / ${PILE_SIZE.toFixed(2)}).xyz;
        vec2 slope = knot.xy - 0.5;
        vec4 dye = texture2D(map, vMapUv + slope * 0.0025);
        // Trodden patches, where the pile is thin, flat and dusty
        float trodden = smoothstep(-0.03, 0.09, ${(AVERAGE * 2).toFixed(3)}
          - texture2D(pileMap, spot * 0.11, 4.0).z
          - texture2D(pileMap, spot.yx * 0.043 + 0.3, 4.0).z);
        float deep = 1.0 - 0.55 * trodden;
        float lean = dot(normalize(vViewPosition), normalize(vAlong));
        float shade = (1.0 + (knot.z - ${AVERAGE.toFixed(3)}) * 2.2 * deep) * (1.0 + 0.22 * lean);
        vec3 wool = mix(dye.rgb, vec3(dot(dye.rgb, vec3(0.3, 0.5, 0.2))) * vec3(1.15, 1.0, 0.82) + 0.012,
          0.12 + 0.2 * trodden);
        diffuseColor.rgb = wool * max(shade, 0.12) * ${BRIGHTNESS.toFixed(2)};
        // Around the rug, its soft shadow on the floor
        float shadow = 0.75 * texture2D(map, vMapUv, 4.0).a;
        diffuseColor.rgb *= dye.a;
        diffuseColor.a = max(dye.a, shadow);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(normal
          + (normalize(vAcross) * slope.x + normalize(vAlong) * slope.y) * 1.6 * deep);`,
      );
  };
  return material;
}
