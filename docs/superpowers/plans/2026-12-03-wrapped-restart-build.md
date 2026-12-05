# Wrapped Restart: Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild every Wrapped slide's scene to the approved look: six from the motion
prototypes, eight from the style frames, on palette C, with the host's darkening layers removed.

**Architecture:** The engine stays: `Stage.tsx` with one WebGL renderer, scene modules found by file
name (`wrapped/scenes/<slide id>.ts`), lazy loading, the warp flash between slides, and Back
replaying it. Task 1 replaces the accent-free spectrum with palette C and a per-slide look table,
and strips the plate, arcs, wash, grain and text shadows. Tasks 2-15 each replace one scene file,
porting a prototype page or building to a frame. Each task owns one scene file and, where it needs
data, one pure helper in `src/shared/wrappedScenes/` with a check script. Task 16 deletes what
nothing uses any more. Task 17 checks the whole story in the preview.

**Tech Stack:** Electron, React, TypeScript strict, three.js 0.187 (already a dependency), esbuild
check scripts (`npx esbuild <script> --bundle --platform=node --format=esm --outfile=<tmp>/x.mjs`
then `node <tmp>/x.mjs`). No test runner exists; do not add one.

**Spec:** `docs/superpowers/specs/2026-12-03-wrapped-style-frames-design.md`. Read the whole
spec, especially "Rules every frame must meet" and "Settled in the motion prototypes". Each
scene's look reference is named in its task, and it wins over any prose that disagrees.

## Global Constraints

- Palette C only: night `#0b0c10`, paper `#f3efe6`, ink `#16181c`, light `#f2f4f7`, pink
  `#ff3d8b`, orange `#ff8a1f`, yellow `#ffd23f`, cyan `#2ec5ff`, cobalt `#1f4fd1`. Tints, shades,
  mixes and additive white-hot cores are fine; other colours are not. Read them from
  `@shared/wrappedPalette`, never redeclared in a scene.
- Wrapped ignores the Settings accent.
- No plate, scrim, veil, `calm()` or text shadow behind the text. Where a scene must protect
  contrast, it dims or caps its own light only in a tight soft margin around each text line.
- The text holds 4.5:1 against what is actually behind it, on every slide except `equivalent`,
  where the user lifted the rule.
- Visuals take most of the screen; no wide empty or faded band beside the text.
- Light is dots or strands, never flat smooth patches standing in for detail.
- Nothing that needs explaining to land.
- About 4 ms of CPU a frame per scene at most; never lower the resolution to fit;
  devicePixelRatio is capped at 1.5 by the Stage.
- `prefers-reduced-motion`: `still()` draws one representative frame; nothing animates.
- No new npm dependencies. TypeScript strict, no `any` without a justifying comment.
- Type is unchanged: Archivo and the current `main.css` sizes and positions.
- Dates displayed MM/DD/YYYY; American spelling in comments and copy.

## Review Focus

1. **A year with less data than 2026**: few sessions, no streak, a unit other than words. Every
   scene must draw something sensible from what `buildWrapped` gives it and never throw. Each task
   that has a helper checks an empty and a tiny input.
2. **Back, then forward again**: a scene is disposed and rebuilt each time. After 20 trips through
   all 14 slides, the live geometry count and JS heap are back where they started (Task 17).
3. **Resize mid-scene**, including fullscreen: `resize()` keeps the composition and the text
   margin rule. Task 17 captures at 1150x700 and 1900x1000.
4. **Reduced motion**: every scene's `still()` shows the scene's finished state (sand drained,
   stain spread, orb complete), not its first frame.
5. **Leaving a slide during its intro**, the click that skips it: `skipIntro()` lands on the
   post-intro state with no pop, including for the hourglass flip cycle and the ink spread.

---

### Task 1: Palette C, the look table, and a host with nothing behind the text

**Files:**
- Modify: `src/shared/wrappedPalette.ts` (replace contents)
- Modify: `src/renderer/src/components/wrapped/scene.ts` (`ScenePalette`, `SceneModule`)
- Modify: `src/renderer/src/components/wrapped/Stage.tsx` (`has-paper` from the look table)
- Modify: `src/renderer/src/components/Wrapped.tsx` (palette, markup)
- Modify: `src/renderer/src/assets/main.css` (Wrapped section)
- Create: `scripts/wrapped-palette-check.ts`

**Interfaces:**
- Produces, in `@shared/wrappedPalette`:
  - `PALETTE: { night, paper, ink, light, pink, orange, yellow, cyan, cobalt }` (strings, the hex
    above).
  - `type Ground = 'night' | 'paper'`
  - `SLIDE_LOOK: Record<string, { ground: Ground; headline: keyof typeof PALETTE }>`
  - `slideLook(id: string): { ground: Ground; background: string; headline: string; text: string }`
    returning the ground hex, the headline hex, and `light` on night or `ink` on paper. An unknown
    id gets night with yellow.
- Produces, in `scene.ts`: `ScenePalette` becomes `{ ground: Ground; background: string; headline:
  string; text: string; hues: typeof PALETTE }`. `SceneModule.paper` is removed; the ground comes
  from `SLIDE_LOOK`.

`SLIDE_LOOK` values (from `frames.md` with the prototype changes):

| id | ground | headline |
| --- | --- | --- |
| hours | night | yellow |
| first | night | pink |
| projects | paper | cobalt |
| newprojects | night | orange |
| month | paper | cobalt |
| week | night | cyan |
| bigday | paper | cobalt |
| streak | night | orange |
| peak | night | yellow |
| output | night | cyan |
| course | paper | ink |
| timer | night | yellow |
| equivalent | night | orange |
| closing | night | pink |

- [ ] **Step 1: Write the failing check** `scripts/wrapped-palette-check.ts`. It asserts, with a
  WCAG relative-luminance contrast function written in the check:
  - every `SLIDE_LOOK` entry's headline hex against its ground hex is at least 4.5;
  - `slideLook(id).text` against its ground is at least 4.5, for every id;
  - `slideLook('nope')` is night with yellow;
  - every id `buildWrapped` can emit has an entry. Take the ids from `src/shared/wrapped.ts`;
    there are 14 in 2026 and the list must include all of them.
  It exits 1 on any failure and prints `n/n passed`.
- [ ] **Step 2: Run it; expect a failure** because `SLIDE_LOOK` is not exported.
- [ ] **Step 3: Rewrite `wrappedPalette.ts`.** Export `PALETTE`, `SLIDE_LOOK` and `slideLook`, with
  a header comment saying why: palette C, fixed, not the accent, and the user quote *"Yes, fixed
  palette"*. Delete `SPECTRUM`, `GROUND` and `slideColours`.
- [ ] **Step 4: Run the check; expect PASS.**
- [ ] **Step 5: Change the host to the new palette.**
  - In `Wrapped.tsx`, build the palette from `slideLook(slide.id)`. Set the `.wrapped` root's
    background to the ground, `color` to `text`, and the headline colour to `headline`.
  - Remove the `wrapped__arc` ×3, `wrapped__wash`, `wrapped__plate` and `wrapped__grain` spans.
  - Remove the `slide.rows` list and the `SlideChartView` block from the text column. The approved
    frames carry that data in the art, and the user approved them without either. Leave
    `WrappedCharts.tsx` in place; Task 16 deletes it if nothing imports it.
  - In `Stage.tsx`, toggle `has-paper` from `slideLook(slide.id).ground === 'paper'` instead of
    `module?.paper`.
- [ ] **Step 6: Clean up `main.css`.**
  - Delete the rules for `.wrapped__plate`, `.wrapped__arc*`, `.wrapped__wash` and
    `.wrapped__grain`, and every `text-shadow` under `.wrapped`, the `.has-paper` one included.
  - Make the chrome follow the text colour: progress bars, Back/Next, the count and Close use
    `currentColor` at their existing opacities, so on paper they are ink and on night they are
    light.
  - Keep the type sizes.
- [ ] **Step 7: Verify:** `npm run typecheck` and `npm run lint` pass. The old scenes still
  compile; anything that read `palette.spectrum` reads `palette.hues` instead (a mechanical rename
  so the build stays green until each scene is replaced).
- [ ] **Step 8: Commit** with the message `Wrapped: palette C and a host with nothing behind the
  text`.

### Tasks 2-7: the six prototype scenes

Shared rules for these six:
- Port the prototype page's scene code into `scenes/<id>.ts` as a `SceneFactory`, using the
  host's `ctx.renderer`. Never create a second WebGL context.
- Take sizes from `ctx.width`/`ctx.height`, colours from `ctx.palette`, and the text area from
  `ctx.textBox`.
- Replace the prototype's fixed numbers with figures from `ctx.slide` and `ctx.rows`.
- Keep its look and motion **exactly**, judged against its `-t1/-t2/-t3` captures in
  `notes/wrapped-frames/proto/`.
- `frame(t)` is driven by the host's clock. `introMs` and `skipIntro()` mark the end of the
  prototype's intro.
- `dispose()` frees every geometry, material, texture and render target the scene made.
- Delete the prototype's own `R`/`?t=`/measure scaffolding.

Each of these tasks ends with the same steps (**V**):
- (V1) `npm run typecheck` and `npm run lint` pass.
- (V2) Close any running preview **before** building: a rebuild under a running preview renames
  chunks and breaks lazy imports. Then run `npm run build` and `npm run preview --
  --remote-debugging-port=9333`.
- (V3) Over CDP, capture the slide at the prototype's three moments to
  `notes/wrapped-frames/build/<NN>-<id>-t1.png` (and t2, t3). Steps to reach it:
  1. open the dashboard with
     `Object.values(window.api).find(g => g && g.openDashboard).openDashboard()`;
  2. click Analytics, then `.wrapped-card`;
  3. press ArrowRight to the slide;
  4. capture with `Page.captureScreenshot`.
- (V4) Look at each capture beside the prototype's. Any visible difference in look or motion is a
  failure.
- (V5) Close the preview with CloseMainWindow, never force-kill it. Then commit the scene and its
  helper and check together.

### Task 2: `hours`, the dots-only galaxy

**Files:** Create `src/shared/wrappedScenes/galaxy.ts` and `scripts/wrapped-galaxy-check.ts`. Replace
`src/renderer/src/components/wrapped/scenes/hours.ts`.
**Reference:** `notes/wrapped-frames/proto/01-hours.html` (the many-armed final pass).
**Interfaces:** Produces `sessionOrder(rows: readonly SessionRow[]): number[]`, which gives each
counted session of the year its pop-in time as a fraction 0..1 of the intro. It is ordered by
`date` and then by `startMin` when present. Rows with `runningS <= 0` are left out. The array is
the same length as the counted rows.
- [ ] Check (write first, watch it fail): three rows on 01-02, 01-01 (startMin 600), and 01-01
  (startMin 60) give `[1, 0.5, 0]` in input order. `[]` gives `[]`. A zero-length row is
  excluded.
- [ ] Implement `sessionOrder`, then run the check and expect a pass.
- [ ] Port the scene. The 717 pop-ins come from `sessionOrder(ctx.rows)`, replacing the
  prototype's synthetic dates.
- [ ] V1-V5.

### Task 3: `bigday`, black ink on rough paper

**Files:** Replace `scenes/bigday.ts`. **Reference:** `proto/07-bigday.html`.
- [ ] Port the scene. Keep the self-calibration at load that holds the stain at 15/24 of the
  drawing area. On `resize()`, re-run the calibration for the new size. `still()` shows the
  spread stain.
- [ ] In V3, also log the measured stain area at 1150x700 and 1900x1000. Both must be within
  0.005 of 0.625.
- [ ] V1-V5.

### Task 4: `streak`, steel wool

**Files:** Create `src/shared/wrappedScenes/streak.ts` and `scripts/wrapped-streak-check.ts`. Create
`scenes/streak.ts`. **Reference:** `proto/08-streak.html`.
**Interfaces:** Produces `streakDays(chart: SlideChart | undefined): number[]`, the hours of each day
in the chart's `run`, in date order, read from `chart.days`. A day in the run with no entry gives 0.
It returns `[]` when the chart is not a calendar or has no `run`.
- [ ] Check first: a calendar with a run of 01-01..01-03 and days `[['2026-01-01',2],
  ['2026-01-03',5]]` gives `[2,0,5]`. A bars chart gives `[]`, and so does `undefined`.
- [ ] Implement it and run the check.
- [ ] Port the scene. There is one loop per entry of `streakDays(ctx.slide.chart)`, its
  brightness and sparks from that day's hours. Keep the long-exposure accumulation target: it is
  disposed in `dispose()` and reallocated in `resize()`.
- [ ] V1-V5.

### Task 5: `output`, endless 3D word rain

**Files:** Replace `scenes/output.ts`. Delete `scenes/output-{word,question,slide,component,page,problem}.ts`.
**Reference:** `proto/10-output.html`.
- [ ] Port the scene. The words come from `unitOutput(ctx.rows, ctx.slide.unitKey ?? '').tasks`:
  task names split into words, lowercased, with duplicates kept so frequent words fall more
  often. If there are fewer than 20 words, top them up from the slide's caption words. The
  per-line dimming pass reads `ctx.textBox` and the text colour, not fixed pixel boxes.
- [ ] Check that one scene serves every unit: `loadScene` falls back to `output` when
  `output-<unit>` is missing (`scene.ts`, unchanged).
- [ ] V1-V5.

### Task 6: `timer`, the LiDAR hourglass that flips

**Files:** Create `scenes/timer.ts`. **Reference:** `proto/12-timer.html`.
- [ ] Port the scene. It has no data input: the headline names the timer, and the sand always
  fully drains. Cache the replayed flip state (the prototype's `shortcut:` comment). `still()`
  shows the first drain finished.
- [ ] V1-V5, with t3 taken mid-way through the second drain. Check the sand against the glass
  outline.

### Task 7: `equivalent`, the endless tesseract

**Files:** Create `scenes/equivalent.ts`. **Reference:** `proto/13-equivalent.html`.
- [ ] Port the scene. It has no data input, and the text-contrast rule does not apply (spec).
  Keep the deterministic path, so the same `t` gives the same frame.
- [ ] V1-V5. Also record frame CPU, median and p95, over 5 s with `--live`. This is the heaviest
  scene, so if p95 is over 4 ms, cut bare strands in the calm zones first.

### Tasks 8-15: the eight frame scenes

There is no prototype for these, only a still frame and a motion note. Each scene is built to:
- `notes/wrapped-frames/<NN>-<id>.png`;
- its section in `notes/wrapped-frames/frames.md` (style, reference, motion);
- the frame's canvas source in `notes/wrapped-frames/source/art/<id>.js`, which holds the
  composition and the colours used.

The frames predate two rules the user set later, and both apply here:
- **visuals take most of the screen;**
- **light is dots or strands, never flat patches.**

So where a frame leaves a wide empty band beside the text, or fills an area with a smooth wash,
the build widens the art and draws that area as dots, strokes or particles. Everything else
matches the frame.

Charts: where a frame draws the slide's chart data as art, the scene draws it from
`ctx.slide.chart`/`ctx.slide.rows`:
- month: the columns;
- week: the waveform;
- projects: the pills;
- newprojects: the lanterns sized by hours.

It draws them crisp at the renderer's resolution, never a stretched raster, and any text label is
real geometry or an HTML overlay.

For each task:
- Read the referenced photos in `notes/wrapped-frames/refs/` before building.
- Then build the scene on the shared rules from Tasks 2-7.
- Finish with V1-V5, capturing t1 (mid-intro) and t3 (the hold) and comparing them with the
  frame.

| Task | id | Frame | Data it draws | Replaces |
| --- | --- | --- | --- | --- |
| 8 | first | 02, fireworks over water | none | `scenes/first.ts` |
| 9 | projects | 03, two-drum risograph pills | `slide.rows` (five projects, share) | `scenes/projects.ts` |
| 10 | newprojects | 04, sky lanterns | `slide.chart` grid rows (one lantern per row, size by hours) | `scenes/newprojects.ts` |
| 11 | month | 05, Swiss grid poster | `slide.chart` bars (12, peak) | new `scenes/month.ts` |
| 12 | week | 06, waveform with playhead | `slide.chart` bars (52, peak) | `scenes/week.ts` |
| 13 | peak | 09, moonrise over water | none (the headline names the hours) | `scenes/peak.ts` |
| 14 | course | 11, 山水 on paper | none | `scenes/course.ts` (keep `transitionIn = 'ink'`) |
| 15 | closing | 14, aurora over a ridge | none | `scenes/closing.ts` |

- [ ] Task 8: build `first`. Shells rise and burst one at a time about 1.5 s apart, in all five
  hues, with drooping streaks and reflections in the water. They are particles, not sprites of
  smoke.
- [ ] Task 9: build `projects`. Pink halftone dots overprinting cobalt, with dot-screen halftone
  made of real dots, on paper.
- [ ] Task 10: build `newprojects`. The lanterns are lit paper; the haze is particles.
- [ ] Task 11: build `month`. The twelve columns come from the bars and the peak is pink; the
  sun is a halftone dot field.
- [ ] Task 12: build `week`. The waveform comes from 52 bars, and the playhead parks on the peak.
- [ ] Task 13: build `peak`. The moon's glade is flecks that flicker independently.
- [ ] Task 14: build `course`. The ink and mist are brush texture and particles, not flat fills;
  it is on paper.
- [ ] Task 15: build `closing`. The aurora curtains are rayed strands.

### Task 16: Delete what nothing uses

**Files:** `wrapped/sceneKitA.ts`, `kitB.ts`, `kitC.ts`, `look.ts`, `houseCamera.ts`,
`src/shared/wrappedScenes/{bigday,flyby,projects,course,peak}.ts`, `scripts/wrapped-scenes-{a,b,c,d}-check.ts`,
`components/WrappedCharts.tsx` and its `.wch*` CSS.
- [ ] For each file, `git grep` its exports. Delete the file if nothing outside the deletion set
  imports it. Delete a check script whose only subjects are deleted.
- [ ] Run `npm run typecheck`, `npm run lint` and `npm run build`. Run `wrapped-check` (88/88),
  `wrapped-palette-check`, `wrapped-galaxy-check` and `wrapped-streak-check`; all must pass.
- [ ] Commit with the message `Wrapped: remove the old scene kits and charts`.

### Task 17: The whole story in the preview

**Files:** Create `scripts/wrapped-story-check.ts`. This is a CDP driver against the preview, in the
style of `scripts/shoot.ts` probes.
- [ ] The driver opens Wrapped and steps through all 14 slides at 1900x1000. For each slide it:
  - saves t1 and t3 captures to `notes/wrapped-frames/build/story/`;
  - asserts the console has no errors;
  - asserts the scene loaded, which shows as `.wrapped` gaining a canvas with a frame drawn and no
    fallback log;
  - for every slide but `equivalent`, samples the minimum contrast of each text line against the
    captured pixels in its box and asserts at least 4.5.
- [ ] It runs again at 1150x700, and with `--reduced-motion`, where each slide is one capture and
  must show the finished state.
- [ ] It takes 20 trips Back to the first slide and forward to the last. Then it asserts the
  live geometry count and the JS heap after GC are within 5% of the starting values.
- [ ] It records frame CPU, median and p95 per slide, with `--live`, and prints a table. Any slide
  with a p95 over 4 ms is reported back to the manager rather than tuned silently.
- [ ] Build `notes/wrapped-frames/build/sheet.png`: each built t3 beside its frame or prototype t3.
- [ ] Commit the driver, the captures and the sheet.

---

## Execution notes for the manager (not a task)

- Tasks 2-15 touch disjoint files after Task 1 and can run in parallel, at most four builders at a
  time. Each needs the preview for V2-V5, and only one preview can run, so captures are
  serialized: a builder asks before starting the preview and closes it when done.
- Writing CLAUDE.md's Wrapped section is the manager's job, after Task 17. It covers:
  - the architecture;
  - palette C superseding the accent line;
  - the rebuild-under-a-running-preview lesson;
  - the bar-blur cause;
  - the dots rule;
  - Back not reversing the scene transition.
