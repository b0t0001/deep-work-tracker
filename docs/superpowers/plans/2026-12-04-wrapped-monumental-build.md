# Wrapped: the years fall and the month storm — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `years` ring chart with an endless fall through a self-similar fractal, and the `month` bar chart with an advancing storm, so both read as monumental rather than as charts in costume.

**Architecture:** Both are scenes in the existing Wrapped stage — a factory in `scenes/<id>.ts` rendering into the host's bound target, with one shared `WebGLRenderer`. `years` is a single full-screen fragment shader whose fall is translation in log-polar space, wrapped modulo the set's self-similarity period so float32 never runs out. `month` is particles and line segments, never a raymarch. The arithmetic of both moves into pure helpers under `src/shared/wrappedScenes/` with their own Node check scripts, so neither scene's figures can drift from the caption printed beside them.

**Tech Stack:** TypeScript strict, three.js 0.187.0 (pinned, bundled), raw GLSL, electron-vite. No new dependency. Checks are esbuild-bundled Node scripts with `eq()` assertions — there is no test runner in this project, so "the test" is an assertion in a check script, or a measured capture from the shoot harness.

**Spec:** `docs/superpowers/specs/2026-12-04-wrapped-monumental-design.md` — read it first. It carries the user's own words, the rejected approaches and the traps.

## Global Constraints

- **One `WebGLRenderer` for the whole story.** Never create a second GL context.
- A scene is a factory returning `frame(t)`, `still()`, `resize(w,h)`, `introMs`, `skipIntro()`, `dispose()`, and **must free every geometry, material and texture it made** — the story check fails a leak.
- Shaders are warmed through `warmUp(renderer, [[scene, camera]])` from `sceneKitA.ts`, never `renderer.compileAsync` directly.
- **GLSL inlines every call.** Loop over repeats; never unroll. Aurora went 4,091 ms → 310 ms on this alone.
- Clear colours are set as given: `setClearColor(new Color(hex))`. Never `convertLinearToSRGB` a clear.
- Colours a shader outputs directly go through `display()` from `contrast.ts`.
- Only palette C (`src/shared/wrappedPalette.ts`). Tints, shades and additive white-hot cores are fine; other hues are not.
- **Nothing darkens the text:** no plate, scrim, vignette or text-shadow. A scene dims only its *own* light, and only under a measured line, via `lineRects()` + `placeRects()` and a `capFor()` luminance cap.
- **4.5:1 on every measured text line, every frame.** No new contrast exemption; `equivalent` has the story's only one.
- `introMs` ≤ ~3000 ms. A skipped intro eases the remainder in over ~350 ms — never a cut.
- **Frame budget: GPU-synced p95 ≤ 16 ms at 2560×1440.** When a scene cannot hold it, cap device pixels as `streak` does with `MAX_PX_PER_UNIT` and report what it cost in sharpness. Keep first-visit compile (the story check's `longest` draw) under ~250 ms.
- Art takes most of the screen; keep clear of each measured text line plus 2.5% W, not of the whole `TEXT_BOX`.
- **Never size a guard from `ctx.textBox`; measure with `lineRects()`.** `textBox` is computed with canvas `measureText` before Archivo has loaded, so it is wrong by the difference between the fallback face and the real one — on `course` it put the headline's right edge at 0.435 of the width where the type renders to 0.61, leaving the last glyph over unguarded art and making a deeper guard do nothing. Found 12/04/2026 while fixing that slide. If a scene must place art from the text before the first frame, re-measure on `document.fonts.load(...)` as `years` does.
- **The reduced-motion still may carry no data.** Every still in this story is a picture and the figures live in the caption, so do not distort a composition to make one frozen frame also work as a chart.
- TypeScript strict, no `any` without a comment. Prettier runs after every change, so re-read a region before patching it by exact string.

## Review Focus

Five input classes the spec implies that no task's own happy path exercises. Each line's test is assigned to the task that owns the code.

- **A year with zero hours** gives a zero-duration band; the fall's band lookup must return a valid band and keep moving, not divide by zero or stall. → Task 2.
- **A year where every month is zero** gives no peak; `lift` must be a finite number, not `NaN` from `0/0`, and the storm must still draw. → Task 1.
- **A year with exactly one month of work** makes the average equal the peak, so `lift` is exactly 1; the storm must still read as a storm rather than collapsing to nothing. → Task 1.
- **The slide left open for minutes.** The log coordinate must stay bounded, so the fall at 10 minutes looks exactly like the fall at 10 seconds plus a whole number of periods. This is the trick the whole scene rests on. → Task 2.
- **`prefers-reduced-motion`.** The one still frame must measure the text and apply its caps — four earlier contrast passes missed this because they all ran animated. → Task 5.

---

### Task 1: The month slide's look and its plan

The bar chart's geometry goes; the figures it was scaled from stay. `SLIDE_LOOK` moves `month` to night, which forces a headline change — cobalt on night measures 2.88:1 against the palette check's 4.5 floor.

**Files:**
- Modify: `src/shared/wrappedPalette.ts:34` (the `month` entry)
- Modify: `src/shared/wrappedScenes/month.ts` — `MonthPlan`, `monthPlan`; delete `MAX_COLUMNS` and `riseAt`
- Test: `scripts/wrapped-month-check.ts`

**Interfaces:**
- Consumes: `ChartBar` from `../wrapped` (`{ label, value, peak? }`), unchanged.
- Produces: `MonthPlan { peak: number; figure: string; lift: number }` and `monthPlan(bars: readonly ChartBar[] | undefined): MonthPlan`; `hoursLabel(hours: number): string` stays as it is. `peak` is the peak column's index or `-1`; `figure` is the peak's hours as the detail line writes them, `''` with no peak; **`lift` is the peak month's hours divided by the average month's hours**, where the average is total hours over the count of months with hours above zero, and `0` when there is no peak. `heights`, `initials`, `MAX_COLUMNS` and `riseAt` are gone — Task 4 is the only caller and does not want them.

- [ ] **Step 1: Write the failing assertions**

Replace the `heights`, `initials` and `rise` assertions in `scripts/wrapped-month-check.ts` with these; keep every `peak`, `figure` and `hoursLabel` assertion as it stands.

```ts
// the existing fixture: 302.5 h over four months with work, so a 75.625 h average
const full = monthPlan(year([162, 80, 40, 0, 0, 0, 0, 0, 0, 0, 0, 20.5], 0))
eq('full: lift is the peak over the average month', Math.round(full.lift * 1000) / 1000, 2.142)
eq('zeros: lift is 0, never NaN', monthPlan(year([])).lift, 0)
eq('empty: lift is 0', monthPlan(undefined).lift, 0)
eq('one month: average is that month, so lift is exactly 1', monthPlan(year([0, 0, 7.25])).lift, 1)
eq('lift ignores months with no work', monthPlan(year([10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10])).lift, 1)
```

The 2.142 is `162 / ((162 + 80 + 40 + 20.5) / 4)` — four months with work, average 75.625. Worked by hand so the check cannot be satisfied by whatever the code happens to return. It is not the spec's 1.77: that figure is the *real* year, whose hours are spread over twelve months, and this fixture is the one already in the check.

- [ ] **Step 2: Run the check to verify it fails**

```bash
npx esbuild scripts/wrapped-month-check.ts --bundle --platform=node --format=esm --outfile=out/checks/month.mjs && node out/checks/month.mjs
```

Expected: FAIL on every `lift` line (`lift` is not a property of `MonthPlan`).

- [ ] **Step 3: Rewrite `monthPlan` in `src/shared/wrappedScenes/month.ts`**

Keep the existing peak rule exactly — a zero is never the peak whatever the flag says. Add `lift`. Delete `heights`, `initials`, `MAX_COLUMNS` and `riseAt`, and rewrite the file's doc comment: it currently describes twelve columns, and the spec's anti-goal is that the horizon carries no ranking at all. Say in one line that only the peak carries a figure.

- [ ] **Step 4: Run the check to verify it passes**

Same command. Expected: `all passed`.

- [ ] **Step 5: Move `month` to night in `src/shared/wrappedPalette.ts`**

`month: { ground: 'night', headline: 'yellow' }`. Leave a one-line comment giving the reason and the number: a storm on paper is an ink storm and `course` already owns ink on paper; cobalt on night is 2.88:1.

- [ ] **Step 6: Run the palette check**

```bash
npx esbuild scripts/wrapped-palette-check.ts --bundle --platform=node --format=esm --outfile=out/checks/pal.mjs && node out/checks/pal.mjs
```

Expected: every assertion passes, `month headline` included (yellow on night is 13.54:1).

- [ ] **Step 7: Typecheck**

`npm run typecheck`. Expected: clean. The old month scene still imports `MAX_COLUMNS` and `riseAt`, so **this step will fail until Task 4 lands** — leave the scene's imports alone and go straight to the commit; the next two tasks are independent of it. If you are executing tasks in order, run Task 4 before relying on a clean typecheck.

- [ ] **Step 8: Commit**

```bash
git add src/shared/wrappedPalette.ts src/shared/wrappedScenes/month.ts scripts/wrapped-month-check.ts
git commit -m "month: the plan carries the lift, not twelve columns; night ground"
```

---

### Task 2: The years fall maths

Two pure functions, so the load-bearing trick — a fall coordinate that never grows — is testable without a GL context.

**Files:**
- Create: `src/shared/wrappedScenes/years.ts`
- Modify: `src/shared/wrapped.ts:82-98` (delete `ringWidths`)
- Modify: `scripts/wrapped-check.ts:16,272,323-338` (drop its `ringWidths` import and assertions)
- Create: `scripts/wrapped-years-check.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces:
  - `yearShares(hours: readonly number[]): number[]` — each year's share of the fall, by hours. The body is `ringWidths`' body unchanged, including its two edge rules: nothing is propped up to a minimum, and a history with no hours at all divides evenly. Only the name and the doc comment change, because "ring width" now misleads.
  - `fallPhase(t: number, shares: readonly number[], traverseMs: number, periodMs: number): { band: number; bandT: number; phase: number }` — where the fall has got to at `t` ms *after the intro*. `band` is the index of the year being fallen through, clamped to the last one so the fall continues in the final year's colour forever. `bandT` is 0‑1 through that band, and `1` once past the end. **`phase` is `t` wrapped into `[0, periodMs)`** — the self-similarity phase the shader translates by, which is why the coordinate never grows.

- [ ] **Step 1: Write the failing check**

Create `scripts/wrapped-years-check.ts` with the header comment giving its bundle command, the `eq()` helper copied from `wrapped-month-check.ts`, and:

```ts
// the real history: 229 h in 2023, 546 in 2024, 1,070 in 2025, 1,007 in 2026
const shares = yearShares([229, 546, 1070, 1007])
eq('four bands', shares.length, 4)
eq('they are shares of the whole fall', Math.round(shares.reduce((a, b) => a + b, 0)), 1)
eq('2025 is the longest band', shares.indexOf(Math.max(...shares)), 2)
eq('nothing is propped up to a minimum', yearShares([10, 0, 90])[1], 0)
eq('a history with no hours divides the fall evenly', yearShares([0, 0]), [0.5, 0.5])
eq('an empty history has no bands', yearShares([]), [])

const S = [0.25, 0.25, 0.25, 0.25]
eq('the fall starts in the first band', fallPhase(0, S, 8000, 3000).band, 0)
eq('and a quarter in, the second', fallPhase(2000, S, 8000, 3000).band, 1)
eq('the last band holds past the end', fallPhase(999000, S, 8000, 3000).band, 3)
eq('and reads as complete there', fallPhase(999000, S, 8000, 3000).bandT, 1)
eq('a zero-duration band is skipped, not divided by', fallPhase(1, [0, 1], 8000, 3000).band, 1)
eq('and its bandT is a real number', Number.isFinite(fallPhase(1, [0, 1], 8000, 3000).bandT), true)
eq('no bands at all still answers', fallPhase(500, [], 8000, 3000).band, 0)

// the whole point: the coordinate is bounded, so float32 never runs out
eq('the phase wraps', fallPhase(3500, S, 8000, 3000).phase, 500)
eq('ten minutes in, the phase is still small', fallPhase(600000, S, 8000, 3000).phase, 0)
eq('and matches ten seconds in, one period apart', fallPhase(10000, S, 8000, 3000).phase, fallPhase(13000, S, 8000, 3000).phase)
```

- [ ] **Step 2: Run it to verify it fails**

```bash
npx esbuild scripts/wrapped-years-check.ts --bundle --platform=node --format=esm --outfile=out/checks/years.mjs && node out/checks/years.mjs
```

Expected: FAIL — `src/shared/wrappedScenes/years.ts` does not resolve.

- [ ] **Step 3: Write `src/shared/wrappedScenes/years.ts`**

Move `ringWidths`' body in as `yearShares` and write `fallPhase`. For `fallPhase`, walk the cumulative shares and take the first band whose end is past `t / traverseMs`, so a zero-share band is stepped over rather than landed in and never divides. Head the file with why the wrap exists: a literal deep zoom hits float32's limit within seconds and dissolves into blocks; in log space a zoom *is* a translation, so wrapping the translation modulo the period gives an endless fall at constant precision.

- [ ] **Step 4: Run it to verify it passes**

Same command. Expected: `all passed`.

- [ ] **Step 5: Take `ringWidths` out of `shared/wrapped.ts` and `wrapped-check.ts`**

Delete the function and its doc comment from `wrapped.ts`; drop it from `wrapped-check.ts`'s import, delete the `stem` block at 323‑338, and fix the prose at 272 that describes rings. The assertions themselves are not lost — they are the first six lines of the new check. Point `scenes/years.ts`'s import at `@shared/wrappedScenes/years` so the tree still builds; Task 3 replaces that file wholesale.

- [ ] **Step 6: Run both checks and the typecheck**

```bash
npx esbuild scripts/wrapped-check.ts --bundle --platform=node --format=esm --alias:@shared=./src/shared --outfile=out/checks/wc.mjs && node out/checks/wc.mjs
npm run typecheck
```

Expected: `wrapped-check` passes with its count down by six and still reporting 14 slides; typecheck clean. **The alias is not optional** — without it esbuild cannot resolve the scene import and a stale bundle in `out/` will run instead and report an older pass count.

- [ ] **Step 7: Commit**

```bash
git add src/shared/wrappedScenes/years.ts src/shared/wrapped.ts scripts/wrapped-years-check.ts scripts/wrapped-check.ts src/renderer/src/components/wrapped/scenes/years.ts
git commit -m "years: the fall's shares and its wrapped phase, as pure helpers"
```

---

### Task 3: The years scene — the endless fall

**Files:**
- Rewrite: `src/renderer/src/components/wrapped/scenes/years.ts`
- Test: the shoot harness, below

**Interfaces:**
- Consumes: `yearShares`, `fallPhase` from Task 2; `yearlyHours` from `@shared/wrapped`; `TEXT_LINES`, `capFor`, `display`, `lineRects`, `placeRects` from `../contrast`; `warmUp` from `../sceneKitA`.
- Produces: the default `SceneFactory` for the `years` slide. Nothing else imports it.

**Keep the host scaffolding the current file already has** and replace only the picture: the `PlaneGeometry(2,2)` + `OrthographicCamera` + `ShaderMaterial` with `depthTest: false`, the `warmUp` call with its `COMPILE_DEADLINE_MS` fallback, the `skip`/`skipAt`/`skipGap` easing in `frame`, the `uRects`/`uCaps` text-cap loop at the end of the fragment shader, and `dispose()` freeing geometry and material. Those are correct and settled. The ring shader, the `layout()` disc placement, `growAt` and `zoomAt` all go.

- [ ] **Step 1: Write the scene**

What the spec fixes, and the plan with it:

- **Log-polar fall.** The shader works in `u = log(r)`, `v = angle`; the fall translates `u` by `fallPhase(...).phase`, so the structure is periodic in `u` with period `log(s)` for the chosen scale factor `s`. The set itself is left to you — the spec says so — but it must have a clean self-similarity period, and the period you pick is what `periodMs` must correspond to.
- **Distance-estimated boundary, drawn as filaments.** Not a filled escape-time field: a flat patch of colour breaks the story's rule that light is dots or strands, and the distance estimate looks better besides.
- **Keep the iteration loop a loop.** A uniform iteration count, not an unrolled chain.
- **Two or three parallax layers** at different `u` offsets, fainter and softer behind. This is what makes it a shaft rather than a flat pattern, and it is also what lets a three-second glance show the band above and the band below at once. Without it the scene is a screensaver, which is the spec's named anti-goal.
- **A band is a colour**, stepping cobalt → pink → orange → yellow in year order, the step landing on a band boundary. `fallPhase`'s `band` and `bandT` choose and cross-fade them.
- **The last band never closes.** Past the final year the fall continues in that year's colour and its filaments fray into the dark, because the year is not over. There is **no loop**: a loop would say the years repeat.
- **The zoom rate is not a data channel.** Leave a comment saying so, so the next reader does not try to make the magnification literally the headline's 4.4×.
- **The four bands traverse in 7000 ms** after the intro — `fallPhase`'s `traverseMs`. Long enough that the longest band reads as the longest, short enough that a patient viewer reaches the final year. The parallax layers are what make a shorter glance still work, so do not compress this to cover for them.
- `introMs = 2400`: nearly still on a single filament, then the fall accelerates to cruise as the text lands. `SKIP_MS = 350`.
- Night ground, unchanged. The still is drawn at a fixed clock a few seconds in.

- [ ] **Step 2: Build and photograph it**

```bash
npx electron-vite build
npx esbuild scripts/shoot.ts --bundle --platform=node --format=cjs --target=node22 --external:electron --external:node:sqlite --outfile=out/shoot/index.js
npx electron out/shoot/index.js --live --console --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out notes/wrapped-frames/build/years --wrapped-at 4 --times 2500,4000,9000,20000 --size 1900x1000
```

`electron-vite build` empties `out/`, so the shoot bundle is rebuilt after it every time. Times under ~1.5 s land inside the slide transition. Expected: four captures, no console errors.

- [ ] **Step 3: Look at the captures, cropped**

Read each PNG. Every rejected pass on this story was signed off on reasoning and rejected on sight, so this step is not optional. Judge it against the spec's anti-goals: is it a shaft or a flat pattern; could it be mistaken for a photograph; does it read as monumental and unresolved. Iterate on the shader until it does, re-running step 2.

- [ ] **Step 4: Prove the fall is still falling at twenty seconds**

The 20000 capture must show the same structural quality as the 9000 one — filaments, not float32 blocks or a frozen frame. This is the Review Focus line the whole log-wrap exists for, and the pure check in Task 2 proves only that the coordinate is bounded, not that the picture survives.

- [ ] **Step 5: Measure it**

```bash
npx electron out/shoot/index.js --story --live --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out notes/wrapped-frames/build/story-years --size 2560x1440
```

Expected: `years` shows `ok`, ground `11,12,16`, every contrast line at `0% low`, and GPU-synced p95 ≤ 16 ms. If it is over budget, cap device pixels as `streak` does and say in the commit message what it cost in sharpness.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/components/wrapped/scenes/years.ts
git commit -m "years: the endless fall"
```

---

### Task 4: The month scene — the storm

**Files:**
- Rewrite: `src/renderer/src/components/wrapped/scenes/month.ts`
- Test: the shoot harness, below

**Interfaces:**
- Consumes: `monthPlan`, `hoursLabel` from `@shared/wrappedScenes/month` (Task 1 — `lift` is what scales the storm); the same `contrast.ts` and `sceneKitA.ts` helpers as Task 3.
- Produces: the default `SceneFactory` for the `month` slide.

- [ ] **Step 1: Write the scene**

What the spec fixes:

- **Particles and strands, never a volumetric raymarch.** The cloud mass is points, the rain is strands, the lightning is line segments. A raymarch is how this becomes both unaffordable and photoreal.
- **Massed, not sparse.** This is the third points-based picture in the app after the hours galaxy and the constellation panel, and it must read as one solid form with soft edges rather than scattered sparkles.
- **`lift` is the only figure on the slide.** Scale the storm's mass and height against the average month, so the picture says what the caption says. Guard `lift === 0` (a year with no hours) and `lift === 1` (one month of work) — both must still draw a storm.
- **The horizon is scenery.** Not the eleven other months, not in calendar order, not sized by anything; its count is whatever composes well. If a reviewer can read a ranking off it, the slide has failed.
- **Lightning is fractal branching**, and it is the one place light may be bright. It quietly rhymes with Task 3 without repeating its motif.
- **The flash holds 4.5:1 under the text, every frame.** Cap the flash's own light under each measured line unconditionally, using the per-pixel pattern `streak` already uses. No plate, no scrim, no exemption.
- Night ground now (Task 1), headline yellow. `introMs = 2000`: the horizon first, the mass building above it, the text landing as the front takes the frame. The front advances the whole slide and never arrives.

- [ ] **Step 2: Build, photograph, and look at it cropped**

```bash
npx electron-vite build
npx esbuild scripts/shoot.ts --bundle --platform=node --format=cjs --target=node22 --external:electron --external:node:sqlite --outfile=out/shoot/index.js
npx electron out/shoot/index.js --live --console --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out notes/wrapped-frames/build/month --wrapped-at 5 --times 2200,3500,7000,15000 --size 1900x1000
```

Read every capture and judge it as in Task 3 step 3. A storm that reads as sparkles, or as a photograph, is a fail whatever the numbers say.

- [ ] **Step 3: Catch the flash with the text on it**

The captures above are at four arbitrary instants and a flash is brief, so they are unlikely to contain one. Take enough extra times, or hold a flash open while measuring, to get at least one capture where lightning is lit *and* the headline is on screen. Measure the headline's contrast against the pixels actually behind it; it must be ≥ 4.5. This is the hardest contrast case in the story.

- [ ] **Step 4: Measure it**

```bash
npx electron out/shoot/index.js --story --live --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out notes/wrapped-frames/build/story-month --size 2560x1440
```

Expected: `month` shows `ok`, ground now `11,12,16` rather than `paper`, every contrast line `0% low`, synced p95 ≤ 16 ms.

- [ ] **Step 5: Typecheck and run every pure check**

```bash
npm run typecheck && npm run lint
npx esbuild scripts/wrapped-month-check.ts --bundle --platform=node --format=esm --outfile=out/checks/month.mjs && node out/checks/month.mjs
```

Expected: clean, and `all passed`. This is where Task 1's step 7 comes good — the old scene's imports of `MAX_COLUMNS` and `riseAt` are gone with the rewrite.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/src/components/wrapped/scenes/month.ts
git commit -m "month: the storm"
```

---

### Task 5: The whole story, including reduced motion

Both scenes are in. This is the gate the story has to pass before it goes near `main`.

**Files:** none changed unless something fails.

- [ ] **Step 1: Run the whole story at all three sizes**

```bash
npx electron-vite build
npx esbuild scripts/shoot.ts --bundle --platform=node --format=cjs --target=node22 --external:electron --external:node:sqlite --outfile=out/shoot/index.js
for s in 1150x700 1900x1000 2560x1440; do npx electron out/shoot/index.js --story --live --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out "notes/wrapped-frames/build/story-$s" --size "$s"; done
```

Expected on each: `14 slides, 0 with failures`. `GROUND` is expected and known — `week`, `output` and `timer` ground at `1,1,1`; both shades read as black and it is recorded as a known gap in `CLAUDE.md`. `LEAK` appears only on the run that also does the 20 Back/Next trips and is a heap budget, not a GL leak — buffers, textures and programs must be identical before and after.

- [ ] **Step 2: Run it under reduced motion**

```bash
npx electron out/shoot/index.js --story --live --reduced-motion --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-11-30-230510.csv" --out notes/wrapped-frames/build/story-reduced --size 1900x1000
```

Expected: 0 failures. **This is the Review Focus line that four earlier contrast passes missed** by running only animated: a still drawn before React's commit measures nothing, parks every cap off screen, and draws its one frame with the capping effectively off. Both new scenes measure text, so both are exposed. If a still's contrast is low here and fine animated, the cause is the measurement, not the colour.

- [ ] **Step 3: Run every pure check**

```bash
npm run build && npm run lint
for c in wrapped-check wrapped-years-check wrapped-month-check wrapped-palette-check; do npx esbuild "scripts/$c.ts" --bundle --platform=node --format=esm --alias:@shared=./src/shared --outfile="out/checks/$c.mjs" && node "out/checks/$c.mjs"; done
```

Expected: all pass. `wrapped-check` still reports 14 slides.

- [ ] **Step 4: Open the preview and look at both slides in the real app**

```bash
npm run preview
```

The preview runs the current source against a read-only copy of the real history and discards it on close. Step through to the years and month slides and look at them. Nothing here reaches the real database.

- [ ] **Step 5: Commit anything the runs changed, and report**

Report the measured numbers — synced p95 and first-visit compile for both scenes at all three sizes — and your own judgement of the captures looked at cropped.
