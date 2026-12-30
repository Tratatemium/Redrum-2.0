/**
 * Redraws the shadow maps of the lights inside this entity only when something
 * changed, instead of every frame. Emit "shadows-changed" from a shadow caster
 * that moves.
 */
AFRAME.registerComponent("static-shadows", {
  init() {
    this.refresh = this.refresh.bind(this);
    for (const event of ["model-loaded", "room-drawn", "shadows-changed"]) {
      this.el.addEventListener(event, this.refresh);
    }
    this.refresh();
  },

  refresh() {
    this.el.object3D.traverse((node) => {
      if (!node.isLight || !node.castShadow) return;
      node.shadow.autoUpdate = false;
      node.shadow.needsUpdate = true;
    });
  },
});
