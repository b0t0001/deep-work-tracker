# Wrapped Letter Mask Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Wrapped slide's art fades to transparent under its text in a soft halo shaped like the letters, replacing every rectangle-based dimming.

**Architecture:** One shared mask (`components/wrapped/textMask.ts`): a half-resolution canvas that draws the slide's visible text lines as glyphs, blurred into a halo, uploaded as one texture. `Stage` owns it, updates it on text show, resize, slide change and every frame while the text's entrance animation runs, and hands it to every scene in `SceneContext`. Each scene samples it in its own shaders through one shared GLSL function and fades its art toward its own ground; the per-line rectangle code is deleted.

**Tech Stack:** TypeScript, React, three.js 0.187 (one WebGLRenderer), Canvas2D, Electron shoot harness.

**Spec:** `docs/superpowers/specs/2026-12-16-wrapped-letter-mask-design.md`

## Revision (12/16/2026)

The letter-shaped mask was built (Tasks 1-3) and rejected on sight: it traced
each word in sky. **Task 2b** replaces what `textMask.ts` draws: per text line,
the line's DOM box expanded by `0.025 * W` held at 1, fading to 0 over
`4 * max(12, 0.014 * W)` CSS px (the old blossom `QUIET` shape), drawn on the
mask canvas as a filled rounded box blurred to that falloff. Glyph drawing,
`corePx` and per-glyph placement go. Everything bound to the mask (course,
the Task 3 scenes) picks it up unchanged. Verify on course first and show the
user before Tasks 3-6 continue; Task 3's commit (093f83f) is kept and
verified after.

## Global Constraints

- The art fades to **transparent** (to the slide's own ground); never darkened on a light ground or lightened on a dark one; no plates, scrims, vignettes, text shadows, boxes or straight edges near text.
- The halo hugs the words: a short line clears only around its letters. It is 1 out to at least 2 device px beyond every glyph edge, including the 13 px detail line.
- Ground = night, paper, the pond's white water, the blossom sky. Art = strands, sparks, stars, ink, blossoms, wood, petals, bars, **and the closing aurora**. Where a shader computes ground and art together, split them so art fades to the exact ground at that pixel; fading to a constant over a non-flat ground is not acceptable.
- The blossom walk loses its sky lift (`#8cbaef`), its `QUIET` wood fade and its blossom/leaf lightening entirely.
- The mask follows the text's entrance: while any text line has a running animation it is redrawn every frame, each line's halo scaled by that line's computed opacity (times ancestor opacity) divided by its resting opacity, so a settled line's halo is 1; otherwise it updates only on text show, resize and slide change. While no text is shown the mask is empty.
- Every text line holds **4.5:1** on the story check's `glyph` figure, animated and `--reduced-motion`, at 1150x700, 1900x1000 and 2560x1440. `glyph` stays the only enforced figure.
- One WebGL context. `frame()` allocates nothing. The mask's canvas and texture are made once per story and freed on close (`canvas.width = 0`, `texture.dispose()`).
- The reduced-motion still waits two animation frames for the text, and is redrawn once the mask is first ready.
- `warmUp()` (in `sceneKitA.ts`) still compiles every program against a render target.
- Rebuilding under a running preview breaks it; never pipe harness output into `head` (redirect to a file).
- Shoot harness: `npx electron-vite build`, then `npx esbuild scripts/shoot.ts --bundle --platform=node --format=cjs --external:electron --outfile=out/shoot/index.js`, then `npx electron out/shoot/index.js --live --csv "C:/Users/jamwa/Documents/Deep Work Tracker/Backups/deep-work-backup-2026-12-04-172730.csv" --out <dir> --wrapped-at N --times ... --size WxH`, or `--story [--reduced-motion]`. Slide indices: 0 hours, 1 first, 2 projects, 3 newprojects, 4 years, 5 month, 6 week, 7 bigday, 8 streak, 9 peak, 10 output, 11 course, 12 timer, 13 equivalent, 14 closing.
- Spend: at most 4 captures per task, judged at 1150x700.

## Review Focus

1. **Resize mid-slide** - the halo re-lands on the words at the new size (Task 1's step on the `--resize` capture).
2. **A headline that wraps** (`is-long`, two rendered lines) - the mask draws each rendered line where it is, not one line across both (Task 1 unit test `lineBoxes` on two rects).
3. **Stepping Back/Next quickly and the slide transition** - no halo of the previous slide's words appears in the next scene or in the zoom; the mask is empty whenever no text is shown (Task 1 capture inside the transition).
4. **Reduced motion** - the still shows the halo, not bare art under the text (Task 6 reduced story run plus its capture).
5. **The 13 px detail line at 0.75 opacity over a bright pile** (streak, first, projects) - its glyph contrast holds (Task 3 story figures).

---

### Task 1: The shared letter mask in the stage

**Files:**
- Create: `src/renderer/src/components/wrapped/textMask.ts`
- Create: `scripts/wrapped-textmask-check.ts`
- Modify: `src/renderer/src/components/wrapped/scene.ts` (`SceneContext.textMask`)
- Modify: `src/renderer/src/components/wrapped/Stage.tsx` (own, update, pass, dispose)

**Interfaces:**
- Produces, in `textMask.ts`:
  - `export const TEXT_MASK_GLSL: string` - declares `uniform sampler2D uTextMask; uniform vec2 uTextMaskSize;` and `float textMask()` returning the mask (0..1) at `gl_FragCoord.xy / uTextMaskSize`.
  - `export interface TextMask { uniforms: { uTextMask: { value: Texture }; uTextMaskSize: { value: Vector2 } }; update(root: HTMLElement | null, cssW: number, cssH: number, pixelRatio: number): void; clear(): void; animating(root: HTMLElement | null): boolean; dispose(): void }`
  - `export function createTextMask(): TextMask`
  - `export function haloPx(fontPx: number, scale: number): number` - blur radius in mask pixels: `max(0.22 * fontPx * scale, 2 * scale + 1)` where `scale` is mask px per CSS px.
  - `export function lineBoxes(rects: readonly { left: number; top: number; width: number; height: number }[]): { left: number; top: number; width: number; height: number }[]` - one box per rendered line (rects on the same baseline merged, empty rects dropped).
- Produces, in `scene.ts`: `SceneContext.textMask: TextMask['uniforms']` - scenes put these **same objects** into their material uniforms, so an update reaches every material.

- [ ] **Step 1: Write `scripts/wrapped-textmask-check.ts`** asserting:
  - `haloPx(80, 0.5) === 8.8`; `haloPx(13, 0.5) === 2` (the 2 device px floor wins on the detail line);
  - `lineBoxes` of two word rects on one line and one on the next returns 2 boxes, the first spanning both words;
  - `lineBoxes` drops a rect of width 0;
  - `TEXT_MASK_GLSL` contains `uTextMask`, `uTextMaskSize` and `float textMask()`.
- [ ] **Step 2: Run it, expect failure** - `npx esbuild scripts/wrapped-textmask-check.ts --bundle --platform=node --format=esm --external:three --outfile=out/checks/textmask.mjs && node out/checks/textmask.mjs` → fails (module missing).
- [ ] **Step 3: Implement `textMask.ts`.** The mask canvas is half the drawing size in device px (`cssW * pixelRatio / 2`); `uTextMaskSize` is the full drawing size in device px. `update` finds `.wrapped__headline`, `.wrapped__caption`, `.wrapped__detail` under `root`, skips any whose effective alpha (colour alpha x every ancestor's opacity) is 0, and for each rendered line (a `Range` over the element's text, `getClientRects()`, through `lineBoxes`) draws the line's text with the element's computed `font`, `letter-spacing` and alignment, white at `globalAlpha` = effective alpha, with `ctx.filter = blur(haloPx)`, then once more unblurred on top so glyph cores are 1; afterwards a coverage boost (`globalCompositeOperation` or a second blurred pass) so the halo is 1 at least 2 device px past glyph edges. Upload by `texture.needsUpdate = true`. `clear()` empties it. `animating()` is true while any of the three elements has a running `getAnimations()` entry or the headline count-up is mid-way (the element carries a data attribute while counting - add one in `Wrapped.tsx` if none exists).
- [ ] **Step 4: Run the check, expect pass.**
- [ ] **Step 5: Wire `Stage.tsx`.** Create one `TextMask` with the renderer; add `textMask: mask.uniforms` to the context of every scene built (line ~507) and of the transition's scenes. Call `mask.clear()` on slide change before the new scene is built. On `onTextShow`, wait two animation frames then `update` (follow-chain: measure at least once however late the frames land); on resize `update`; in the frame loop, `if (mask.animating(root)) mask.update(...)`. In reduced motion, call `state.still()` again after the first update. `dispose()` with the stage.
- [ ] **Step 6: Verify the mask by eye.** Temporarily (not committed) set the finish pass to show `textMask()` as white; capture slide 8 at 1150x700 at 3000 ms and slide 8 with `--size 1150x700` after a resize to 1600x900 if the harness supports it, else at 1600x900 directly, and one capture inside the transition (500 ms) - halo on the words, empty in the transition. Remove the debug view.
- [ ] **Step 7:** `npm run typecheck && npm run lint && npx electron-vite build`; commit `wrapped: a letter-shaped text mask, shared by every scene`.

### Task 2: The blossom walk uses the letter mask

**Files:**
- Modify: `scenes/course.ts`, `scenes/blossom/trees.ts`, `scenes/blossom/petals.ts`

**Interfaces:**
- Consumes: `TEXT_MASK_GLSL`, `SceneContext.textMask` (Task 1).

- [ ] **Step 1:** Remove the sky lift (`#8cbaef` and the sky's rect term), `QUIET` and its uniforms (`uRect`, `uSoft`, `uRes` if then unused), the blossom/leaf lightening under the text, the cached line rects and the `follow`/`measureSoon` chain, and the `contrast` imports they needed.
- [ ] **Step 2:** In the wood, blossom, depth-prepass, petal and speck shaders, fade art by `textMask()`: wood and blossoms and petals to transparent (alpha x `1 - m`, with the depth prepass discarding where `m > 0.5` so a faded bloom does not occlude), the warm gain and beams/rays/burst light multiplied by `1 - m`. The sky is ground and is not masked.
- [ ] **Step 3:** Build, `--story --live --size 1150x700` animated and `--reduced-motion` → course headline, caption and detail each ≥ 4.5; capture slide 11 at 3000 and 15000 ms: no pale patch, no box, art up to a letter-shaped halo.
- [ ] **Step 4:** Commit `course: the letter mask replaces the sky lift and the box fade`.

### Task 3: The night strand scenes

**Files:**
- Modify: `scenes/projects.ts`, `scenes/streak.ts`, `scenes/first.ts`, `scenes/peak.ts`, `scenes/years.ts`, `scenes/newprojects.ts`

- [ ] **Step 1:** In each, delete the per-line rectangle caps (`lineRects`, `placeRects`, `capFor`, `uLine`/`uRect`/`uCap*`, `CAP_PILE`, `STACK`, `PILE` and the `.wrapped__*` lookups) and multiply each additive art term by `1 - textMask()` (steepen with `pow(1 - m, k)` only where a line still reads under 4.5). Ground terms untouched.
- [ ] **Step 2:** Build; story animated and reduced at 1150x700 → all six slides ≥ 4.5 on every line; `first` also over its whole show loop (`--wrapped-at 1 --times` from 4000 to 21500 every 1500 ms, contrast only). Capture slide 8 (streak) and slide 2 (projects) at 3000 ms: sparks/strands run up to the letters, no box.
- [ ] **Step 3:** Commit `wrapped: strand scenes fade under the letters, rectangle caps removed`.

### Task 4: Week, output, month and closing

**Files:**
- Modify: `scenes/week.ts`, `scenes/output.ts`, `scenes/month.ts`, `scenes/closing.ts`

- [ ] **Step 1:** Remove each scene's own box dimming (`closing`'s `uLine`, `uSoft`, `uDim`; `month`'s ink fade inside measured lines; `week`'s and `output`'s caps). Fade art by `textMask()`: the pond's ink and specks mix toward the pond's own ground value at that pixel (split ground from ink in the shader if they are one expression); `closing`'s aurora, stars, wet light and the mountain's lit edge fade toward night; week's and output's art toward their grounds.
- [ ] **Step 2:** Build; story animated and reduced at 1150x700 → all four ≥ 4.5; capture slides 5 (month) and 14 (closing) at 9000 ms: the pond's water and paper continuous under the words, the aurora fading to night around the letters, no box.
- [ ] **Step 3:** Commit `wrapped: week, output, month and closing fade under the letters`.

### Task 5: The slides that had no dimming

**Files:**
- Modify: `scenes/hours.ts`, `scenes/bigday.ts`, `scenes/timer.ts`, `scenes/equivalent.ts`

- [ ] **Step 1:** Fade each scene's art by `textMask()` toward its ground, as in Tasks 3-4.
- [ ] **Step 2:** Build; story animated and reduced at 1150x700 → no new failures (`equivalent` stays exempt by ruling); capture slides 0 and 7 at 3000 ms.
- [ ] **Step 3:** Commit `wrapped: hours, bigday, timer and equivalent fade under the letters`.

### Task 6: Remove the dead helpers, document, integrate

**Files:**
- Modify: `src/renderer/src/components/wrapped/contrast.ts` (delete `lineRects`, `placeRects`, `capFor`, `TEXT_LINES` if unused - grep first)
- Modify: `CLAUDE.md`

- [ ] **Step 1:** `grep -rn "lineRects\|placeRects\|capFor\|TEXT_LINES\|QUIET" src scripts` → delete every export with no remaining caller.
- [ ] **Step 2:** CLAUDE.md: replace the Wrapped bullets that describe measuring lines and capping light under them ("Keep clear of the actual text lines", the reduced-motion two-frame bullet's `lineRects` wording, "A per-vertex cap cannot bound an additive pile", the blossom walk's "Under the text" bullet) with one section on the letter mask - what it draws, that art fades to ground, the halo floor, that it follows the entrance, and that a new scene must apply `textMask()` - quoting the user.
- [ ] **Step 3:** `npm run typecheck && npm run lint && npx electron-vite build`; walk, palette, grove, match, textmask checks; story at 1150x700, 1900x1000 and 2560x1440 animated, at 1150x700 `--reduced-motion`, `--trips 20` and `--hold 11:60` → no failures beyond the standing GROUND/LEAK items, course hold heap rise ≤ 2 MB and GL ≤ 25 MB.
- [ ] **Step 4:** Commit `docs: the letter mask`; open one `npm run preview` (close any earlier one first).
