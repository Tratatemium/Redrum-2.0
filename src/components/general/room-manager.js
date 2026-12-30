import { drawOffscreen } from "../../utils/general/warm-up";

const LIGHT_FADE_MS = 500;

function chunk(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

function meshesIn(root, skip = []) {
  const meshes = [];
  const walk = (node) => {
    if (skip.includes(node)) return;
    if (node.isMesh || node.isPoints) meshes.push(node);
    node.children.forEach(walk);
  };
  walk(root);
  return meshes;
}

/**
 * Tracks which room the player is in. Only that room plays, and only rooms the
 * player could see are drawn: their own, plus any reached through open doors. The
 * corridor is always drawn, because its walls close the gaps around the doors.
 *
 * Every light costs time on every pixel, even through walls. So only the
 * player's room is lit, plus the rooms right behind its open doors. Lights fade,
 * because they shine through walls and would visibly pop.
 *
 * Meshes and lights are switched off by taking them off all layers. Meshes and
 * lights can then be switched separately, and `visible` stays free for the game.
 */
AFRAME.registerComponent("room-manager", {
  init() {
    const room = (group, model, door) => ({
      group: document.querySelector(group),
      model: document.querySelector(model),
      door: document.querySelector(door),
      box: null,
      drawn: null,
      lights: null,
      lightLevel: null, // 0 = off, 1 = full
    });

    this.corridor = room("#corridor-group", "#corridor-entity");
    this.maze = room("#maze-group", "#maze-entity", "#door-3");
    this.room1 = room("#room-1-group", "#room-1-entity", "#door-2");
    this.room2 = room("#room-2-group", "#room-2-entity", "#door-1");
    // Order matters where rooms overlap: the first match wins
    this.rooms = [this.corridor, this.maze, this.room1, this.room2];

    this.activeRoom = null;
    this.prepared = new WeakMap(); // see prepareShaders()
    this.playerPosition = new THREE.Vector3();
    this.playerBox = new THREE.Box3();
    this.playerSize = new THREE.Vector3(0.3, 1.6, 0.3);

    this.ambientLight = document.querySelector("[room-2-light]");
    this.corridorLamps = [];
    this.savedLampAttrs = null;

    for (const { group } of [this.maze, this.room1, this.room2]) group.pause();

    // Models arrive over time, so hide late arrivals as well
    this.el.sceneEl.addEventListener("model-loaded", (e) => {
      const owner = this.rooms.find((r) => r.group.contains(e.target));
      if (owner) owner.drawn = null;
    });
  },

  tick(time, delta) {
    this.checkRoom();
    this.updateDrawnRooms();
    this.updateLights(delta);
  },

  contains(room) {
    if (!room.box) {
      const mesh = room.model.getObject3D("mesh");
      if (!mesh) return false;
      mesh.updateWorldMatrix(true, true);
      room.box = new THREE.Box3().setFromObject(mesh);
    }
    return room.box.intersectsBox(this.playerBox);
  },

  checkRoom() {
    this.el.sceneEl.camera.getWorldPosition(this.playerPosition);
    this.playerBox.setFromCenterAndSize(this.playerPosition, this.playerSize);

    const newActiveRoom = this.rooms.find((room) => this.contains(room));
    if (!newActiveRoom || newActiveRoom === this.activeRoom) return;

    if (this.activeRoom) this.deactivateRoom(this.activeRoom);
    this.activeRoom = newActiveRoom;
    this.activateRoom(newActiveRoom);
  },

  updateDrawnRooms() {
    const active = this.activeRoom ?? this.corridor;
    const isAjar = (room) => room.door.components.door.isAjar;
    const seesCorridor = active === this.corridor || isAjar(active);

    for (const room of this.rooms) {
      const drawn =
        room === this.corridor ||
        room === active ||
        (seesCorridor && isAjar(room));
      if (drawn === room.drawn) continue;
      room.drawn = drawn;
      this.setDrawn(room.group.object3D, drawn);
      if (drawn) room.group.emit("room-drawn", null, false);
    }
  },

  setDrawn(object, drawn) {
    if (object.isMesh || object.isPoints) {
      if (drawn) object.layers.set(0);
      else object.layers.disableAll();
    }
    for (const child of object.children) this.setDrawn(child, drawn);
  },

  getLights(room) {
    if (!room.lights) {
      room.lights = [];
      room.group.object3D.traverse((node) => {
        if (node.isLight) room.lights.push(node);
      });
    }
    return room.lights;
  },

  updateLights(delta) {
    const active = this.activeRoom ?? this.corridor;
    const isOpen = (room) => room.door.components.door.isOpen;

    for (const room of this.rooms) {
      const lit =
        room === active ||
        (active === this.corridor
          ? isOpen(room)
          : room === this.corridor && isOpen(active));
      const step = lit ? delta / LIGHT_FADE_MS : -delta / LIGHT_FADE_MS;
      const level =
        room.lightLevel === null
          ? Number(lit)
          : THREE.MathUtils.clamp(room.lightLevel + step, 0, 1);
      if (level === room.lightLevel && (level === 0 || level === 1)) continue;

      room.lightLevel = level;
      for (const light of this.getLights(room)) {
        // The component keeps the intensity set by the lamp or its flicker
        light.intensity = light.el.components.light.data.intensity * level;
        if (level > 0) light.layers.set(0);
        else light.layers.disableAll();
      }
    }
  },

  /**
   * Shaders are built for an exact number of lights. Prepare them for every
   * combination the player can cause, or opening a door would freeze the game.
   * Pass `gentle` during play, to spread the work over many frames.
   */
  async prepareShaders(gentle) {
    const { corridor, maze, room1, room2 } = this;
    const views = [
      [corridor],
      [corridor, room1],
      [corridor, room2],
      [corridor, room1, room2],
      [room1],
      [room2],
      [maze],
      [maze, corridor],
    ];
    const groups = this.rooms.map((room) => room.group.object3D);
    const shared = meshesIn(this.el.sceneEl.object3D, groups);

    for (const lit of views) {
      const lights = lit.flatMap((room) => this.getLights(room));
      // Only the number of lights of each kind matters to a shader
      const key = lights
        .map((light) => light.type + light.castShadow)
        .sort()
        .join();
      // Same rules as updateDrawnRooms(), if every door were open
      const drawn = lit.includes(corridor) ? this.rooms : [corridor, ...lit];
      const meshes = [...shared];
      drawn.forEach((room) => meshes.push(...meshesIn(room.group.object3D)));

      const newMaterials = []; // the slow ones: one mesh for each
      const newMeshes = []; // quick, but their geometry still has to be uploaded
      for (const mesh of meshes) {
        const done = this.prepared.get(mesh.material) ?? new Set();
        if (!done.has(key)) newMaterials.push(mesh);
        else if (!this.prepared.has(mesh)) newMeshes.push(mesh);
        this.prepared.set(mesh.material, done.add(key));
        this.prepared.set(mesh, true);
      }

      const batches = gentle
        ? [...chunk(newMaterials, 1), ...chunk(newMeshes, 20)]
        : [[...newMaterials, ...newMeshes]];
      for (const batch of batches) {
        if (batch.length === 0) continue;
        drawOffscreen(this.el.sceneEl, batch, lights, gentle);
        await new Promise((resolve) => setTimeout(resolve, gentle ? 12 : 0));
      }
    }
  },

  activateRoom(room) {
    room.group.play();
    if (room === this.room2) {
      this.ambientLight?.setAttribute("intensity", 0.5);
      // Queried here because the lamp component adds its lights after our init()
      this.corridorLamps = document.querySelectorAll(".corridor-lamp a-light");
      this.savedLampAttrs = Array.from(this.corridorLamps).map((lamp) => {
        const light = lamp.getAttribute("light");
        return light ? { distance: light.distance, decay: light.decay } : null;
      });
      this.corridorLamps.forEach((lamp) => {
        lamp.setAttribute("light", { distance: 4, decay: 2 });
      });
    }
  },

  deactivateRoom(room) {
    room.group.pause();
    if (room === this.room2) {
      this.ambientLight?.setAttribute("intensity", 0.05);
      if (this.savedLampAttrs) {
        this.corridorLamps.forEach((lamp, i) => {
          if (this.savedLampAttrs[i])
            lamp.setAttribute("light", this.savedLampAttrs[i]);
        });
        this.savedLampAttrs = null;
      }
    }
  },
});
