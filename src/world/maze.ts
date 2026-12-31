import {
  BackSide,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { place } from "../engine/transform";
import { addMoonlight } from "./moonlight";
import { Room } from "./room";
import { Snow } from "./snow";

/**
 * The way out: a snowy hedge maze behind the hotel. It has no lights: the moon is
 * part of its materials.
 */
export class Maze extends Room {
  override readonly footsteps = "footsteps-snow";
  private readonly snow = new Snow(5000, [20, 10, 20]);

  protected async build(): Promise<void> {
    const { assets, collision } = this.world;
    this.group.position.set(18.099, 0, 0);
    const [hedges, hotel, sky] = await Promise.all([
      assets.model("/models/maze/maze.glb"),
      assets.model("/models/maze/overlook-hotel.glb"),
      assets.texture("/images/sky.webp"),
    ]);
    for (const material of materialsIn(hedges)) {
      addMoonlight(material, { glow: 0.62, moon: 1.3, mist: 1 });
    }
    // Its picture already has light in it
    for (const material of materialsIn(hotel)) {
      addMoonlight(material, { glow: 1, moon: 0, mist: 0.3 });
    }
    this.snow.position.set(10, 5, 1.5);
    const dome = new Mesh(
      new SphereGeometry(500, 64, 32),
      new MeshBasicMaterial({ map: sky, side: BackSide }),
    );
    dome.position.x = -18.099;
    dome.scale.x = -1;
    this.group.add(hedges, place(hotel, { position: [0.01, 0, 1.5] }), this.snow, dome);
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(hedges);
    collision.add(hedges);
  }

  override update(dt: number): void {
    this.snow.update(dt);
  }
}

function materialsIn(root: Object3D): Set<MeshStandardMaterial> {
  const found = new Set<MeshStandardMaterial>();
  root.traverse((node) => {
    if (node instanceof Mesh) found.add(node.material as MeshStandardMaterial);
  });
  return found;
}
