# AGENTS.md

Guidance for coding agents working in this repository. See [README.md](README.md) for what the game is and how to play it.

## Commands

```bash
pnpm install     # use pnpm; the lockfile is pnpm-lock.yaml
pnpm dev         # dev server
pnpm build       # production build into dist/
```

There are no tests, linter, type checker or CI. `pnpm build` only proves that imports resolve, so check behaviour in the browser (see [Verifying a change](#verifying-a-change)).

## Read this first

**Puzzle numbers and room numbers are crossed.** The player visits room 2 before room 1.

| Order | Room | Source | Emits | Unlocks | Then |
| --- | --- | --- | --- | --- | --- |
| 1 | Room 2 (door 1, unlocked) | `room-2-puzzle.js` | `puzzle-1-solved` | `#door-2` | `#trigger-puzzle-1` → corridor `decayed` |
| 2 | Room 1 (door 2) | `room-1-puzzle.js` | `puzzle-2-solved` | `#door-3` | `#trigger-puzzle-2` → corridor `frosted` |
| 3 | Maze (door 3) | `endgame.js` | none | none | `#trigger-endgame` → end screen |

## Architecture

The game is one A-Frame scene. `index.html` holds the assets, player rig and room anchors, and pulls in `audio.html` and `rooms/*.html` with `<include file="...">`, resolved by Vite. All rooms are in the scene from the start.

Behaviour lives in A-Frame components in `src/components/`. They communicate through events on the scene element:

| Event | Emitted by | Handled by |
| --- | --- | --- |
| `lamp-updated` | `applyVariant()` in `lamp-variants.js`; bubbles up from the lamp | `loading` |
| `game-started` | `loading` | `corridor-transition` (starts the music) |
| `trigger-enter`, detail `{ id }` | `player-collision` | `corridor-transition`, `endgame` |
| `puzzle-1-solved`, `puzzle-2-solved` | the room puzzles | `corridor-transition` (unlocks doors) |

Key components:

- **`corridor-transition`** tracks progress and runs the two scripted sequences in `utils/corridor/transition.utils.js`.
- **`corridor-state`** has `setState("normal" | "decayed" | "frosted")`, which updates corridor textures, doors, ceiling lamps and the REDRUM sign.
- **`room-manager`** plays the room the player is in and pauses it when they leave.
- **`player-collision`** checks the player's box against `.collision` and `.trigger-box` elements every frame. It also exports `isInsideEntity()`.
- **`player-screen`** is the full-view overlay for loading and fades. Its API is documented at the top of the file.
- **`sound-manager`** exposes itself as `window.SoundManager`.

`start-screen.js` is a plain script, not a component. It handles the START button only; the `loading` component starts the game itself, whether or not START was clicked.

## Conventions

- Import every new component in `src/main.js`, or it won't be registered.
- `AFRAME`, `THREE` and `SoundManager` are globals. Don't import `three` directly.
- These classes carry behaviour:
  - `clickable`: the cursor and VR lasers can hit it.
  - `collision`: it blocks the player. `door` toggles this when opened.
  - `trigger-box`: it emits `trigger-enter` with its `id` when the player enters.
- Animate with GSAP. Component names and file names are kebab-case.
- Put static files in `public/` and refer to them from the root, such as `/models/Navmesh.glb`.
- Clone a material before changing it, as `updateTexture()` does with `userData.materialCloned`. glTF instances share materials.

## Common tasks

**Add a sound.** Add an `<audio id="...">` to `<a-assets>` in `index.html`, then call `SoundManager.playSound(id)`, or `playSoundOn(id, el)` for positional sound. Start the id with `music_` to have it use the music volume.

**Add a corridor state.** Add the same key in all four places: `corridor-textures.js`, `door-variants.js`, `redrum.js`, and `VARIANTS` in `lamp-variants.js`.

**Add a room.**

1. Create `rooms/<name>.html` with one wrapping group entity.
2. Add its assets, anchor and `<include>` to `index.html`.
3. Add the group to `this.rooms` in `room-manager.js`.
4. Extend `public/models/Navmesh.glb`. The player can only walk on the navmesh, and it has to be edited in a 3D tool.

**Add a lamp.** Use `lamp="type: ceiling | wall | chandelier; variant: ..."`. Wall lamps glow but have no light source, by design.

## Pitfalls

- **The loading screen waits for lamps.** `loading` counts `lamp-updated` events and starts the game when the count equals the number of `[lamp]` elements. If a lamp's model fails to load, the game can stay on the loading screen. The count is of events, not distinct lamps, so extra updates can also end loading early.
- **Missing files fail quietly in dev.** Vite answers unknown paths with `index.html` and status 200. Check the content type, not just the status. File names are case-sensitive on most hosts, even though they aren't on Windows.
- **`init()` order matters.** Child entities that another component creates may not exist yet. For example, `lamp` adds its lights after `room-manager` initialises, so `room-manager` looks them up when the player enters room 2 instead.
- **Don't assume only the active room is running.** Rooms 1 and 2 are playing at startup despite the `pause()` calls in `room-manager`, and pause only after the player has entered and left them.
- **Room detection uses bounding boxes.** Moving or adding a child changes its room's box. For example, `endgame` moves the twins, which belong to the corridor, into the maze, and the corridor then counts as the active room.
- **Lamp animations override each other.** `createFlicker()` instances for all lamps are owned by `corridor-transition`. Creating a second one for the same lamp makes them compete.

## Verifying a change

1. Run `pnpm build`.
2. Run `pnpm dev`, press START, and check the browser console. These messages are normal: three `lamp: No child a-light entities found!` warnings (the wall lamps) and `Multiple instances of Three.js being imported`.
3. Try the part you changed.

To skip ahead, use the browser console:

```js
const scene = document.querySelector("a-scene");
const rig = document.querySelector("#player-rig");

// Unlock a door without solving its puzzle
scene.emit("puzzle-1-solved");
scene.emit("puzzle-2-solved");

// Change only the corridor's look
document.querySelector("[corridor-state]").components["corridor-state"].setState("frosted");

// Move the player
rig.object3D.position.set(5.6, 0, 1.5);   // trigger 1, first transition
rig.object3D.position.set(8, 0, -3);      // room 1
rig.object3D.position.set(10.5, 0, 0.3);  // trigger 2, second transition
rig.object3D.position.set(25, 0, 1.5);    // maze
rig.object3D.position.set(32.8, 0, -0.5); // ending
```

`rooms/corridor.html` also has commented-out debug buttons for changing the corridor state, flickering the lamps and solving the puzzles. Uncomment them locally, but don't commit them enabled.
