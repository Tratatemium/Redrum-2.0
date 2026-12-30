# Redrum 2.0

**REDRUM: Escape from Overlook Hotel** is a short first-person horror escape game that runs in the browser, on a normal screen or in a VR headset (WebXR). It is built with [A-Frame](https://aframe.io/) and [Vite](https://vite.dev/).

This repository started as a copy of [Tratatemium/redrum](https://github.com/Tratatemium/redrum), with its full commit history.

## The game

You wake up in a hotel corridor with three doors. Two are locked, marked by a red lamp. Solve the puzzle behind each open door to unlock the next one. The hotel changes as you go.

<details>
<summary>Full walkthrough (spoilers)</summary>

1. **Room 2, first door on the right.** Click the head, torso and legs of the statue until all the pieces line up. Each click turns a piece by 45°. This unlocks door 2.
2. **Back in the corridor.** The lights fail, the twins appear, and the corridor decays.
3. **Room 1, door on the left.** Three stone tokens lie on the table. Click to turn them, 20° at a time, until they match the stones placed around the rooms. From the starting position that takes 5, 3 and 2 clicks for tokens 1, 2 and 3. This unlocks door 3.
4. **Back in the corridor.** The screen whites out and the corridor freezes over.
5. **The maze, door at the far end.** Find the way through the snow to reach the ending.

</details>

### Controls

| Action | Keyboard and mouse |
| --- | --- |
| Move | <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or arrow keys |
| Move faster | Hold left <kbd>Shift</kbd> |
| Look around | Drag with the mouse |
| Open doors, turn puzzle pieces | Click |

In VR, both controllers have a laser pointer for interacting with objects. Movement uses the `movement-controls` component from aframe-extras, which also accepts gamepad, trackpad and touch input.

The game has sound, and headphones suit it well.

## Getting started

You need [Node.js](https://nodejs.org/) 20.19+ or 22.12+ and [pnpm](https://pnpm.io/).

```bash
pnpm install
pnpm dev
```

Then open the address Vite prints, usually <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Build for production into `dist/` |
| `pnpm preview` | Serve the production build locally |

A production build is about 35 MB. The original models in `assets-src/` add about 110 MB to the repository but are not shipped. After changing one, run `pnpm install` and `pnpm optimize` in `tools/` to rebuild the files the game uses.

To play in a headset, serve the game over HTTPS. Browsers only allow WebXR on secure pages, and `localhost` only counts as secure on the computer running the server.

## Project structure

```text
index.html          Scene: assets, player, room positions, start and end screens
audio.html          Sound manager entity
rooms/              One HTML file per area, included into index.html
  corridor.html     Hub: doors, lamps, triggers, twins
  room-1.html       Token puzzle
  room-2.html       Statue puzzle
  maze.html         Maze, hotel exterior, snow, ending trigger
src/
  main.js           Imports A-Frame and every component
  components/       A-Frame components, grouped by area
  utils/            Helpers for corridor, door and lamp components
public/             Models, textures, images and audio, served as they are
assets-src/         Original models and images, before optimisation
tools/              Script that builds public/models from assets-src
styles.css          Start and end screens
```

For how the pieces communicate, conventions and common pitfalls, see [AGENTS.md](AGENTS.md). It is written for coding agents but is just as useful to people.

## Tech stack

- [A-Frame](https://aframe.io/) 1.7: 3D and WebXR framework, on top of three.js
- [aframe-extras](https://github.com/c-frame/aframe-extras): movement, navigation mesh and model animation
- [GSAP](https://gsap.com/): animation
- [Vite](https://vite.dev/) 8: dev server and build
- [vite-plugin-html-include](https://github.com/Tilty-io/vite-plugin-html-include): `<include>` tags for the room files

## Credits

Redrum was made by Vladislav Zhuravskii, vickhoff and bohlini.
