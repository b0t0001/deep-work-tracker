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

## Nods to famous works (approved 12/03/2026)

The user: *"because we're doing DEEP WORK, i think it would be awesome if every art style is a
nod to some sort of famous piece of work"*. A nod is in style and composition, never a copy of
the work. Where a nod is named here it **overrides the style column above**; the scene's data
encoding is unchanged.

| Slide id | Nod | How it shows |
| --- | --- | --- |
| `hours` | Van Gogh, *The Starry Night* | as the year's stars pop in, faint swirling brushstroke currents curl through the sphere |
| `first` | Whistler, *Nocturne in Black and Gold: The Falling Rocket* | after the drone shot, the wide view settles into its smoky near-black and gold drift |
| `month` | the Aztec Sun Stone | a massive carved stone disc in the dark, its ring cut into 12 month segments, each carved deeper and glowing hotter (molten gold in the grooves) by its hours; it grinds round and locks with the biggest month at the top, which flares. Replaces the twelve-month chart |
| `week` | the Voyager Golden Record | a spinning gold disc of 52 grooves from the outer edge (January) inward, as a record plays, each glowing by its week's hours; the tonearm swings across and drops onto the biggest week, which lights up. Replaces the bars and sliding marker. The user: *"that's fucking awesome"* |
| `projects` | *Metropolis* (Lang, 1927) | Art Deco towers, searchlights, a monochrome-gold palette |
| `bigday` | Dalí, *The Persistence of Memory* | the dial droops and melts over an edge while the session arcs rise off it |
| `weekday` | Constable, *Stonehenge* | a storm-lit watercolour sky behind the stones, a double rainbow over the winner |
| `peak` | Monet, *Impression, Sunrise* | loose painterly strokes, an orange sun over the peak |
| `course` | *Along the River During the Qingming Festival* | the course pages unroll as an ink handscroll |
| `transitions/ink` | Hokusai, *The Great Wave* | a wave of ink crashes across the screen and recedes onto the next slide |
| `equivalent` | Hopper, *Office at Night* | Hopper's flat greens and yellow window light as the tower's windows switch on |
| `vslast` | Joy Division, *Unknown Pleasures* (the pulsar plot) | the ranges become the stacked white-line ridgeline, one line per week of hours |
| `closing` | Eames, *Powers of Ten* | the pull-out goes in steps of ten, each labelled with its scale |
| `transitions/warp` | *2001*'s Stargate | the streaks take on its slit-scan colour bands |

The user approved these unchanged: the hourglass (LiDAR, itself a nod to Hourglass), the
dominoes, the favourite-timer ring, the Matrix words and the heatmap flyby. *"new and old. i
like that."*: the Sun Stone and the Voyager record are a pair of famous discs.

## House style (approved 12/03/2026)

The user: *"make sure that the things are cohesive though. even though it is different art styles
it shouldn't look like an amalgamation of random shit"*. The styles vary; the frame does not. The
values live in `src/renderer/src/components/wrapped/look.ts`, which every scene imports.

1. **One thread of gold.**
   - The element the headline is about is lit in `HERO_GOLD` (or `HERO_GLOW` if it emits),
     and nothing else in any scene uses it.
   - In practice: January's segment on the Sun Stone, the biggest week's groove on the
     Voyager record, the tallest tower, the winning pillar, the window that completes the
     count.
2. **One camera.** Every scene uses `LENS` and settles to `DRIFT` after any intro, fogging into
   `HAZE`, so they feel shot by the same drone. The warp flight is that camera flying on.
3. **One finish.** The host applies `FINISH` (grain, vignette, soft glow) over every scene and
   transition. Scenes add no grain, vignette or bloom of their own.
4. **The spectrum is accent, never ground.** Inside a scene, spectrum colours only touch
   details.
5. **One text frame**, owned by the host.

Rejected: forcing every scene into one style (all ink, or all LiDAR). It is safer, but it
throws away the nods the user chose.
