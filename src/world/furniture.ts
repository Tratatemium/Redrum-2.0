import { Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D } from "three";
import type { CollisionWorld } from "../engine/collision";
import type { CorridorLookName } from "./corridor-looks";
import type { Woodwork } from "./woodwork";

/** More than 1, or faces would be lost in the dark of the later looks. */
const PHOTO_BRIGHTNESS = 1.7;

/**
 * The console table and the photos on the corridor's long wall. The model, from
 * tools/corridor-furniture.py, holds the whole arrangement once for each look, so
 * that things can move and break between them.
 */
export class Furniture {
  /** The corridor changes its picture with the look. */
  readonly photos = new MeshStandardMaterial({ roughness: 0.4 });
  private readonly model: Object3D;

  constructor(model: Object3D, woodwork: Woodwork) {
    this.model = model;
    this.photos.color.setScalar(PHOTO_BRIGHTNESS);
    const shadow = new MeshBasicMaterial({
      color: 0x000000,
      vertexColors: true, // only how see-through it is
      transparent: true,
      depthWrite: false,
    });
    model.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const { name } = node.material;
      if (name === "wood") woodwork.treatFurniture(node);
      if (name === "photos") node.material = this.photos;
      if (name === "shadow") node.material = shadow;
    });
  }

  /** Only the table is in the way, and it stays in its place. */
  addTo(collision: CollisionWorld): void {
    const wood = this.model.getObjectByName("normal-wood");
    if (wood) collision.add(wood, { detail: "exact" });
  }

  setLook(look: CorridorLookName): void {
    for (const arrangement of this.model.children) {
      arrangement.visible = arrangement.name === look;
    }
  }
}
