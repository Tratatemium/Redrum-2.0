# Redrum 2.0

**REDRUM: Escape from Overlook Hotel** is a short first-person horror escape game that runs in the browser, on a normal screen or in a VR headset (WebXR). It is built with [three.js](https://threejs.org/), TypeScript and [Vite](https://vite.dev/).

This repository started as a copy of [Tratatemium/redrum](https://github.com/Tratatemium/redrum), with its full commit history.

## The game

You wake up in a hotel corridor with three doors. Two are locked, marked by a red lamp. Solve the puzzle behind each open door to unlock the next one. The hotel changes as you go.

<details>
<summary>Full walkthrough (spoilers)</summary>

1. **Statue room, first door on the right.** Click the head, torso and legs of the statue until all the pieces line up. Each click turns a piece by 45°. This unlocks the second door.
2. **Back in the corridor.** The lights fail, the twins appear, and the corridor decays.
3. **Token room, door on the left.** Three stone tokens lie on the table. Click to turn them, 20° at a time, until they match the stones placed around the rooms. One stone is in the nook behind the low opening, where you duck automatically. From the starting position that takes 5, 3 and 2 clicks for tokens 1, 2 and 3. This unlocks the last door.
4. **Back in the corridor.** The screen whites out and the corridor freezes over.
5. **The maze, door at the far end.** Find the way through the snow to reach the ending.

</details>

### Controls

| Action | Keyboard and mouse | Touch | VR |
| --- | --- | --- | --- |
| Move | <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or arrow keys | Hold one finger (two to go back) | Left stick, or real steps |
| Move faster | Hold left <kbd>Shift</kbd> | | |
| Look around | Drag | Drag, or tilt the phone | Your head, or the right stick |
| Open doors, turn puzzle pieces | Click | Tap | Point the laser, press the trigger |

A gamepad also works for moving and looking around.

The game has sound, and headphones suit it well.

## Getting started

You need [Node.js](https://nodejs.org/) 22.13+ and [pnpm](https://pnpm.io/) 11.

```bash
pnpm install
pnpm dev
```

Then open the address Vite prints, usually <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Check types and build for production into `dist/` |
| `pnpm typecheck` | Only check types |
| `pnpm format` | Format the code with Prettier |
| `pnpm preview` | Serve the production build locally |

A production build is about 38 MB. The original models and images in `assets-src/` add about 145 MB to the repository but are not shipped. After changing one, run `pnpm install` and `pnpm optimize` in `tools/` to rebuild the files the game uses.

To play in a headset, serve the game over HTTPS. Browsers only allow WebXR on secure pages, and `localhost` only counts as secure on the computer running the server.

## Project structure

```text
index.html          Canvas, and the opening, loading and ending cards
src/
  main.ts           Starts the game
  engine/           Rendering, loading, sound, collision, clicking, VR
  player/           Looking, walking, the overlay for fades
  world/            The rooms and what is in them: doors, lamps, fire, snow
  game/             The story from start to end, trigger zones, sound list
  ui/               Connects the cards to the game
public/             Models, textures, images and audio, served as they are
assets-src/         Original models and images, before optimisation
tools/              Scripts that make models, pictures and sounds, and optimise them
```

For how the pieces communicate, conventions and common pitfalls, see [AGENTS.md](AGENTS.md). It is written for coding agents but is just as useful to people.

## Tech stack

- [three.js](https://threejs.org/): 3D graphics and WebXR
- [TypeScript](https://www.typescriptlang.org/): the whole game, in strict mode
- [GSAP](https://gsap.com/): animation
- [Vite](https://vite.dev/) 8: dev server and build

## Credits

Redrum was made by [Julia Bohlin](https://github.com/bohlini), [Vladislav Zhuravskii](https://github.com/Tratatemium) and [David Vickhoff](https://github.com/vickhoff).
