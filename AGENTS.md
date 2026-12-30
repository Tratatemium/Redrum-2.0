# AGENTS.md

Guidance for coding agents working in this repository. See [README.md](README.md) for what the game is and how to play it.

## Commands

```bash
pnpm install     # use pnpm; the lockfile is pnpm-lock.yaml
pnpm dev         # dev server
pnpm build       # production build into dist/

cd tools && pnpm install && pnpm optimize   # rebuild public/models from assets-src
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

The game is one A-Frame scene. `index.html` holds the images and sounds, player rig and room anchors, and pulls in `audio.html` and `rooms/*.html` with `<include file="...">`, resolved by Vite. All entities are in the scene from the start, but models load in stages (see [Loading](#loading)).

Behaviour lives in A-Frame components in `src/components/`. They communicate through events on the scene element:

| Event | Emitted by | Handled by |
| --- | --- | --- |
| `game-started` | `loading` | `corridor-transition` (starts the music) |
| `trigger-enter`, detail `{ id }` | `player-collision` | `corridor-transition`, `endgame` |
| `puzzle-1-solved`, `puzzle-2-solved` | the room puzzles | `corridor-transition` (unlocks doors once the next room has loaded) |

Two events stay on the room 2 group: `room-drawn` (from `room-manager`) and `shadows-changed` (from the statue pieces). `static-shadows` handles both.

Key components:

- **`corridor-transition`** tracks progress and runs the two scripted sequences in `utils/corridor/transition.utils.js`.
- **`corridor-state`** has `setState("normal" | "decayed" | "frosted")`, which updates corridor textures, doors, ceiling lamps and the REDRUM sign.
- **`model`** shows a glTF file. Use it instead of `gltf-model`: copies of a file share GPU memory.
- **`room-manager`** plays the room the player is in and pauses it when they leave. It draws only what the player could see: the corridor, that room, and rooms reached through open doors. It lights only that room and the rooms right behind its open doors, and fades lights in and out.
- **`static-shadows`** redraws room 2's shadow maps only when something changed. A new moving shadow caster there must emit `shadows-changed`.
- **`player-collision`** checks the player's box against `.collision` and `.trigger-box` elements every frame. It also exports `isInsideEntity()`.
- **`player-screen`** is the full-view overlay for loading and fades. Its API is documented at the top of the file.
- **`sound-manager`** exposes itself as `window.SoundManager`.

`start-screen.js` is a plain script, not a component. It handles the START button only; the `loading` component starts the game itself, whether or not START was clicked.

### Loading

`src/utils/general/stages.js` loads models in stages. A model belongs to the stage named by its closest `data-stage` ancestor, or to `start` if there is none.

1. `start` (corridor and room 2) loads behind the loading screen.
2. `room-1`, then `maze`, load in the background once the game has started.

`prepareStage()` resolves once a stage's models are loaded and warmed up on the GPU. Doors 2 and 3 stay locked until then. `loadTexture()` puts a texture in a stage too: the decayed corridor textures load with `room-1`, the frosted ones with `maze`. A model that fails to load logs an error and doesn't block the game.

### Assets

`public/models` and the images in `public/images` are generated. Edit the originals in `assets-src/`, then run `pnpm optimize` in `tools/`. Per-model settings are at the top of `tools/optimize-assets.mjs`. The tools are a separate package because pnpm refuses to add packages next to A-Frame, which has a git dependency.

## Conventions

- Import every new component in `src/main.js`, or it won't be registered.
- `AFRAME`, `THREE` and `SoundManager` are globals. Don't import `three` directly.
- These classes carry behaviour:
  - `clickable`: the cursor and VR lasers can hit it.
  - `collision`: it blocks the player. `door` toggles this when opened.
  - `trigger-box`: it emits `trigger-enter` with its `id` when the player enters.
- Animate with GSAP. Component names and file names are kebab-case.
- Put static files in `public/` and refer to them from the root, such as `/models/Navmesh.glb`.
- Clone a material before changing it, as `updateTexture()` does with `userData.materialCloned`. Copies of a model share materials.

## Common tasks

**Add a sound.** Add an `<audio id="...">` to `<a-assets>` in `index.html`, then call `SoundManager.playSound(id)`, or `playSoundOn(id, el)` for positional sound. Start the id with `music_` to have it use the music volume. Use `preload="none"` for a sound that isn't needed at the start, and call `SoundManager.preloadSound(id)` ahead of time.

**Add a corridor state.** Add the same key in all four places: `corridor-textures.js`, `door-variants.js`, `redrum.js`, and `VARIANTS` in `lamp-variants.js`.

**Add a room.**

1. Create `rooms/<name>.html` with one wrapping group entity.
2. Add its anchor and `<include>` to `index.html`. Put its models in `assets-src/models` and run `pnpm optimize`.
3. Add the group, its main model and its door to `room-manager.js`.
4. To load it later, set `data-stage` on the group and call `prepareStage()` for it in `loading.js`.
5. Extend `assets-src/models/Navmesh.glb`. The player can only walk on the navmesh, and it has to be edited in a 3D tool.

**Add a lamp.** Use `lamp="type: ceiling | wall | chandelier; variant: ..."`. Wall lamps glow but have no light source, by design.

## Pitfalls

- **Every light costs time on every pixel**, even through walls. Put a new light inside a room's group so `room-manager` can switch it off.
- **Shaders are built for an exact number of lights.** A combination that wasn't prepared freezes the game for up to half a second. `prepareShaders()` in `room-manager.js` lists the combinations doors can cause. Update it when you add a room, and don't add, remove or hide lights during play.
- **Set a light's intensity through its component**, not on the three.js object. `room-manager` overwrites the latter while fading.
- **Hidden meshes and lights are off all layers**, not `visible=false`.
- **Avoid transmission (real glass) materials.** One of them makes three.js draw the whole scene twice. The asset script strips it.
- **Don't merge the maze.** It was measured: one merged mesh is about 28% slower than 290 small ones, because nothing off screen can be skipped.
- **Missing files fail quietly in dev.** Vite answers unknown paths with `index.html` and status 200. Check the content type, not just the status. File names are case-sensitive on most hosts, even though they aren't on Windows.
- **`init()` order matters.** Child entities that another component creates may not exist yet. For example, `lamp` adds its lights after `room-manager` initialises, so `room-manager` looks them up when the player enters room 2 instead. Models in later stages arrive long after `init()`, so wait for `model-loaded`.
- **Don't assume only the active room is running.** Rooms 1 and 2 are playing at startup despite the `pause()` calls in `room-manager`, and pause only after the player has entered and left them.
- **Room detection uses the bounding box of each room's main model**, measured once after it loads. Where boxes overlap, the first room in `this.rooms` wins.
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
