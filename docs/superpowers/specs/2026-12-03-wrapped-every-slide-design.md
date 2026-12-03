# Wrapped: a 3D scene behind every slide, and warp-flight transitions

Approved by the user on 12/03/2026. It extends the sky/week, unit-scenes and fireworks designs.

## Why

*"i just want really cool 3D animations for the transition for each slide, and then more
innovative animations/art styles for the actual visuals... i don't really want to go over EVERY
slide manually"*. So the user handed the per-slide ideas to me and approved this set. Each
scene draws the slide's **real figures**, not decoration, in an art style of its own.

The user also said: *"take some inspiration from like east asian like ink drawings or something
i think that would be a mad tuff transition somewhere"*. So **one transition is an ink wash**,
and the top-course slide is drawn in ink.

## Transitions: warp flight (picked)

- On Next, the camera surges forward through the current scene into a streak of light and
  arrives at the next one. Direction and colour vary per slide.
- Each scene names the transition that brings you to it (`transitionIn`); the default is `warp`.
- **The ink-wash transition**:
  - the current scene bleeds into black ink on rice paper;
  - a brush stroke sweeps across, revealing the next scene.

  It is used where it fits best, at least arriving at the top-course slide.
- **Rejected: one continuous world** with the drone flying between stations. It is more
  cinematic, but no scene could be built on its own, so it could not be parallelised and would
  take far longer.
- **Back** plays the transition in reverse.
- **Reduced motion:** a plain cut.

## The scenes

| Slide id | Scene | Style |
| --- | --- | --- |
| `hours` | the constellation in Sphere mode, last year's stars dim, this year's popping in | Galaxy (designed) |
| `first` | fireworks with the drone-shot intro | (designed) |
| `projects` | a skyline: one tower per project, as tall as its hours; a drone flies down the avenue and lands on the tallest | glassy night city |
| `newprojects` | the heatmap drone flyby the user sent the artist | (artist) |
| `month` | the twelve-month chart | (artist) |
| `week` | 52 weekly bars and the marker sliding to the biggest | (designed) |
| `bigday` | a 24-hour dial standing in space, each of that day's sessions an arc rising off it at its hour and length; the camera orbits. Imported days have no clock times, so arcs are laid end to end and the scene says nothing about times | neon |
| `longest` | a giant hourglass pouring one grain per minute worked | LiDAR dots |
| `streak` | one domino per day of the streak, toppling in a chain, with the camera riding along | warm, physical |
| `weekday` | 7 light pillars in a ring, each as tall as that weekday's (flexible) hours; the winner flares | Stonehenge at dusk |
| `peak` | a sky moving through a day, the sun parked over the peak hours; the light at each hour follows app-timed hours | painterly gradient |
| `output` | per-unit scenes | (designed) |
| `course` | a stack of pages per course, heights by hours, pages flipping | ink sketch |
| `timer` | the app's own ring dial in chrome, sweeping out the favourite length | reflective metal |
| `equivalent` | a night office tower, its windows lighting one per eight-hour workday | city at night |
| `vslast` | two wireframe mountain ranges of daily hours, last year then this year; fly over last year, then climb this year's | synthwave grid |
| `closing` | back to the constellation, pulling far out until the whole year is one galaxy | Galaxy |

## Rules every scene keeps

- The contract is `src/renderer/src/components/wrapped/scene.ts`:
  - one file per scene in `wrapped/scenes/<slide id>.ts` and per transition in
    `wrapped/transitions/<name>.ts`;
  - each module default-exports a factory and is found by file name, with no shared registry;
  - **Do not edit another agent's files, and do not edit `scene.ts`.** Propose changes to it
    instead.
- **Figures come from `rows`** through pure helpers in `src/shared/wrappedScenes/<id>.ts`,
  checked by hand-computed fixtures in a `scripts/wrapped-scenes-<group>-check.ts`. The insight
  rules hold:
  - flexible-only for patterns of *when*;
  - app-timed only for clock times;
  - rates never compared across units.
- **Text stays readable:**
  - keep the busy part out of `textBox`;
  - text holds 4.5:1 against what is behind it;
  - use spectrum colours from `palette`.
- **Motion and visibility:** `still()` is the reduced-motion picture, and nothing draws while
  the window is hidden.
- **Cost:**
  - capped geometry and few draw calls;
  - dispose everything;
  - a frame under ~2 ms CPU at 1900 px on this machine;
  - no new dependencies; three.js only.
- **Testing:** build and check each scene in a throwaway standalone page (not committed), then
  photograph it through the real Wrapped once the host lands, under `--reduced-motion` for the
  still frames.

## Who builds what

- **Artist:**
  - the host in `Wrapped.tsx` (renderer, render targets, loading scenes and transitions,
    intro/skip, reduced motion);
  - the spectrum palette, the charts, `hours`, `week`, `month`, `newprojects`, and
    `output.ts` (the fallback).
- **Scenes A:** `output-word`, `output-question`, `output-problem`, `output-slide`,
  `output-page`, `output-component`, and `first`.
- **Scenes B:** `projects`, `bigday`, `longest`, `streak`.
- **Scenes C:** `weekday`, `peak`, `course`, `timer`, and `transitions/ink.ts`.
- **Scenes D:** `equivalent`, `vslast`, `closing`, and `transitions/warp.ts`.
