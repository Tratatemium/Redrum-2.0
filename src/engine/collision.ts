import { Box3, Vector2, Vector3, type Mesh, type Object3D } from "three";

// Everything is flat: the player is a circle seen from above, and obstacles are
// the outlines of the visible geometry. Nothing has to be drawn by hand, and a
// circle slides smoothly along walls and around corners.

/**
 * Only geometry between these heights blocks the player, so that they can step
 * over rugs and thresholds and walk under lamps and door frames.
 */
const MIN_HEIGHT = 0.3;
const MAX_HEIGHT = 1.75;
/** Meshes up to this size are treated as one solid block. */
const SOLID_SIZE = 2.6;
const CELL = 1;
const TOLERANCE = 1e-3;

/** A convex outline as x, z pairs. Two points make a thin wall. */
type Outline = Float64Array;

interface Shape {
  outline: Outline;
  collider: Collider;
}

export class Collider {
  enabled = true;
  readonly outlines: readonly Outline[];
  constructor(outlines: readonly Outline[]) {
    this.outlines = outlines;
  }
}

export interface OutlineOptions {
  /** Names of meshes to leave out. */
  except?: readonly string[];
  /**
   * "solid" fills each mesh in, which is right for furniture. "exact" follows
   * its triangles, which is right for walls and frames with openings. By
   * default, small meshes are solid and large ones exact.
   */
  detail?: "solid" | "exact";
  /** Ignore everything above this height, for openings the player ducks through. */
  maxHeight?: number;
}

export class CollisionWorld {
  private cells = new Map<string, Shape[]>();
  private readonly push = { x: 0, z: 0, depth: 0 };

  /** Make an object's current shape an obstacle. Later movement is ignored. */
  add(object: Object3D, options: OutlineOptions = {}): Collider {
    return this.insert(outlinesOf(object, options));
  }

  addCircle(x: number, z: number, radius: number): Collider {
    const corners = 16;
    const outline = new Float64Array(corners * 2);
    for (let i = 0; i < corners; i++) {
      const angle = (i / corners) * Math.PI * 2;
      outline[i * 2] = x + Math.cos(angle) * radius;
      outline[i * 2 + 1] = z + Math.sin(angle) * radius;
    }
    return this.insert([outline]);
  }

  /** Move a circle, sliding along whatever is in the way. Changes `position`. */
  move(position: Vector2, dx: number, dz: number, radius: number): void {
    // Steps shorter than the radius can't jump over a thin wall
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius / 2)));
    let wasFree = this.isFree(position.x, position.y, radius);
    for (let i = 0; i < steps; i++) {
      const { x: previousX, y: previousZ } = position;
      position.x += dx / steps;
      position.y += dz / steps;
      const isFree = this.pushOut(position, radius);
      if (!isFree && wasFree) {
        position.set(previousX, previousZ); // wedged into a corner
        return;
      }
      wasFree = isFree;
    }
  }

  isFree(x: number, z: number, radius: number): boolean {
    return this.deepest(x, z, radius) <= TOLERANCE;
  }

  touches(collider: Collider, x: number, z: number, radius: number): boolean {
    return collider.outlines.some(
      (outline) => measure(outline, x, z, radius, this.push) > TOLERANCE,
    );
  }

  private pushOut(position: Vector2, radius: number): boolean {
    for (let i = 0; i < 8; i++) {
      const depth = this.deepest(position.x, position.y, radius);
      if (depth <= TOLERANCE) return true;
      position.x += this.push.x * depth;
      position.y += this.push.z * depth;
    }
    return this.isFree(position.x, position.y, radius);
  }

  /** Deepest overlap at a point. Leaves the way out in `this.push`. */
  private deepest(x: number, z: number, radius: number): number {
    let deepest = 0;
    let pushX = 0;
    let pushZ = 0;
    forEachCell(x - radius, z - radius, x + radius, z + radius, (key) => {
      for (const { outline, collider } of this.cells.get(key) ?? []) {
        if (!collider.enabled) continue;
        const depth = measure(outline, x, z, radius, this.push);
        if (depth <= deepest) continue;
        deepest = depth;
        pushX = this.push.x;
        pushZ = this.push.z;
      }
    });
    this.push.x = pushX;
    this.push.z = pushZ;
    return deepest;
  }

  private insert(outlines: Outline[]): Collider {
    const collider = new Collider(outlines);
    for (const outline of outlines) {
      let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < outline.length; i += 2) {
        minX = Math.min(minX, outline[i]);
        maxX = Math.max(maxX, outline[i]);
        minZ = Math.min(minZ, outline[i + 1]);
        maxZ = Math.max(maxZ, outline[i + 1]);
      }
      forEachCell(minX, minZ, maxX, maxZ, (key) => {
        const shapes = this.cells.get(key);
        if (shapes) shapes.push({ outline, collider });
        else this.cells.set(key, [{ outline, collider }]);
      });
    }
    return collider;
  }
}

function forEachCell(
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  visit: (key: string) => void,
): void {
  for (let x = Math.floor(minX / CELL); x <= Math.floor(maxX / CELL); x++) {
    for (let z = Math.floor(minZ / CELL); z <= Math.floor(maxZ / CELL); z++) {
      visit(`${x},${z}`);
    }
  }
}

/** How far a circle overlaps an outline, and in `out` which way leads out. */
function measure(
  outline: Outline,
  x: number,
  z: number,
  radius: number,
  out: { x: number; z: number },
): number {
  let nearest = Infinity;
  let nearestX = 0;
  let nearestZ = 0;
  let inside = outline.length > 4;
  for (let i = 0; i < outline.length; i += 2) {
    const j = (i + 2) % outline.length;
    const ax = outline[i];
    const az = outline[i + 1];
    const ex = outline[j] - ax;
    const ez = outline[j + 1] - az;
    const lengthSq = ex * ex + ez * ez;
    const along = lengthSq > 0 ? ((x - ax) * ex + (z - az) * ez) / lengthSq : 0;
    const t = Math.min(Math.max(along, 0), 1);
    const px = ax + ex * t;
    const pz = az + ez * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < nearest) {
      nearest = distance;
      nearestX = px;
      nearestZ = pz;
    }
    // Outlines run counterclockwise, so the inside is on the left of each edge
    if (ex * (z - az) - ez * (x - ax) < 0) inside = false;
  }

  const depth = inside ? radius + nearest : radius - nearest;
  if (depth <= 0 || nearest < 1e-9) {
    out.x = 1;
    out.z = 0;
    return Math.max(depth, 0);
  }
  const sign = inside ? -1 : 1;
  out.x = (sign * (x - nearestX)) / nearest;
  out.z = (sign * (z - nearestZ)) / nearest;
  return depth;
}

function outlinesOf(root: Object3D, options: OutlineOptions): Outline[] {
  const outlines: Outline[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || options.except?.includes(mesh.name)) return;
    const size = new Box3().setFromObject(mesh).getSize(new Vector3());
    const detail =
      options.detail ?? (Math.max(size.x, size.z) <= SOLID_SIZE ? "solid" : "exact");
    outlines.push(...outlinesOfMesh(mesh, detail, options.maxHeight));
  });
  return outlines;
}

function outlinesOfMesh(
  mesh: Mesh,
  detail: "solid" | "exact",
  maxHeight = MAX_HEIGHT,
): Outline[] {
  const position = mesh.geometry.getAttribute("position");
  const { index } = mesh.geometry;
  const count = index ? index.count : position.count;
  const corners = [new Vector3(), new Vector3(), new Vector3()];

  const all = new Map<string, [number, number]>(); // for "solid"
  const exact = new Map<string, Outline>();
  for (let i = 0; i < count; i += 3) {
    for (let k = 0; k < 3; k++) {
      corners[k]
        .fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
        .applyMatrix4(mesh.matrixWorld);
    }
    const points = cutToPlayerHeight(corners, maxHeight);
    if (points.length === 0) continue;
    if (detail === "solid") {
      for (const [x, z] of points) all.set(`${x.toFixed(2)},${z.toFixed(2)}`, [x, z]);
    } else {
      const outline = convexHull(points);
      if (outline.length < 4) continue;
      const key = Array.from(outline, (value) => value.toFixed(3)).join();
      exact.set(key, outline); // the same edge often occurs several times
    }
  }
  if (detail === "exact") return [...exact.values()];
  return all.size > 1 ? [convexHull([...all.values()])] : [];
}

/** The part of a triangle at player height, seen from above. */
function cutToPlayerHeight(triangle: Vector3[], maxHeight: number): [number, number][] {
  let points = triangle.map((p) => [p.x, p.y, p.z]);
  for (const [limit, side] of [
    [MIN_HEIGHT, 1],
    [maxHeight, -1],
  ]) {
    const kept: number[][] = [];
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const aIn = (a[1] - limit) * side >= 0;
      const bIn = (b[1] - limit) * side >= 0;
      if (aIn) kept.push(a);
      if (aIn !== bIn) {
        const t = (limit - a[1]) / (b[1] - a[1]);
        kept.push(a.map((value, axis) => value + (b[axis] - value) * t));
      }
    });
    points = kept;
  }
  return points.map(([x, , z]) => [x, z]);
}

/** Smallest convex outline around the points, counterclockwise. */
function convexHull(points: [number, number][]): Outline {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const hull: [number, number][] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const [a, b] = hull.slice(-2);
        const turn = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        if (turn > 1e-9) break;
        hull.pop();
      }
      const last = hull.at(-1);
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1e-6) continue;
      hull.push(p);
    }
    return hull;
  };
  const lower = half(sorted);
  const upper = half(sorted.reverse());
  return new Float64Array([...lower.slice(0, -1), ...upper.slice(0, -1)].flat());
}
