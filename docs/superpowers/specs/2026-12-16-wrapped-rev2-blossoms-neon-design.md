# Wrapped rev2, part 2: the blossom walk and the neon sign

Items 9 and 11 of the 12/16/2026 list, plus one leftover from the rev2 merge.
Items 1-8 and 10 are built and merged on `wrapped-rev2` (see
`2026-12-16-wrapped-rev2-design.md`). Both scenes were settled over many
mockup rounds; the approved mockups are the spec for the look:

- `notes/wrapped-frames/proto/12-course-blossom-walk.html`, the course slide
- `notes/wrapped-frames/proto/15-closing-neon.html`, the closing slide

Where this document and a mockup disagree on how something looks, the mockup wins.

## 1. Course slide: walking under the cherry blossoms

**Intent.** In the user's words: walking into a cherry blossom forest, *"golden
light streaming through the leaves... birds chirping... wind rustling"*. It
replaces the shan-shui scroll, which the user called *"unsaveable"*.

**What the user decided:**
- **Camera.** You lie looking straight up and walk forward along a path. Things
  ahead appear at the bottom of the view and pass up and out.
- **Path.** Long straight stretches, then a smooth 90° turn about every 15-20 s,
  left or right. No constant winding. The view turns with the path.
- **Trees.**
  - Soft, abstract silhouettes. Dark trunks have bark grooves, a few knots and
    a warm rim on the side facing the sun.
  - Trees line both sides of the path and lean in, so a strip of sky is always
    open overhead, but there is more canopy than sky.
  - The left side is denser, so the upper left is always full.
  - Corners get extra trees: a turn must never thin out to one or two trees.
  - Each tree has its own fullness, so branch density varies tree to tree.
- **Blossoms.**
  - Backlit, no outlines or stamens: soft pink lobes, brightest at their thin
    edges, with a few young green leaves (about 1 in 8).
  - Clusters are moderate in size, never "crazy dense".
- **Motion.**
  - The trees barely move; the leaves rustle, each patch on its own rhythm.
  - Every ~11 s a gust builds over ~1 s and dies away over a few seconds. The
    leaves shiver harder and lean downwind, petals spin faster and drift, and
    extra petals shake loose.
  - Step sway is tiny (0.0024 rad); the user got dizzy at five times that.
- **Light.**
  - The sun stays fixed in the sky, so it swings round the view on a turn.
  - Gold rays come from it as strands, opening and closing as the canopy moves.
  - The canopy nearest the sun warms; a petal turns gold while it crosses a beam.
  - No sparkles or glints.
- **Petals.**
  - Endless pink and white specks (about 1 in 5 white), plus whole petals and
    whole blossoms tumbling close, out of focus when very near.
  - They hang in the world, so you walk through them.
  - The amount is the mockup's final one (5,000 specks, 280 near, 80 more in a
    gust), which the user cut from a higher count.
- **Text.**
  - Ink (black) and larger than before.
  - Canopy runs behind it at full strength.
  - Wood (trunks, branches) fades out where it would sit behind a text line, so
    the words never land on dark wood.
  - Nothing is laid over the text and nothing is cut into its shape. The user
    rejected a text-shaped cut-out (a "blue ghost"), a box mask, a dimmed
    smudge, and an empty patch.
- **No popping.** Nothing ever appears or vanishes on screen. Trees are made
  well beyond the view, and the nearest petals fade rather than blink.

**Approaches considered:**
1. **Port the 2D canvas mockup as it stands.** Rejected: thousands of
   draw calls per frame on the main thread, 12-13 ms in the browser pane. That
   breaks the slide budget, and memory spiked to ~330 MB before the mockup was
   made lazy.
2. **A real three.js scene (chosen).** A perspective camera points straight up
   and moves along the path. Trees are geometry in fixed GPU buffers, blossoms
   and petals are instanced, and rustle, gusts and falling happen in vertex
   shaders. That gives correct parallax for free, a handful of draw calls, and
   flat memory.
3. **Pre-rendered video or sprite sheet.** Rejected: it can't loop endlessly,
   can't turn, and is heavy.

**How (my calls, for the builder):**
- **Trees as a fixed pool of slots.** Recycled as the walk advances, generated
  deterministically from a seed. No per-frame allocation, no growth over
  time, and a 20-trip memory check stays flat.
- **Draw calls.**
  - Trunks and branches as tapered ribbon or tube geometry, written into one
    shared buffer per slot.
  - Blossoms as one `InstancedMesh` of horizontal quads, using a small atlas of
    the mockup's lobe sprites. A per-instance phase drives rustle in the shader,
    and a gust uniform drives the gust.
  - Petals as `Points` (specks) plus one instanced mesh (near petals and
    blossoms). Their world positions are updated in the shader from time, with
    wrap-around rather than respawn branches.
- **Sun rays as line strands** in a screen-space pass using the mockup's `beam()`
  function, so petals and rays agree.
- **Wood under the text** fades through the measured `lineRects` passed as
  uniforms, feathered as in the mockup.
- **Palette.** `SLIDE_LOOK.course` becomes a blue-sky ground with an ink
  headline. Add the sky to `wrappedPalette.ts` and update
  `wrapped-palette-check`.
- **Delete the shan-shui work** and update CLAUDE.md's course section:
  `scenes/shanshui/` (gen.js, gen.d.ts, worker.ts), `shared/wrappedScenes/course.ts`,
  `scripts/wrapped-course-check.ts`, and `prepare()` if nothing else uses it.
- **Scene contract.** Same as every scene: `introMs` ≤ 3 s, reduced motion
  gives one still frame, `compileAsync` through `warmUp()`, no second WebGL
  context, and text contrast ≥ 4.5:1, animated and reduced motion.

## 2. Closing slide: the hours as a neon sign on the hill

**Intent.** The final total *"light[s] up like a neon sign, one by one, in
dramatic movie style, on the black mountain"*. The aurora and the whole
existing scene stay exactly as they are; only the headline changes.

**What the user decided:**
- **The sign.**
  - The headline (`1,020 h`) is a neon sign standing on the hillside.
  - It has 3D perspective, receding up the hill to the right. It is
    left-aligned with a gap from the edge, large and tall.
  - No billboard frame or posts.
- **How it lights.**
  - Letters light one at a time with a flicker, about 1 s apart, starting
    0.8 s in.
  - Nothing at all is drawn for an unlit letter: no grey outline, ever. The
    user was emphatic.
  - A lit letter is a solid channel letter. Its sides run back to the left,
    glowing pink from the tube, and its face sits in front.
  - Faces are drawn after all sides, so letters never overlap one another.
  - Pink spill lights the hill below the sign.
- **Caption and detail.** These appear only after the last letter has lit,
  left-aligned under the sign.

**Approaches considered:**
1. **The sign drawn in a 2D canvas and used as a texture (chosen).** The
   mockup's letter, extrusion and tube drawing goes into a texture each frame
   that changes (only while letters are lighting). The texture sits on a
   quad placed in the closing scene's 3D space on the hill, which gives real
   perspective.
2. **True 3D extruded text geometry.** Rejected: it needs a font-to-geometry
   pipeline and a lot of tuning to match a look already approved in 2D.
3. **CSS 3D transform on the DOM headline.** Rejected: it can't light the hill,
   and it sits outside the scene's colour handling.

**How (my calls):**
- **Headline in the DOM.** The DOM headline stays for accessibility but is
  visually hidden on this slide only. The sign is the visible headline, and
  the contrast check reads the sign's rect.
- **Timing past the usual limit.** The text waits for the last letter, about
  7 s, which breaks the "`introMs` at most ~3 s" rule. This is deliberate and
  the user asked for it; record it as an exception in CLAUDE.md. Skip (Next
  or Escape) lights every letter at once, easing in over ~350 ms like other
  skipped intros. Reduced motion shows the sign fully lit.
- **The glow keeps the mockup's look**, a soft pink halo round each tube. That
  is a flat glow, which the "light is dots or strands" rule forbids; the user
  approved the look as it is, so note it as an exception rather than redraw it.

## Memory: it must not eat RAM

The user, on approving this design: *"optimize it so that it doesn't like eat
all my ram though"*. The mockup is the warning. Baking blossom patches into
canvases took the page to about 330 MB and crashed it, and the lazy version
still held about 60 MB of canvases. The real build holds none of that, and
these limits are part of done:

- **No canvases per tree, patch or petal.** Each blossom, petal and leaf
  shape is drawn once into one shared atlas, at most 512x512. The atlas
  holds the bloom, petal, leaf and gold variants, plus the pre-blurred near
  versions.
- **Fixed buffers, sized once when the scene is made.** The sizes are:
  - the tree pool, `POOL = 384`;
  - blossom instances, `BLOSSOMS_PER_TREE = 320` a tree, 122,880 in all
    (28 bytes each, about 3.4 MB);
  - specks (5,000), near petals (280) and gust extras (80).

  Why not 48 slots: about 150 or more trees stand within the radius a
  crown can project from, and the measured maximum in range is 347. 384 is
  that times 1.1, rounded up to 32.

  Walking recycles slots. Nothing grows with time on the slide, and nothing
  is allocated per frame.
- **Neon:** one canvas texture, capped at 2048 px wide. It is redrawn only
  while letters are lighting, then left alone. Shared by every frame.
- **Budget:**
  - the course scene's GPU memory (textures and buffers) under 25 MB;
  - the closing scene's additions under 10 MB;
  - JS heap within 2 MB of its starting value after 60 s on the course
    slide, measured settled and after a forced collection.
- **Everything is freed on dispose:**
  - the existing 20-trip Back/Next check shows the same buffer, texture
    and program counts before and after;
  - a new probe holds the course slide for 60 s and reads the heap at the
    start and end.
- **Deleting the shan-shui scene is itself a saving.** Its worker kept four
  full-window layers of up to 2560 px each (about 26 MB apiece at that
  size) cached between visits. None of that survives this change.

## 3. Leftover from the rev2 merge

`first`'s headline measures 4.48:1 under reduced motion, against the 4.5
floor. Fix it in that scene's own dimming. The animated path already passes.

## Done means

- Typecheck, lint and build are clean.
- `wrapped-story-check` passes both animated and under `--reduced-motion`,
  except the standing GROUND and LEAK items listed in CLAUDE.md.
- The memory budget above holds, with figures reported.
- One preview is opened for the user.
- Merging to `main` is asked separately, after the user has tested it.
