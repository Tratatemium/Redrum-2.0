# AGENTS.md

Guidance for coding agents working in this repository. See [README.md](README.md) for what the game is and how to play it.

## Stay close to the original

The game can grow, but it should not drift too far from the original. New work continues its core points, themes and look:

- **Core:** a short first-person escape in the browser or VR. The player explores, solves puzzles by hand, and each solved puzzle opens the next door.
- **Themes:** the Overlook Hotel from *The Shining*: the twins, "redrum", "Here's Johnny", the hedge maze in the snow. The hotel itself is the threat, and it gets worse as the player progresses: normal, decayed, frosted.
- **Look and sound:** a dark, realistic hotel with dim lamps, red accents and dark corners. The horror comes from atmosphere, flickering lights, sound and a few brief scares.

When adding something, extend what is there before inventing something new. Ask the user before changing or removing any of the points above, or adding something that doesn't fit them. How the code works is free to change, as long as the game still feels the same.

## Commands

```bash
pnpm install     # use pnpm; the lockfile is pnpm-lock.yaml
pnpm dev         # dev server
pnpm typecheck   # strict TypeScript, no output files
pnpm build       # typecheck, then production build into dist/
pnpm format      # format everything with Prettier; format:check only reports

cd tools && pnpm install && pnpm optimize   # rebuild public/models from assets-src
```

Run `pnpm format` before committing. There are no tests, linter or CI. The type checker catches wrong sound, room, look and event names, but not behaviour, so check that in the browser (see [Verifying a change](#verifying-a-change)).

## Architecture

The game is plain three.js and TypeScript. Folders only depend on those before them, apart from a few type-only imports:

| Folder | Contents | Knows about the game? |
| --- | --- | --- |
| `src/engine/` | Render loop, assets, sound, collision, clicking, VR, shader preparation | No |
| `src/player/` | Input, walking, the full-view overlay (`screen.ts`) | No |
| `src/world/` | Rooms, doors, lamps, snow, and which rooms are drawn and lit | Its own room only |
| `src/game/` | The story, loading stages, trigger zones, sound list | Yes |
| `src/ui/` | Start and end screens (HTML) | Yes |

Start reading at `src/game/game.ts`, which connects everything, and `src/game/story.ts`, which is the game from beginning to end as one async function.

| Order | Room | Emits | Then |
| --- | --- | --- | --- |
| 1 | `StatueRoom` | `statue-solved` | Unlocks the token room. Walking back into the corridor makes it `decayed` |
| 2 | `TokenRoom` | `tokens-solved` | Unlocks the maze. Walking back into the corridor makes it `frosted` |
| 3 | `Maze` | | Reaching the end shows the end screen |

A room never changes another room. It emits an event (`src/game/events.ts`), and the story decides what follows.

### Rooms

Each room extends `Room` (`src/world/room.ts`) and builds itself in `build()`. It receives a `World` with everything it may use: `assets`, `collision`, `events`, `interaction`, `player` and `sounds`. Objects go in `this.group`. Lights go through `this.addLight()`, which keeps them in a separate group.

`RoomManager` draws only what the player could see: the corridor, the current room, and rooms reached through open doors. It lights only the current room and the rooms right behind its open doors, and fades lights in and out. `rooms.all` is the one list of rooms.

What differs between rooms while the player is inside is a field on `Room`, which a room can override: `footsteps`, `ambient` (brightness) and `dimsCorridor`.

Trigger zones and the places `redrum.goTo()` knows are together in `src/game/places.ts`.

### Collision

`CollisionWorld` works on a flat plan: the player is a circle, and obstacles are the outlines of the visible geometry between 0.3 and 1.75 m high. There is no navmesh to maintain. `collision.add(object)` takes an object's current shape, so call it after placing the object and updating its world matrix. Small meshes become solid blocks and large ones follow their triangles; `detail` overrides that. Leave out things to step over with `except`, and what is above a low opening with `maxHeight`. The token room does this for its nook, where the player ducks by themselves (`player.crouch`).

### Loading

`game.ts` lists the stages `start`, `token-room` and `maze`. The first loads behind the start and loading screens, the others in the background. The story waits for `whenReady(stage)` before it unlocks a door. A stage that fails logs an error and doesn't block the game.

Each stage ends with a warm-up that uploads its models and compiles its shaders, so that opening a door doesn't freeze the game.

### Assets

`public/models` and the images in `public/images` are generated. Edit the originals in `assets-src/`, then run `pnpm optimize` in `tools/`. To rebuild only some, name them: `pnpm optimize maze/maze.glb sky.png`. Without names it rebuilds everything, and deletes outputs whose original is gone. So never put a file straight into `public/models` or `public/images`. Per-model settings are at the top of `tools/optimize-assets.mjs`. One of them, `glowMask`, makes only the pale parts of a texture glow, for the glass of the chandelier. The tools are a separate package so that working on the game doesn't require installing them.

The statue is built by `tools/statue.py` in Blender, from the untouched pieces in `assets-src/statue-original`. Its clothes are new, creased by a cloth simulation. Change the script rather than `statue-*.glb`: the four pieces share one texture, and the script overwrites them. The chimney in the token room is built the same way, by `tools/chimney.py`.

## Conventions

- Use `place()` from `engine/transform.ts` to position things. Rotations are in degrees.
- Animate with GSAP. It runs on the game clock, which also keeps it going in VR.
- File names are kebab-case, assets included. Name an asset after what it is in the game (`token-1.glb`, not `brick1.glb`), and put what belongs to one room in a folder with that room's name. Names inside a model, such as `Door_M`, stay as they were made.
- Put static files in `public/` and refer to them from the root, such as `/models/lamp-wall.glb`.
- `assets.model()` returns a copy that shares geometry and materials with other copies. Clone a material before changing it.

## Common tasks

**Add a sound.** Add it to `src/game/sounds.ts`, then call `sounds.play(id)`, or `sounds.playAt(id, object)` for sound from a place. Set `lazy: true` if it isn't needed at the start, and call `sounds.preload(id)` ahead of time.

**Add a corridor look.** Add it to `CorridorLookName` and `CORRIDOR_LOOKS` in `corridor-looks.ts`. The types show what is missing. Load it in a stage with `corridor.loadLook()`.

**Add a room.**

1. Put its models in `assets-src/models` and run `pnpm optimize`.
2. Create a class in `src/world/` that extends `Room`. In `build()`, set `this.bounds` and add the walls and furniture to `collision`.
3. Add its door to `corridor.ts`.
4. In `game.ts`, create the room, pass it to `RoomManager`, set its `door` and load it in a stage.
5. Add what happens there to `story.ts`, and its trigger zones and debug place to `places.ts`.
6. Check it with `redrum.reachable()` (see below).

**Add something to click.** Call `interaction.add(object, onClick)`. It works with a mouse, touch and VR lasers.

**Add a lamp.** Use `Lamp.create(this, { type, look, position })`. Wall lamps have no light source, by design: a see-through patch on the wall behind them (`halo`) looks like their light. It ends just before the door frames, so keep a new wall lamp at least 0.42 m from a frame or corner.

## Pitfalls

- **Every light costs time on every pixel**, even through walls. Add lights with `addLight()`, so that they are switched off with their room.
- **Shaders are built for an exact number of lights.** A combination that wasn't prepared freezes the game for up to half a second. `lightingViews()` in `room-manager.ts` works out all combinations that doors can cause. Don't add, remove or hide single lights during play; set their intensity to 0.
- **Set a light's intensity on its `RoomLight`**, not on the three.js light, which `RoomManager` overwrites while fading.
- **`engine/lighting-model.ts` changes three.js's shaders**, to keep the hotel as dark as it was designed. If the console says it has changed after an upgrade, compare the corridor's brightness.
- **The maze has no lights or fog.** `moonlight.ts` adds both to its materials instead, because a real moon would shine through the hotel's roof and need its own shaders. Pass new maze models through `addMoonlight()`.
- **Statue room shadows are only redrawn on request.** Anything new that moves there has to call `redrawShadows()`.
- **Avoid transmission (real glass) materials.** One of them makes three.js draw the whole scene twice. The asset script strips it.
- **Don't merge the maze.** It was measured: one merged mesh is about 28% slower than 290 small ones, because nothing off screen can be skipped.
- **Missing files fail quietly in dev.** Vite answers unknown paths with `index.html` and status 200. Check the content type, not just the status. File names are case-sensitive on most hosts, even though they aren't on Windows.
- **Where room bounds overlap, the first room in `RoomManager` wins.** The corridor always comes first.
- **VR controller models come from a CDN**, through three.js's `XRControllerModelFactory`. They load only in VR, and the game works without them.

## Verifying a change

1. Run `pnpm format` and `pnpm build`.
2. Run `pnpm dev`, press START, and check the browser console. It should have no warnings or errors.
3. Try the part you changed.

`pnpm dev` adds shortcuts to the browser console (`src/game/debug.ts`):

```js
redrum.goTo("token-room")   // also: start, statue-room, statue-trigger, token-nook, token-trigger, maze, ending
redrum.solve("statue")      // or "tokens"
redrum.setLook("frosted")   // only the corridor's look
redrum.flicker()
redrum.reachable().has(25, 1.5)   // can the player walk there, with the doors as they are?
redrum.game                 // everything else
```

Press START first, because the story only begins then. Follow the order: solve the statue, go to `statue-trigger`, solve the tokens, go to `token-trigger`, then go to `ending` and walk forwards.
