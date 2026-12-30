import { Group, MathUtils, Vector3, type Scene } from "three";
import type { Emitter } from "../engine/events";
import type { LightingView } from "../engine/warm-up";
import type { GameEvents } from "../game/events";
import type { Player } from "../player/player";
import type { Room, World } from "./room";

const LIGHT_FADE_SECONDS = 0.5;
/** How far outside a room's bounds the player still counts as inside. */
const MARGIN = 0.15;

/**
 * Tracks which room the player is in, and draws only rooms they could see:
 * their own, plus any reached through open doors. The corridor is always drawn,
 * because its walls close the gaps around the doors.
 *
 * Every light costs time on every pixel, even through walls. So only the
 * player's room is lit, plus the rooms right behind its open doors. Lights
 * fade, because they shine through walls and would visibly pop.
 */
export class RoomManager {
  active: Room;
  private readonly events: Emitter<GameEvents>;
  private readonly player: Player;
  private readonly corridor: Room;
  /** Order matters where rooms overlap: the first match wins. */
  private readonly rooms: readonly Room[];
  private readonly levels = new Map<Room, number>();
  private readonly point = new Vector3();

  constructor(scene: Scene, world: World, corridor: Room, sideRooms: Room[]) {
    this.events = world.events;
    this.player = world.player;
    this.corridor = corridor;
    this.rooms = [corridor, ...sideRooms];
    this.active = corridor;
    corridor.isActive = true;
    for (const room of this.rooms) {
      const lit = room === corridor;
      this.levels.set(room, Number(lit));
      room.group.visible = lit;
      room.lightGroup.visible = lit;
      scene.add(room.group, room.lightGroup);
    }
  }

  update(dt: number): void {
    this.updateActive();
    this.updateDrawn();
    this.updateLights(dt);
    for (const room of this.rooms) {
      if (room.isReady && room.group.visible) room.update(dt);
    }
  }

  private updateActive(): void {
    const { x, y } = this.player.position;
    const next = this.rooms.find(({ bounds, isReady }) => {
      if (!isReady) return false;
      this.point.set(x, (bounds.min.y + bounds.max.y) / 2, y);
      return bounds.distanceToPoint(this.point) <= MARGIN;
    });
    if (!next || next === this.active) return;
    this.active.isActive = false;
    this.active.onLeave();
    this.active = next;
    next.isActive = true;
    this.events.emit("room-entered", next);
  }

  private updateDrawn(): void {
    const { active, corridor } = this;
    const isAjar = (room: Room) => room.door?.isAjar ?? false;
    const seesCorridor = active === corridor || isAjar(active);
    for (const room of this.rooms) {
      const drawn =
        room === corridor || room === active || (seesCorridor && isAjar(room));
      if (drawn === room.group.visible) continue;
      room.group.visible = drawn;
      if (drawn) room.onShown();
    }
  }

  private updateLights(dt: number): void {
    const { active, corridor } = this;
    const isOpen = (room: Room) => room.door?.isOpen ?? false;
    for (const room of this.rooms) {
      const lit =
        room === active ||
        (active === corridor ? isOpen(room) : room === corridor && isOpen(active));
      const step = (lit ? dt : -dt) / LIGHT_FADE_SECONDS;
      const level = MathUtils.clamp(this.levels.get(room)! + step, 0, 1);
      if (level === this.levels.get(room)) continue;
      this.levels.set(room, level);
      room.lightGroup.visible = level > 0; // off entirely, not just dark
      for (const light of room.lights) light.setLevel(level);
    }
  }

  /**
   * Every combination of lit rooms the player can cause with the doors, for
   * preparing shaders. Call again when a room has loaded.
   */
  lightingViews(shared: Group[]): LightingView[] {
    const [corridor, ...sideRooms] = this.rooms;
    const view = (lit: Room[], drawn: Room[]): LightingView => ({
      lights: lit.flatMap((room) => room.lights.map(({ light }) => light)),
      roots: [...shared, ...drawn.map((room) => room.group)],
    });
    let subsets: Room[][] = [[]];
    for (const room of sideRooms) {
      subsets = subsets.flatMap((subset) => [subset, [...subset, room]]);
    }
    return [
      // In the corridor, or in a room with its door open
      ...subsets.map((open) => view([corridor, ...open], [...this.rooms])),
      // In a room with its door closed
      ...sideRooms.map((room) => view([room], [corridor, room])),
    ];
  }
}
