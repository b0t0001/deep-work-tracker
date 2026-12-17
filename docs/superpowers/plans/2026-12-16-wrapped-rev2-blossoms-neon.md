# Blossom walk and neon sign: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the course slide's shan-shui scroll with the approved blossom
walk. Turn the closing slide's headline into the approved neon sign on the
hill. Both must hold a hard memory budget. Also fix `first`'s reduced-motion
contrast.

**Architecture:** The walk's maths sits in a pure module under `src/shared/`
with a check script, following the convention of every other scene:
- the path, its 90° turns, where trees stand, gusts and beams.

The scene itself is three.js on the GPU:
- one shared sprite atlas;
- a fixed pool of tree slots, written into fixed buffers when they are
  recycled;
- instanced blossoms and petals, animated in shaders.

The neon sign is drawn into one canvas texture. It is placed on the hill as a
quad mapped with a projective transform inside the existing closing scene.

**Tech Stack:** TypeScript, three.js 0.187 (pinned), electron-vite, and the
existing shoot / story-check harness.

**Spec:** `docs/superpowers/specs/2026-12-16-wrapped-rev2-blossoms-neon-design.md`.
The mockups it names are the reference for the look:
- `notes/wrapped-frames/proto/12-course-blossom-walk.html`
- `notes/wrapped-frames/proto/15-closing-neon.html`

## Global Constraints

- Work on branch `wrapped-rev2`, or a worktree branched from it, with one
  commit per task. Never merge to `main`.
- Never create a second WebGL context. Compile through `warmUp()` in
  `sceneKitA.ts`, never `compileAsync` directly.
- `introMs` is at most about 3 s. The closing slide is the one recorded
  exception (Task 7).
- A skipped intro eases the rest in over about 350 ms.
- `prefers-reduced-motion` gives one still frame. The text's contrast is
  measured on that still after two animation frames, as CLAUDE.md requires.
- Text holds 4.5:1, both animated and under reduced motion. Nothing is laid
  over the text and nothing is cut into the text's shape. A scene may change
  only its own art under a measured line (`lineRects`) plus 2.5% W.
- Light is drawn as dots or strands. The neon's soft pink halo is the one
  approved exception (Task 7).
- Clear colours are given as hex (`setClearColor(new Color(hex))`). Colours a
  shader outputs directly go through `display()`.
- Memory, from the spec:
  - no canvas per tree, patch or petal;
  - one atlas, at most 512×512;
  - fixed buffers, sized once;
  - nothing allocated per frame;
  - the neon is one canvas texture at most 2048 px wide, redrawn only while
    letters are lighting;
  - the course scene under 25 MB of GPU memory and the closing scene's
    additions under 10 MB;
  - JS heap within 2 MB of its start value after 60 s on the course slide.
- Pool sizes, a **ruling against the spec's "about 48 slots / at most
  40,000"**:
  - the tree pool is `POOL = 384` and blossom instances
    `BLOSSOMS_PER_TREE = 320` (122,880 in all);
  - specks `SPECKS = 5000`, near petals `NEAR = 280`, gust extras
    `GUST_EXTRA = 80`.

  Why: at the mockup's density, about 150 trees stand within the radius
  from which a crown can project on screen, so 48 slots would pop; the
  measured maximum in range is 347 (x1.1, rounded up to 32, is 384). At 28
  bytes an instance this is about 3.4 MB. Task 4 updates the spec's
  numbers to match.
- Screen mapping, taken from the approved mockup:
  - the camera looks straight up, with `O = (0.58W, 0.45H)` and focal
    `F = 0.33W`;
  - a ground point projects as `O + (left, ahead) · F/h`, where `ahead` is the
    distance along the heading and `left` the distance along the left normal;
  - so ahead is the bottom of the screen and things pass upward as you walk;
  - **ruling:** the denser side, and the extra specks, go to the part of the
    world that lands on **screen upper-left**. That is the user's standing
    request, and the mockup got it backwards when its direction was flipped.
- Step sway `0.0024` rad at 3.6 rad/s; walking speed `1.25` units/s.
- Gusts: period 11.5 s, rise 1.1 s, hold until 2.6 s, decay 2.6 s,
  strength 0.7-1.
- Neon: `START = 0.8` s, `GAP = 1.0` s, the flicker pattern
  `[1,0,1,0,0,1,0.3,1,0,1]` at 55 ms steps over 0.55 s, then an occasional
  0.4 flicker drawn from a seeded hash, never `Math.random`.
- Neon look: side extrusion of 26 steps at `(-1.9d, -0.75d)` (to the left);
  faces `rgb(70,16,44)`; tube `#ff4f96` with glow layers at blur 60/22/8 and
  alpha 0.55/0.9/1; core `#ffe6f0`. All sides are drawn first, then all
  faces.
- Lint, typecheck and build must stay clean:
  `npm run typecheck && npm run lint && npx electron-vite build`.

## Review Focus

1. **A long stay on the slide.** After 30 minutes (s ≈ 2,250) the path, the
   trees and the precision must hold: no jitter, no running out of legs.
   Task 1 tests `pathAt(1e5)`. Task 4 renders relative to the camera.
2. **A corner piling more trees into range than the pool holds**, which shows
   as popping. Task 1 asserts the retained count stays ≤ `POOL` over 0 to
   10,000.
3. **A tree entering or leaving its slot while visible**, which is also
   popping. Task 1 asserts every assignment change happens beyond
   `VIEW_RADIUS`.
4. **A resize, or rapid Back/Next, mid-walk** reallocating pools or leaking.
   Task 3's hold probe resizes once mid-hold and asserts the buffer and
   texture counts do not change. The story check's `--trips 20` covers the
   rest.
5. **A short or long total on the closing slide** (`8 h`, `12,345 h`). It
   must fit, and `introMs` must follow its letter count. Task 2 tests
   `signLayout` and `signIntroMs` on both.

---

### Task 1: The walk's maths (pure)

**Files:**
- Create: `src/shared/wrappedScenes/walk.ts`
- Create: `scripts/wrapped-walk-check.ts`

**Interfaces:**
- Produces:
  - `pathAt(s: number): { x: number; y: number; heading: number }`. Legs are
    generated lazily and deterministically by index from seed 3:
    - a straight of `16 + r·12` units;
    - then a 90° arc of radius 2.8, left or right at random;
    - with no array that can run out.
  - `treesForSegment(k: number): TreeSpec[]`. Segment `k` covers path length
    `[3k, 3k+3)` and is seeded by `k·7919+17`.
  - `TreeSpec = { x, y, height, lean: [dx, dy], trunkBase, fullness, seed }`.
    The values:
    - `height` 5.4-8.0 and `fullness` 0.3-1;
    - offset from the path 4.7-9.9;
    - 3 trees on the screen-left side and 2 on the screen-right side;
    - +2 per side where the segment's midpoint is within 9 units of an
      arc's middle;
    - a tree whose nearest path point within ±30 is under 3.6 is dropped.
  - `visibleRadius(height: number): number`, which is `1.3·W/F·height`, that
    is `3.94·height`.
  - `RETAIN = 40`, `POOL = 384`, `BLOSSOMS_PER_TREE = 320`, `SPECKS = 5000`,
    `NEAR = 280`, `GUST_EXTRA = 80`, `SPEED = 1.25`.
  - `gust(t: number): number`. The mockup's formula with the Global
    Constraints values.
  - `beam(a: number, t: number): number`. The mockup's sum of sines.
  - `retained(s: number): TreeSpec[]`. Every tree whose crown is within
    `RETAIN` of `pathAt(s)`.

- [ ] **Step 1: Write `scripts/wrapped-walk-check.ts`.** Use the same
  `check()` shape as `wrapped-course-check.ts`. It asserts:
  - `pathAt(0)` and `pathAt(1e5)` are finite;
  - the heading is continuous: over s ∈ [0, 5000] at step 0.05, `|Δheading|`
    never exceeds 0.05/2.8 plus 1e-9;
  - every arc turns exactly ±π/2, to 1e-9;
  - every straight is between 16 and 28 long;
  - `treesForSegment(k)` is deterministic: two calls give equal JSON;
  - no tree in k ∈ [0, 1500] is within 3.6 of the path within ±30;
  - across all segments, the ratio of screen-left to screen-right trees is
    1.4-1.6;
  - every segment whose midpoint is within 9 of an arc's middle has ≥ 6 trees;
  - `max over s ∈ [0, 10000] step 0.5 of retained(s).length ≤ POOL`;
  - for each step where a tree enters or leaves `retained`, its crown is
    farther than `visibleRadius(height)` from the camera;
  - `gust` is 0 for t ∈ [0, 2), peaks at no more than 1, and `gust(t)` equals
    `gust(t + 11.5)` whenever the strength terms match. Test with the same
    k-phase: compare `gust(2.5)` against `gust(2.5 + 11.5k)` divided by each
    one's strength.
- [ ] **Step 2:** Bundle it as the header comment of `wrapped-course-check.ts`
  shows, with output to `out/checks/walk.mjs`. Run it. It should fail to
  bundle, because `walk.ts` does not exist yet.
- [ ] **Step 3:** Implement `walk.ts` to the interfaces above.
- [ ] **Step 4:** Run the check. Expected: every check passes, and it exits 0.
- [ ] **Step 5:** Commit: `walk: the path, its corners and where the trees stand (pure)`.

### Task 2: The neon sign's maths (pure)

**Files:**
- Create: `src/shared/wrappedScenes/neon.ts`
- Create: `scripts/wrapped-neon-check.ts`

**Interfaces:**
- Produces:
  - `NEON = { START: 0.8, GAP: 1.0, FLICKER: [1,0,1,0,0,1,0.3,1,0,1], STEP: 0.055, SETTLE: 0.55, CAPTION_AFTER: 0.9 }`.
  - `litAt(i: number, t: number, seed: number): number`, in seconds, giving
    0 to 1:
    - 0 before `START + i·GAP`;
    - then the flicker pattern;
    - then 1, or 0.4 when `hash(seed, i, floor(t·60)) < 0.002`.
  - `signGlyphs(text: string): number[]`. The indexes of characters that
    light, so spaces are skipped and `1,020 h` gives 6.
  - `signIntroMs(text: string): number`, which is
    `round((START + (n-1)·GAP + CAPTION_AFTER)·1000)`, with n from
    `signGlyphs`.
  - `skipLit(i: number, msSinceSkip: number): number`. An ease from the
    current value up to 1 over 350 ms.
  - `signLayout(widths: number[], spacing: number, maxWidth: number): { scale: number; xs: number[] }`.
    Left-aligned glyph centres, scaled down only when the total is wider than
    `maxWidth`.

- [ ] **Step 1: Write the check.** It asserts:
  - `litAt(0, 0.79, 1) === 0` and `litAt(0, 0.8, 1) === 1`, the first
    pattern entry;
  - `litAt(0, 0.8 + 0.055, 1) === 0`;
  - `litAt(2, 2.9, 1) === 1`;
  - `litAt(1, 5, s)` is either 1 or 0.4, and the same on repeat (seeded);
  - `signGlyphs('1,020 h').length === 6`;
  - `signIntroMs('1,020 h') === 6700` and `signIntroMs('8 h') === 2700`;
  - `skipLit` reaches 1 at 350 and never decreases;
  - `signLayout` keeps scale 1 when the total fits, and for 8 glyphs of
    width 200 with `maxWidth` 900 gives `xs[7] + 100·scale ≤ 900`.
- [ ] **Step 2:** Bundle it to `out/checks/neon.mjs` and run it. Expected: it
  fails, because the module is missing.
- [ ] **Step 3:** Implement `neon.ts`. The hash is the same integer hash
  style as `rng` in `sceneKitA.ts`, and the module does not import from the
  renderer.
- [ ] **Step 4:** Run it. Expected: every check passes.
- [ ] **Step 5:** Commit: `neon: when each letter lights, and the sign's layout (pure)`.

### Task 3: A memory probe in the story check

**Files:**
- Modify: `scripts/wrapped-story-check.ts`
- Modify: `scripts/shoot.ts`, only if the new flag has to be forwarded there

**Interfaces:**
- Produces:
  - The CLI flag `--hold <slideIndex>:<seconds>`, for example
    `--hold 11:60`.
  - Its result is printed as JSON:
    `{ hold: { slide, seconds, heapMBStart, heapMBEnd, glBytesStart, glBytesEnd, counts: {buffers, textures, programs} start/end } }`.
  - It fails with `HOLD` when heap growth exceeds 2 MB, when `glBytesEnd`
    differs from `glBytesStart` (after the resize step) by more than 1%, or
    when the buffer or texture counts change.

- [ ] **Step 1:** Extend the existing GL instrumentation. Next to the
  create/delete counters, track live bytes:
  - `bufferData` records `size` or `data.byteLength` per buffer;
  - `texImage2D` and `texStorage2D` record `w·h·4` (×1.34 when mipmapped)
    per texture;
  - deleting the object subtracts its bytes.
- [ ] **Step 2:** Implement `--hold`:
  - step to the slide;
  - wait 5 s;
  - read the heap and GL figures the same way `--trips` reads them;
  - at 30 s, resize the window to 1300×760 and back to the run's size;
  - at the end, read again.
- [ ] **Step 3:** Rebuild the harness. Run
  `--story --live --csv <backup> --hold 6:20`. That is the `week` slide, which
  must already pass. Expected: a `hold` object with no `HOLD` failure. This
  proves the probe on a known-good scene.
- [ ] **Step 4:** Commit: `story check: --hold measures heap and live GL bytes on one slide`.

### Task 4: The course slide's ground, sky and light; the shan-shui scene removed

**Files:**
- Modify: `src/shared/wrappedPalette.ts`. Replace the `white` ground with
  `sky: '#4f8fdc'`. `SLIDE_LOOK.course = { ground: 'sky', headline: 'ink' }`.
- Modify: `scripts/wrapped-palette-check.ts`
- Rewrite: `src/renderer/src/components/wrapped/scenes/course.ts`
- Create: `src/renderer/src/components/wrapped/scenes/blossom/atlas.ts`
- Delete:
  - `scenes/shanshui/` (gen.js, gen.d.ts, worker.ts);
  - `src/shared/wrappedScenes/course.ts`;
  - `scripts/wrapped-course-check.ts`.
- Modify: `scene.ts` and `Stage.tsx`. Remove `prepare` / `prepareScenes` only
  if no other scene exports `prepare`; grep first.
- Modify: the spec's memory section. The pool numbers become those in Global
  Constraints, with the reason.

**Interfaces:**
- Consumes: `pathAt`, `beam`, `gust` and `SPEED` from Task 1.
- Produces:
  - `blossomAtlas(): { texture: CanvasTexture; uv: Record<'bloom0'|'bloom1'|'bloom2'|'petal0'|'petal1'|'leaf'|'gold'|'goldBloom'|'softBloom0'|'softPetal0', [u0,v0,u1,v1]> }`.
    It is drawn once, at most 512×512, from the mockup's `lobeSprite` and
    `soft` functions and colours, with one cell per sprite.
  - `scenes/course.ts`'s scene draws, in this order:
    1. the sky as a full-screen quad, a radial gradient around the sun's
       screen position S using the mockup's stops `#f4f8ff → #a9d0f7 → #4f8fdc → #1c3f93`;
    2. the 230 beam strands and the 48-strand sun burst as one `LineSegments`
       buffer of fixed size, with additive blending and alpha from `beam`;
    3. the warm soft-light radial gradient over the canopy, and the 40 long
       rays, as in the mockup.
  - The sun is fixed in the world, so S rotates with the heading.

- [ ] **Step 1:** Change the palette and its check. Run the palette check.
  Expected: it passes, with `course` asserting ink on `sky`. Contrast is held
  by Step 3, not by the ground.
- [ ] **Step 2:** Delete the shan-shui files and check, and remove `prepare`
  if it is now unused. Run `npm run typecheck`. Expected: clean.
- [ ] **Step 3:** Write the scene's sky, rays and burst, plus the atlas, which
  is built but only used in Task 5. **Under every measured text line plus
  2.5% W, the sky shader mixes toward `#a9d0f7`** with a feather of
  `uSoft = max(12, 0.014·W)`, so ink holds 4.5:1 over the dark outer stops.
  This is the scene changing its own art, never a layer over the text.
- [ ] **Step 4:** Build. Capture slide 11 at 1150×700 at 3000 ms, one capture.
  Expected: blue sky, the sun with rays, black text, no console errors.
- [ ] **Step 5:** Commit: `course: sky and sun for the blossom walk; the shan-shui scene removed`.

### Task 5: Trees and blossoms on the GPU

**Files:**
- Create: `src/renderer/src/components/wrapped/scenes/blossom/trees.ts`
- Modify: `scenes/course.ts`

**Interfaces:**
- Consumes: Task 1's `retained`, `TreeSpec`, `POOL` and `BLOSSOMS_PER_TREE`;
  Task 4's `blossomAtlas`.
- Produces:
  - `createGrove(atlas): { wood: Mesh; blossoms: InstancedMesh; update(s: number, t: number, camera): void; dispose(): void }`.
  - The buffers are allocated once:
    - wood: `POOL` slots × a fixed vertex budget per slot (trunk 15 samples
      × 2, branches ≤ 64 segments × 4), each slot zeroed (degenerate) when
      empty;
    - blossoms: `POOL × BLOSSOMS_PER_TREE` instances, with attributes
      `offset vec3`, `rotScale vec2`, `sprite float`, `phase float`.
  - `update` assigns trees that enter `retained` to free slots, at most 4
    slots written a frame. It frees slots whose tree has left. It calls
    `addUpdateRange` for the written ranges only.

- [ ] **Step 1:** Port the mockup's `makeTree` into a slot writer. The input
  is a `TreeSpec` and its seed. The output goes into the slot's ranges:
  - branch recursion depth 3, with `fullness` setting branch count, side
    branch drop and cluster size, exactly as in the mockup;
  - bark grooves and the sun-side rim become a per-vertex attribute that the
    wood shader shades;
  - the wood colour is `#1d1733`.
- [ ] **Step 2:** Do the geometry relative to the camera. Upload world
  positions as offsets from a per-slot origin. Pass the camera position as a
  uniform as `float(origin − camera)` computed on the CPU in doubles, so a
  long walk never loses float32 precision.
- [ ] **Step 3:** Animate blossoms in the vertex shader:
  - quads lie flat in the world plane at their height;
  - rustle uses the mockup's amplitude, `A = W·0.0022·(1+2.5·gust)`, with
    phases `f1` and `f2` from the instance's phase;
  - the gust offset is `W·0.004·gust`;
  - trees sway by the mockup's tiny amplitudes;
  - sorting is far before near by height, through `depthWrite: false` and
    drawing the wood before the blossoms;
  - blossoms use premultiplied alpha.
- [ ] **Step 4:** Fade the wood under the text in the wood fragment shader.
  Alpha goes ×(1 − 0.92·mask), where the mask is the measured line rects
  feathered by `uSoft`, matching the mockup's `textMask`. Blossoms are
  **not** faded.
- [ ] **Step 5:** Build. Capture at 1150×700 at 3,000 ms and 15,000 ms
  (2 captures). Expected:
  - trees on both sides, denser on screen-left;
  - an open strip of sky;
  - no wood behind the text;
  - the look matches `12-course-blossom-walk.html`.
- [ ] **Step 6:** Run `--story --hold 11:60` at 1150×700. Expected: no
  `HOLD` failure, and the live GL bytes for the course slide reported.
- [ ] **Step 7:** Commit: `course: the grove - a fixed pool of trees, instanced blossoms`.

### Task 6: Petals, gusts, gold and reduced motion

**Files:**
- Create: `src/renderer/src/components/wrapped/scenes/blossom/petals.ts`
- Modify: `scenes/course.ts`

**Interfaces:**
- Consumes: Task 1's `SPECKS`, `NEAR`, `GUST_EXTRA`, `gust`, `beam` and
  `pathAt`; the atlas from Task 4.
- Produces: `createPetals(atlas): { specks: Points; near: InstancedMesh; update(t, camera, sun): void; dispose(): void }`.

- [ ] **Step 1:** Specks: `Points` with fixed attributes (seed, speed, white
  flag, phase). The position is computed in the shader:
  - z falls at its speed, wrapping over [0.4, 10];
  - x and y wrap in a camera-centred box of ±14, so a speck passes as you
    walk;
  - 22% are white, the rest `#ffa3c9`;
  - the mockup's size and fades, including the near fade
    `min(1, (z − 0.4)/0.8)`;
  - the last 1,100 respawn only in the world region projecting to screen
    upper-left.
- [ ] **Step 2:** Near petals and blossoms: an `InstancedMesh` of
  `NEAR + GUST_EXTRA` instances:
  - 45% are blooms;
  - tumbling spin, with the tilt scaled by `|cos|`, spin ×(1 + 0.5·gust);
  - a soft sprite when z < 1.2;
  - the extras show only as `min(1, gust·1.6)`;
  - a gold additive sprite while crossing a beam, by the mockup's formula.
- [ ] **Step 3:** Under reduced motion, `still()` draws at
  `s = 8, t = 4000 ms`, which is on the first straight. Nothing moves
  afterwards. `introMs` is 0, and `skipIntro` is a no-op.
- [ ] **Step 4:** Build. Run the story check animated and with
  `--reduced-motion` at 1150×700, plus `--hold 11:60`. Expected for the
  course slide:
  - no contrast failure in either run;
  - no `HOLD` failure;
  - heap growth ≤ 2 MB;
  - GPU bytes for the scene under 25 MB, reported.
- [ ] **Step 5:** Commit: `course: falling petals, gusts and gold light`.

### Task 7: The neon sign on the hill

**Files:**
- Create: `src/renderer/src/components/wrapped/scenes/neon/sign.ts`
- Modify: `scenes/closing.ts`
- Modify: `src/renderer/src/components/Wrapped.tsx`, to add the class
  `wrapped__headline--sign` when `slide.id === 'closing'`
- Modify: `src/renderer/src/assets/main.css`, with
  `.wrapped__headline--sign { color: transparent }`
- Modify: `scripts/wrapped-story-check.ts`, to skip any line whose computed
  colour alpha is 0, reported as `sign`, not as a pass

**Interfaces:**
- Consumes: Task 2's `NEON`, `litAt`, `signGlyphs`, `signIntroMs`, `skipLit`
  and `signLayout`.
- Produces: `createSign(text: string, maxWidth: number): { mesh: Mesh; draw(tSec: number, skipMs: number | null): boolean; dispose(): void }`.
  `draw` returns false once every letter is fully lit and the canvas is not
  being redrawn.

- [ ] **Step 1:** `sign.ts` draws the two passes from
  `15-closing-neon.html`, using the Global Constraints values:
  - drawn into one canvas at most 2048 wide;
  - font 800 Archivo, with a vertical stretch of 1.4;
  - an unlit letter draws nothing at all;
  - flicker comes from `litAt` with seed `hashSeed(text)`;
  - the canvas is redrawn only on frames where some letter's `litAt` value
    changed.
- [ ] **Step 2:** Place the sign. The quad's four corners come from the
  mockup's warp:
  - it starts at x0 = the headline line's left;
  - its span is the width available before the mountain's shoulder;
  - its foot runs from `y0` to `y1` along the slope;
  - the far end is scaled by `1/(1+k)`, k = 1.

  Map it with projective texture coordinates (pass `q`) so it does not bend
  along the diagonal. Blend it additively over the closing pass.
- [ ] **Step 3:** Pink spill on the hill: a radial term added in the closing
  fragment shader at the sign's foot, `rgba(255,61,139, 0.12·n)`, where n is
  the fraction of letters lit. The mountain's own shading is otherwise
  unchanged.
- [ ] **Step 4:** Timing:
  - `introMs = signIntroMs(slide.headline)`, which is about 6.7 s for
    `1,020 h`;
  - the aurora's own grow stays 3 s;
  - `skipIntro` lights every letter by `skipLit` over 350 ms;
  - `still()` draws the sign fully lit.

  Add a line to CLAUDE.md's Wrapped section recording both exceptions (the
  intro past 3 s, and the glow).
- [ ] **Step 5:** Build. Capture slide 14 at 1150×700 at 1,500, 4,000 and
  9,000 ms (3 captures). Expected:
  - one letter lit at 1.5 s, several at 4 s, all at 9 s;
  - no grey outlines;
  - sides run left;
  - no letter overlapping another;
  - the caption visible only in the 9 s frame.
- [ ] **Step 6:** Run the story check with `--hold 14:30`. Expected: no
  `HOLD` failure, and the closing scene's added GPU bytes under 10 MB
  (compare against the run before this task).
- [ ] **Step 7:** Commit: `closing: the total as a neon sign on the hill`.

### Task 8: `first`'s reduced-motion headline

**Files:**
- Modify: `src/renderer/src/components/wrapped/scenes/first.ts`

- [ ] **Step 1:** Run the story check with `--reduced-motion` at 1150×700.
  Expected: it fails on `first` with the headline at 4.48.
- [ ] **Step 2:** Find where `first` caps its own light under the measured
  headline in `still()`, and raise its dimming margin until the headline
  reaches ≥ 4.5. Change only that scene's art, never the text.
- [ ] **Step 3:** Run it again. Expected: `first` passes, and nothing else
  changes.
- [ ] **Step 4:** Commit: `first: hold 4.5:1 under reduced motion`.

### Task 9: Integration and the preview

- [ ] **Step 1:** Run `npm run typecheck && npm run lint && npx electron-vite build`.
  Expected: clean.
- [ ] **Step 2:** Run the walk, neon and palette checks. Expected: all pass.
- [ ] **Step 3:** Run the story check animated at 1150×700, 1900×1000 and
  2560×1440, then under `--reduced-motion`, with `--trips 20` and
  `--hold 11:60`. Expected: no failures beyond the standing GROUND and LEAK
  items in CLAUDE.md. Report the course figures: heap Δ, GPU MB, and the
  buffer and texture counts.
- [ ] **Step 4:** Update CLAUDE.md:
  - replace "The scroll (`course`, 12/05/2026)" with a paragraph on the
    blossom walk, its pure module and checks, and the memory rule;
  - remove the shan-shui references.
- [ ] **Step 5:** Commit: `docs: the blossom walk and the neon sign`.
- [ ] **Step 6:** Open one preview with `npm run preview`. Close any earlier
  preview first; rebuilding under a running one breaks it.
