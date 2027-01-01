# AGENTS.md

Guidance for coding agents working in this repository. See [README.md](README.md) for what the game is and how to play it.

## Stay close to the original

The game can grow, but it should not drift too far from the original. New work continues its core points, themes and look:

- **Core:** a short first-person escape in the browser. The player explores, solves puzzles by hand, and each solved puzzle opens the next door.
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
| `src/engine/` | Render loop, assets, sound, collision, holding the mouse, clicking, shader preparation | No |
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

### Mouse and cursor

`MouseLock` holds the mouse from START until the end. Moving it turns the player (`src/player/look.ts`, where `MOUSE_SPEED` is the sensitivity), and a click uses what is under the cursor in the middle of the view, up to `REACH` metres away (`src/engine/interaction.ts`). The cursor and the hint to click again after Escape are HTML in `index.html`. `src/styles.css` shows them by the classes of the canvas: `mouse-held`, `mouse-free`, `mouse-drag`, `over-target` and `no-cursor`. Where the browser refuses to hand over the mouse, such as in some embedded pages, the player drags to look and clicks at the pointer (`mouse.mustDrag`). The cursor is hidden in a blackout and whenever the player can't move.

### Collision

`CollisionWorld` works on a flat plan: the player is a circle, and obstacles are the outlines of the visible geometry between 0.3 and 1.75 m high. There is no navmesh to maintain. `collision.add(object)` takes an object's current shape, so call it after placing the object and updating its world matrix. Small meshes become solid blocks and large ones follow their triangles; `detail` overrides that. Leave out things to step over with `except`, and what is above a low opening with `maxHeight`. The token room does this for its nook, where the player ducks by themselves (`player.crouch`).

### Loading

`game.ts` lists the stages `start`, `token-room` and `maze`. The first loads behind the start and loading screens, the others in the background. The story waits for `whenReady(stage)` before it unlocks a door. A stage that fails logs an error and doesn't block the game.

Each stage ends with a warm-up that uploads its models and compiles its shaders, so that opening a door doesn't freeze the game.

### Assets

`public/models` and the images in `public/images` are generated. Edit the originals in `assets-src/`, then run `pnpm optimize` in `tools/`. To rebuild only some, name them: `pnpm optimize maze/maze.glb sky.png`. Without names it rebuilds everything, and deletes outputs whose original is gone. So never put a file straight into `public/models` or `public/images`. Per-model settings are at the top of `tools/optimize-assets.mjs`. The tools are a separate package so that working on the game doesn't require installing them.

The corridor's carpet is the pattern of the current look plus a pile without colour, `corridor/pile.png`, made by `tools/carpet-pile.mjs` and combined in `src/world/carpet.ts`. A new look only needs a flat pattern. The statue room's rug uses the same pile with smaller knots: `src/world/rug.ts` gives it its thickness, folds and wool, and `EDGES` there says where the rug is in its picture.

The corridor's walls and ceiling are flat pictures too. `src/world/plaster.ts` makes them paper and plaster, adds stains, and lays them along the whole corridor, mirrored at every join to hide the repeats. In the decayed and frosted looks, `patches` covers one side of each join with a calm part of the picture, or torn patches would appear in mirrored pairs. `COVERS` holds where those are, so check it after changing a picture. Their depth is in `corridor/relief`, which `tools/corridor-relief.mjs` works out from the pictures in `public/materials/corridor`. Run it again after changing one. `src/world/woodwork.ts` builds the cornice, and gives it and the baseboard the same wood, from `tools/woodwork.mjs`. `wood` in `corridor-looks.ts` sets its varnish, wear, dirt and ice. The doors have no decayed picture: `src/world/door-wood.ts` rots the normal one, as much as `rot` says. It also gives doors and frames their grain and uneven polish, and ice where `wood.frost` is set.

The console table and photos in the corridor come from `tools/corridor-furniture.py`. The model holds the whole arrangement three times, once per look, so that things can move and break: change `normal()`, `decayed()` or `frosted()` there, and `src/world/furniture.ts` shows the right one. Their wood is the baseboard's. `tools/corridor-photos.mjs` prints the photos, which were taken inside the game (`assets-src/photos-original`), and its `LOOKS` says which one is in which frame: the twins leave their portrait in the decayed look. Both scripts hold the same list of places in the picture.

The brass of the door plates, wall lamps and chandelier ages in `src/world/brass.ts`, with scratches and blotches from `corridor/brass-wear.png`, made by `tools/brass-wear.mjs`. `brass` in `corridor-looks.ts` sets how much patina and ice each look has. It treats materials whose name ends in `_brass`, and paint on them named `plate_…`.

The opening, loading and ending cards are one design in three states: HTML in `index.html`, styled in `src/styles.css`. The frosted hotel is made by `tools/cards.mjs` from `assets-src/images/hotel.png`.

The ice that grows over the view when the corridor freezes is `src/player/frost.ts`, with crystals from `frost.png`. `tools/frost.mjs` grows them in a small simulation and stores when the ice reaches each pixel. The picture is one edge of the view, and the shader uses it for all four. The corridor changes while the ice covers everything, so it has to be completely opaque at its fullest.

The statue is built by `tools/statue.py` in Blender, from the untouched pieces in `assets-src/statue-original`. Its clothes are new, creased by a cloth simulation. Change the script rather than `statue-*.glb`: the four pieces share one texture, and the script overwrites them. The chimney in the token room is built the same way, by `tools/chimney.py`. So are the statue room's woodwork, coffered ceiling, fireplace, curtains and furniture (`tools/statue-room.py`) and its dust sheets (`tools/dust-sheets.py`). The ceiling there is higher than the walls of `room.glb`, so that script also hangs the `wallpaper`, a sharper drawing of theirs, traced in `FLOWER` and `LATTICE`. `LEAKS` in it says which ceiling panels have water stains. The floor's depth and worn paths come from `tools/floor-relief.mjs`, which reads `floor.png`: run it again after changing that, and move `PATHS` in it if furniture moves. The room's knock and rustle come from `tools/statue-room-sounds.mjs`. The lamps come from `tools/lamps.py`: it builds the wall lamp, makes the statue room's chandelier from the same glass and brass, and smooths the untouched ceiling lamp in `assets-src/lamp-original`. The door plates come from `tools/door-plates.py`, which also draws their letters.

## Conventions

- Use `place()` from `engine/transform.ts` to position things. Rotations are in degrees.
- Animate with GSAP. It runs on the game clock.
- File names are kebab-case, assets included. Name an asset after what it is in the game (`token-1.glb`, not `brick1.glb`), and put what belongs to one room in a folder with that room's name. Names inside a model, such as `Door_M`, stay as they were made.
- Put static files in `public/` and refer to them from the root, such as `/models/lamp-wall.glb`.
- `assets.model()` returns a copy that shares geometry and materials with other copies. Clone a material before changing it.

## Common tasks

**Add a sound.** Add it to `src/game/sounds.ts`, then call `sounds.play(id)`, or `sounds.playAt(id, object)` for sound from a place. Set `lazy: true` if it isn't needed at the start, and call `sounds.preload(id)` ahead of time.

**Add a corridor look.** Add it to `CorridorLookName` and `CORRIDOR_LOOKS` in `corridor-looks.ts`. The types show what is missing. Load it in a stage with `corridor.loadLook()`.

**Add a room.**

1. Put its models in `assets-src/models` and run `pnpm optimize`.
2. Create a class in `src/world/` that extends `Room`. In `build()`, set `this.bounds` and add the walls and furniture to `collision`.
3. Add its door to `corridor.ts`, and its doorway to `DOORWAYS` there.
4. In `game.ts`, create the room, pass it to `RoomManager`, set its `door` and load it in a stage.
5. Add what happens there to `story.ts`, and its trigger zones and debug place to `places.ts`.
6. Check it with `redrum.reachable()` (see below).

**Add something to click.** Call `interaction.add(object, onClick)`. With a mouse it works on what is in the middle of the view, with touch on what is tapped.

**Add a lamp.** Use `Lamp.create(this, { type, look, position })`. Wall lamps have no light source, by design: a see-through patch on the wall behind them (`halo`) looks like their light. It ends just before the door frames, so keep a new wall lamp at least 0.42 m from a frame or corner. `addBulb()` makes the glass brightest in front of the bulb. `addShine()` lets it light the brass around it. For several bulbs in a circle, such as the chandelier's, set `ring`. The corridor's middle ceiling lamp is failing: `failing` in `corridor-looks.ts` sets how dim it is and how often it stutters in each look.

## Pitfalls

- **Every light costs time on every pixel**, even through walls. Add lights with `addLight()`, so that they are switched off with their room.
- **Shaders are built for an exact number of lights.** A combination that wasn't prepared freezes the game for up to half a second. `lightingViews()` in `room-manager.ts` works out all combinations that doors can cause. Don't add, remove or hide single lights during play; set their intensity to 0.
- **Set a light's intensity on its `RoomLight`**, not on the three.js light, which `RoomManager` overwrites while fading.
- **`engine/lighting-model.ts` changes three.js's shaders**, to keep the hotel as dark as it was designed. If the console says it has changed after an upgrade, compare the corridor's brightness.
- **Light stops at the corridor's walls**, except at the doorways. `engine/wall-light.ts` adds this to three.js's shaders, because most lamps cast no shadows. Add the doorway of a new room to `DOORWAYS` in `corridor.ts`, or its light won't get through or will leak. Furniture doesn't block lamps.
- **The maze has no lights or fog.** `moonlight.ts` adds both to its materials instead, because a real moon would shine through the hotel's roof and need its own shaders. Pass new maze models through `addMoonlight()`.
- **Statue room shadows are only redrawn on request.** They come from the fire. Anything new that moves there has to call `redrawShadows()`.
- **The lights fail together.** `room.lamps` is what the story switches off and makes flicker. Add any other light there too, wrapped in a `Glow`, or it stays on during the blackout. The light that reaches everywhere (`ambient`) is one of them, in `game.ts`. The blackout has to be completely black, apart from candles and the glowing writing, because the corridor changes in it.
- **The twins have a light of their own**, in `src/world/twins.ts`, because their lamp leaves their faces black. It fails with the lamp. For the ending, `corridor.moveTwinsOutside()` lights them by the maze's moon instead. The same file makes their skin pale, dulls their hair and shoes, and puts a shadow under their feet. Their picture is repaired by `tools/twins-paint.mjs`, from the untouched model in `assets-src/twins-original`: it had skin on the hair and hair on the skin. Change the script rather than `twins.glb`.
- **The twins wait until the player faces them**, in `decay()`, and breathe behind them until that happens (`twins-breathing.wav`, made by `tools/twins-breathing.mjs`). The corridor stays dark and normal until then, or for `TWINS_PATIENCE` seconds at most. They only appear some metres from the player, and vanish at once when the player comes near.
- **The statue room's scares wait until the player looks away.** Each correct piece sets one off, in `answer()`. They must never turn a piece of the statue, not even afterwards: the collar belongs to the head, so the puzzle would look unsolved.
- **Avoid transmission (real glass) materials.** One of them makes three.js draw the whole scene twice. The asset script strips it.
- **Don't merge the maze.** It was measured: one merged mesh is about 28% slower than 290 small ones, because nothing off screen can be skipped.
- **Missing files fail quietly in dev.** Vite answers unknown paths with `index.html` and status 200. Check the content type, not just the status. File names are case-sensitive on most hosts, even though they aren't on Windows.
- **Where room bounds overlap, the first room in `RoomManager` wins.** The corridor always comes first.
- **The mouse only controls the game while it is held** (`engine/mouse-lock.ts`), so check `mouse.active` before reacting to it. Browsers only hand it over directly after a click, before going full screen, and refuse for about a second after Escape. Release it before showing anything to click.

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
