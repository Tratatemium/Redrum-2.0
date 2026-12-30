import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry } from "three";
import { place } from "../engine/transform";
import { Room } from "./room";
import { Snow } from "./snow";

/** The way out: a snowy hedge maze behind the hotel. It has no lights. */
export class Maze extends Room {
  override readonly footsteps = "footsteps-snow";
  private readonly snow = new Snow(5000, [20, 10, 20]);

  protected async build(): Promise<void> {
    const { assets, collision } = this.world;
    this.group.position.set(18.099, 0, 0);
    const [hedges, hotel, sky] = await Promise.all([
      assets.model("/models/maze/Maze.glb"),
      assets.model("/models/maze/Overlook_hotel.glb"),
      assets.texture("/images/sky_01.webp"),
    ]);
    this.snow.position.set(10, 5, 1.5);
    const dome = new Mesh(
      new SphereGeometry(500, 64, 32),
      new MeshBasicMaterial({ map: sky, side: BackSide }),
    );
    dome.position.x = -18.099;
    dome.scale.x = -1;
    this.group.add(
      hedges,
      place(hotel, { position: [0.01, 0, 1.5] }),
      this.snow,
      dome,
    );
    this.group.updateWorldMatrix(true, true);
    this.bounds.setFromObject(hedges);
    collision.add(hedges);
  }

  override update(dt: number): void {
    this.snow.update(dt);
  }
}
