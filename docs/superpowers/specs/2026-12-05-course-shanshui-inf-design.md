# Course slide: shan-shui-inf, frame A1

## Why
Five rounds of hand-drawn shanshui read as imitations ("these all suck"). The
user picked a different source: Lingdong Huang's procedural generator
shan-shui-inf (MIT), seed 20261205, crop A, recoloured as A1 - white paper,
strokes ~1.7x darker, distant strokes blue-grey, near strokes near-black.
Mockup: `.superpowers/brainstorm/573-1796494276/content/shanshui-inf-A2.html`
(card A1) is the spec for the still.

## Approaches
1. **Vendor the generator, rasterise once, animate on top (chosen).** Its SVG
   is drawn to a 2D canvas, uploaded as one texture, mist drifts over it.
   Procedural like every other slide; cost is paid once at load.
2. Port it to strict TypeScript. ~3,500 lines of dense geometry for no visible
   gain; rejected.
3. Ship a pre-rendered PNG. Smaller code, but a fixed resolution that blurs at
   2560 and a binary asset nobody can re-seed; rejected.

## Design
- `scenes/shanshui/gen.js`: the generator's drawing code verbatim (PRNG,
  noise, poly tools, trees, mountains, arch, water, chunk planner) with the
  page UI, DOM writes and `Math.random` override removed; its own seeded PRNG
  instead. MIT notice at the top. A `.d.ts` exposes one function:
  `paintScroll(seed, x0, x1): { chunks: { y: number; svg: string }[] }`.
  eslint and `tsc` skip the .js like `notes/**`.
- Recolour (A1, from the mockup): grey ink -> mix(near #161a1e, far #566e8c)
  by chunk depth, alpha x1.7; light washes stay pale; white fills stay white.
  Pure function in `src/shared/wrappedScenes/course.ts`, checked.
- `scenes/course.ts` replaced: build SVG -> `Image` -> canvas at the slide's
  device size -> `CanvasTexture` on one full-screen quad. Re-rasterised on
  resize (debounced), never per frame. Generation happens in the factory,
  before `introMs` starts, measured.
- Ground: white `#fbfbf9`. `SLIDE_LOOK.course` gains a `white` ground (new
  `Ground` value), palette check and story check's corner sample updated.
- Intro (<= 3 s, skip eases over 350 ms): the painting appears far to near,
  layer by layer, the way the brush order used to read - three depth bands
  rasterised to three textures, faded in in turn.
- Motion after the intro: soft mist bands drift slowly across the ridge feet
  with parallax (two speeds), and the water strokes shimmer with a small
  horizontal UV wobble inside the water band. Nothing else moves.
- Text: the left of the slide fades to paper as mist (as in the mockup), and
  the shader fades ink toward paper inside each measured `lineRects` line
  +2.5% W. Every line 4.5:1 or better, animated and `--reduced-motion`.
- Reduced motion: one still, fully painted, no drift; waits two frames for the
  text as CLAUDE.md requires.

## Left to the builder
Exact mist shapes and speeds, the depth-band cut points, debounce length.

## Checks
typecheck, lint, build, wrapped-palette-check, a small course check (recolour
and depth bands), wrapped-story-check at 1150/1900/2560 and reduced motion:
course adds no failures; p95 frame time and generation time reported.
