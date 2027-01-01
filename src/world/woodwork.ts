import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  Vector3,
  type ColorRepresentation,
  type Texture,
} from "three";
import { BUMP } from "../engine/bump";

/**
 * The moulding from the wall up to the ceiling: metres into the room, metres down,
 * and its shape there. Edges (1) get worn, creases (-1) collect dirt.
 */
const PROFILE = [
  [0, 0.09, -1],
  [0.014, 0.09, 1],
  [0.014, 0.076, -1],
  [0.02, 0.07, 0.6],
  [0.024, 0.052, 0],
  [0.033, 0.036, 0],
  [0.046, 0.025, -0.3],
  [0.058, 0.021, 1],
  [0.058, 0, -1],
];
/** Metres of wood in the picture from tools/woodwork.mjs. */
const WOOD_LENGTH = 3;
const WOOD_WIDTH = 0.17;

export interface WoodLook {
  /** The varnished wood, and the bare wood where it has worn off. */
  varnish: ColorRepresentation;
  bare: ColorRepresentation;
  /** How much varnish is gone, from 0 to 1. */
  wear: number;
  /** Dirt, in the creases and in blotches. */
  dirt: number;
  /** Ice, on the edges first. */
  frost: number;
}

/** The height of the baseboard in the corridor's model. */
const BASEBOARD_HEIGHT = 0.12;

/** The corridor's cornice, baseboard and furniture, which are the same wood. */
export class Woodwork {
  private readonly material: MeshStandardMaterial;
  private readonly uniforms = {
    varnish: { value: new Color() },
    bare: { value: new Color() },
    wear: { value: 0 },
    dirt: { value: 0 },
    frost: { value: 0 },
  };

  constructor(wood: Texture) {
    wood.colorSpace = NoColorSpace;
    wood.wrapS = wood.wrapT = RepeatWrapping;
    this.material = this.createMaterial(wood);
  }

  /** A cornice around a room that starts at the origin. */
  createCornice(size: [width: number, height: number, depth: number]): Mesh {
    return new Mesh(createCorniceGeometry(size), this.material);
  }

  /** Give a baseboard from the model this wood. */
  treatBaseboard(mesh: Mesh): void {
    const geometry = (mesh.geometry = mesh.geometry.clone()); // sections share it
    const { position } = geometry.attributes;
    const point = new Vector3();
    const places: number[] = [];
    mesh.updateWorldMatrix(true, false);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      // Dirt at the floor, wear along the top
      const up = Math.min(Math.max(point.y / BASEBOARD_HEIGHT, 0), 1);
      const shape = up > 0.85 ? (up - 0.85) / 0.15 : Math.min(up / 0.25 - 1, 0);
      places.push((point.x + point.z) / WOOD_LENGTH, point.y / WOOD_WIDTH, shape);
    }
    geometry.setAttribute("place", new Float32BufferAttribute(places, 3));
    mesh.material = this.material;
  }

  /**
   * Give furniture this wood. Its model says where each point is in the wood, and has
   * the shape there as a colour, from 0 for creases to 1 for edges.
   */
  treatFurniture(mesh: Mesh): void {
    const { uv, color } = mesh.geometry.attributes;
    const places: number[] = [];
    for (let i = 0; i < uv.count; i++) {
      places.push(uv.getX(i), uv.getY(i), color.getX(i) * 2 - 1);
    }
    mesh.geometry.setAttribute("place", new Float32BufferAttribute(places, 3));
    mesh.material = this.material;
  }

  setLook({ varnish, bare, wear, dirt, frost }: WoodLook): void {
    this.uniforms.varnish.value.set(varnish);
    this.uniforms.bare.value.set(bare);
    this.uniforms.wear.value = wear;
    this.uniforms.dirt.value = dirt;
    this.uniforms.frost.value = frost;
  }

  private createMaterial(wood: Texture): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ roughness: 0.5 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, { wood: { value: wood } });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          attribute vec3 place;
          varying vec3 vPlace;`,
        )
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = place;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vPlace;
          uniform sampler2D wood;
          uniform vec3 varnish;
          uniform vec3 bare;
          uniform float wear;
          uniform float dirt;
          uniform float frost;`,
        )
        // After the chunk that declares what this needs
        .replace("void main() {", `${BUMP}\nvoid main() {`)
        .replace(
          "#include <map_fragment>",
          `vec3 grain = texture2D(wood, vPlace.xy).rgb;
          // The large blotches, from elsewhere, so that they repeat less often
          float blotch = mix(grain.g, texture2D(wood, vPlace.xy * vec2(0.37, 1.0)).g, 0.5);
          float edge = max(vPlace.z, 0.0);
          float crease = max(-vPlace.z, 0.0);

          float worn = smoothstep(1.0 - wear, 1.25 - wear,
            edge * 0.55 + blotch * 0.55 + (grain.b - 0.5) * 0.5);
          diffuseColor.rgb = mix(varnish, bare, worn) * (0.15 + 1.75 * grain.r);
          diffuseColor.rgb *= 1.0 - dirt * clamp(0.75 * crease * crease
            + 1.6 * (blotch - 0.5), 0.0, 0.85);
          float ice = frost * smoothstep(0.46, 0.72,
            edge * 0.35 + crease * 0.15 + blotch * 0.6 + grain.b * 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.83, 1.0), 0.85 * ice);
          diffuseColor.rgb *= 0.33; // as dark as the walls`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `// Varnish is left in some places and dull in others
          float roughnessFactor = roughness + 0.25 * (1.0 - grain.r) + 0.3 * worn
            + 0.25 * dirt * blotch - 0.35 * smoothstep(0.45, 0.65, 1.0 - blotch) * (1.0 - worn);
          roughnessFactor = clamp(mix(roughnessFactor, 0.6, ice), 0.25, 1.0);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `// Bare wood shows its grain the most, varnish and ice fill it
          float layers = 0.0012 * ice - 0.0005 * worn;
          float deep = (0.0003 + 0.0006 * worn) * (1.0 - 0.7 * ice);
          normal = bumped(normal, deep * slope(wood, vPlace.xy, grain.r)
            + vec2(dFdx(layers), dFdy(layers)), faceDirection);`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse = vec3(0.0); // as on the walls
          // Seen along the wall, the polish would shine far into the dark
          reflectedLight.directSpecular *=
            0.35 * smoothstep(0.3, 0.7, dot(normal, normalize(vViewPosition)));`,
        );
    };
    return material;
  }
}

function createCorniceGeometry([width, height, depth]: [
  number,
  number,
  number,
]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const places: number[] = []; // along and across the wood, and edge or crease

  const across = [0];
  for (let i = 1; i < PROFILE.length; i++) {
    const [[x0, y0], [x1, y1]] = [PROFILE[i - 1], PROFILE[i]];
    across.push(across[i - 1] + Math.hypot(x1 - x0, y1 - y0) / WOOD_WIDTH);
  }

  // Each side starts where the one before it ends. They overlap in the corners,
  // which looks the same as a mitred joint.
  const corners = [
    new Vector3(0, height, 0),
    new Vector3(0, height, depth),
    new Vector3(width, height, depth),
    new Vector3(width, height, 0),
  ];
  corners.forEach((corner, side) => {
    const along = corners[(side + 1) % corners.length].clone().sub(corner);
    const length = along.length();
    along.normalize();
    const inward = new Vector3(along.z, 0, -along.x);
    const vertex = (distance: number, i: number) => ({
      point: corner
        .clone()
        .addScaledVector(along, distance)
        .addScaledVector(inward, PROFILE[i][0])
        .add(new Vector3(0, -PROFILE[i][1], 0)),
      place: [distance / WOOD_LENGTH + side * 0.29, across[i], PROFILE[i][2]],
    });

    for (let i = 0; i + 1 < PROFILE.length; i++) {
      const [low, high] = [PROFILE[i], PROFILE[i + 1]];
      const [a, b] = [vertex(0, i), vertex(length, i)];
      const [c, d] = [vertex(length, i + 1), vertex(0, i + 1)];
      const normal = new Vector3()
        .addScaledVector(inward, low[1] - high[1])
        .add(new Vector3(0, low[0] - high[0], 0))
        .normalize();
      const facing = b.point.clone().sub(a.point).cross(d.point.clone().sub(a.point));
      const order = facing.dot(normal) > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
      for (const { point, place } of order) {
        positions.push(...point.toArray());
        normals.push(...normal.toArray());
        places.push(...place);
      }
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("place", new Float32BufferAttribute(places, 3));
  return geometry;
}
