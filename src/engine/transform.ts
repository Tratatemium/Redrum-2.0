import { Group, MathUtils, type Object3D } from "three";

export type Vec3 = readonly [x: number, y: number, z: number];

export interface Placement {
  position?: Vec3;
  /** Degrees, applied in the order Y, X, Z. */
  rotation?: Vec3;
  scale?: Vec3 | number;
}

/** Put `child` in a new group with the given placement, and return the group. */
export function place(child: Object3D | null, placement: Placement = {}): Group {
  const { position = [0, 0, 0], rotation = [0, 0, 0], scale = 1 } = placement;
  const group = new Group();
  group.position.set(...position);
  const [x, y, z] = rotation.map(MathUtils.degToRad);
  group.rotation.set(x, y, z, "YXZ");
  if (typeof scale === "number") group.scale.setScalar(scale);
  else group.scale.set(...scale);
  if (child) group.add(child);
  return group;
}
