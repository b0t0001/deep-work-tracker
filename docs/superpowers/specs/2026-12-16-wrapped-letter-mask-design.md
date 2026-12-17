# Wrapped: the text clears the art in the shape of the letters

> **Revised 12/16/2026, after building it: the shape is a wide soft box per
> line, not the letters.** On the blossom slide the letter-shaped clearing
> traced every word in blue sky - *"the blue outline looks horrendous"*. A
> clearing that follows the letters always draws their outline in the
> ground. The user chose instead the blossom slide's original shape, the one
> they had praised: each text line's box plus 2.5% of the width held fully
> clear, fading to nothing over 4 x max(12, 0.014 W) px - so gradual no edge
> reads - applied to every slide, the art fading to the slide's own ground
> (never to black). Everything else below stands: one shared mask texture,
> each scene fading its own art by it, following the entrance, the blossom
> slide's sky lift and lightening still removed. Where this document says
> "letters" or "glyphs", read "the line's box".

**Date:** 2026-12-16
**Branch:** `wrapped-rev2`

## Intent

The user, of the Wrapped story: *"Remove the color, the black or whatever
color mask behind every single [slide], and use the thing that we used on the
blossom instead ... the rectangle looks really bad ... make it so the assets
are like transparent or like whatever you did on the blossom slide because it
looks really good."* Asked whether the cleared area should follow the words or
be the blossom slide's soft fade round each line: *"Follow the letters."*
Asked whether one shared pass or each slide should do it: *"Each slide
itself."*

Today nine scenes keep their art off the text by measuring a rectangle per
text line (`lineRects` in `components/wrapped/contrast.ts`) and dimming their
own light inside it toward black, with a feather of about 16 px. On a busy
scene the dimmed rectangle is plainly visible (streak: the sparks stop at a
box left of the wheel). The blossom walk fades its art *out* - see-through to
its own sky - with a feather four times wider, and no edge reads. The user
wants that see-through quality everywhere, shaped by the letters rather than
by boxes.

## Goals

- On every slide, the art under the text fades to **transparent**, showing
  the slide's own ground (night, paper, the blossom sky, the closing
  mountain), in a soft halo that **follows the shape of the letters**.
- No rectangle, box, plate, scrim, shadow or darkening is visible anywhere.
- Every text line still holds **4.5:1**, animated and under reduced motion,
  measured by `scripts/wrapped-story-check.ts` as now.
- The per-line rectangle dimming (`lineRects`, `capFor`, `placeRects`, each
  scene's `uLine`/`uRect` caps, `CAP_PILE` and the like) is removed.

## Non-goals

- No change to any slide's art, layout, text, colour or timing outside the
  halo.
- No shared post pass that fades the finished frame: the user chose that each
  scene does it itself.
- No change to the transition (`transitions/match.ts`).

## Anti-goals (a failure even if it technically works)

- A visible rectangle or straight edge anywhere near the text.
- The art going *dark* under the text on a light ground, or *light* on a dark
  one: the art fades to the ground, it is never tinted toward anything else.
- A halo so wide that a short line ("days in a row") clears a large patch of
  the scene - it must hug the words.
- A mask that lags the text: wrong after a resize, or missing on the
  reduced-motion still.

## Approaches considered

- **A. One pass in the stage** fading the finished frame toward the slide's
  ground colour inside the letter mask. One change for all slides, but a
  ground that is not one flat colour (the blossom sky gradient, the pond's
  paper, the closing mountain) would show a flat letter-shaped patch.
  **Not chosen** by the user.
- **B. Each scene fades its own art by a shared letter mask** (chosen). Right
  on every kind of ground, at the cost of touching every scene; a new scene
  must apply the mask too.
- **C. Keep rectangles with a wider feather** (the blossom slide's current
  method). Rejected: the user asked for the letters.

## The design

### The mask (shared, one per story)

A new module, `components/wrapped/textMask.ts`, owns one canvas and one
texture for the whole story, made by `Stage` and handed to every scene
through `SceneContext` as `textMask: { texture: Texture; ready: boolean }`
(or an equivalent uniform object the scene can bind directly).

- **What it draws:** every visible text line of the current slide -
  headline, caption, detail - as its actual glyphs, white on transparent, at
  its real position and size. Position and wrapping come from the DOM, per
  rendered line (a `Range`'s client rects, or the element's line boxes), and
  the font from the element's computed style, so the mask is the words as
  laid out, not a box. Text whose computed alpha is 0 is not drawn.
- **The halo:** it must be fully 1 out to at least 2 device px beyond every
  glyph edge, including the 13 px detail line, because that is what the
  story check's `glyph` figure measures (*my call:* `glyph` stays the only
  enforced contrast figure; `box` counts empty corners of the line box that a
  letter-shaped halo by design does not clear). Then the glyphs are blurred (`ctx.filter = 'blur(...)'`) by a
  radius proportional to the line's font size, then their coverage is
  boosted so the glyph cores are 1 and the halo falls to 0. *My call:* blur
  radius about 0.22 x font size, so the headline's halo is wider than the
  detail's in proportion - tuned by eye at 1150 x 700 so a halo reads as
  hugging the word and never as a band.
- **Resolution:** half the drawing size in each dimension (*my call*), one
  channel's worth of data in an RGBA8 canvas texture; under 1 MB at 2560 x
  1440. Linear filtering.
- **It follows the text's entrance** (*my call*, from the builder check).
  Each line rises in over about 770 ms and the headline counts up over 850 ms
  (2,000 ms on `hours`); a halo painted at the settled layout would sit off
  the words, or pop in at full strength, for that second - the very kind of
  visible artefact this change removes. So while any line is animating the
  mask is redrawn every frame (half resolution, a few lines of text: cheap),
  each line's halo scaled by that line's own computed opacity, and the
  redrawing stops once every line has settled.
- **Otherwise it updates** when the text is shown (`onTextShow`), on resize,
  and on slide change - never per frame. Measured under CLAUDE.md's two-frame
  rule: after `onTextShow`, wait two animation frames before measuring, and
  keep a follow chain that always measures at least once however late the
  frames land (the blossom walk's `follow`/`measureSoon` fix). While no text
  is shown the mask is empty.
- **Freed** when the story closes (canvas width 0, texture disposed).

### Each scene

Every scene's art fragment shaders sample the mask at the fragment's screen
position (`gl_FragCoord.xy / uRes`, or the varying the scene already has) and
fade that art toward transparent by it:

- **Additive light** (strands, sparks, dots) is multiplied by `1 - mask`.
- **Opaque art over a ground** (the pond's ink, the blossom wood and
  blossoms, the closing mountain's lit edge, chart bars) is mixed toward
  that scene's own ground value at that pixel by `mask`, so the ground shows
  through. A ground that is itself drawn (the blossom sky, the aurora behind
  the mountain) is not masked - it is the thing revealed.
- Where 4.5:1 is not reached with the halo alone (a dense additive pile next
  to a glyph), the scene may steepen its own use of the mask (a power or
  threshold on `mask`) - never a box and never a darkening.
- The rectangle dimming code is removed from the nine scenes that have it
  (`course`, `first`, `month`, `newprojects`, `output`, `peak`, `projects`,
  `streak`, `years`), along with `lineRects`, `capFor`, `placeRects` and the
  `.wrapped__*` class lookups if nothing else uses them. `week` and `closing`
  carry their own box dimming too (`closing` through its own `uLine`, `uSoft`
  and `uDim`), so eleven scenes lose box code; the builder confirms the list
  against the source. Every scene applies the mask, including `hours`,
  `bigday`, `timer` and `equivalent`, so the look is the same on every slide.
- **What is ground and what is art** (*my call*). Ground is the flat or
  painted backdrop a slide is set on: night, paper, the pond's white water,
  the blossom sky. Light and objects are art: strands, sparks, stars, ink,
  blossoms, wood, bars - **and the closing aurora**, which is light, so it
  fades to night under the letters like every other light. Where a scene
  computes ground and art in one expression, splitting them in the shader so
  the art can fade to the exact ground at that pixel is in scope; fading to
  a constant colour over a non-flat ground is the approach-A failure and is
  not acceptable.
- **The blossom walk's own under-text fade goes entirely.** The user, of the
  current build: *"also remove the slight fade that the blossom slide still
  does. i can see it, just barely."* That is the sky lift toward `#8cbaef`,
  the wide `QUIET` wood fade and the lightening of blossom centres and leaves
  - all three are removed. The sky under the text is the plain sky, and the
  only change there is the letter mask fading the art to it (ink on
  `#4f8fdc` is about 5:1).

### Constraints carried from CLAUDE.md

- One WebGL context; nothing allocated per frame; `frame()` stays as cheap -
  one texture sample per fragment is the whole cost.
- Light is dots or strands; abstract, never photoreal; no plates, scrims,
  vignettes or text shadows.
- The reduced-motion still waits two animation frames for the text.
- `warmUp()` keeps compiling every program against a render target.
- Contrast is checked animated **and** `--reduced-motion`.

## Verification

- `scripts/wrapped-story-check.ts` at 1150 x 700, 1900 x 1000 and 2560 x
  1440, animated and reduced: every line at least 4.5:1, no new failures
  beyond the standing GROUND/LEAK items, and the course hold within its
  budget.
- One capture of every slide at 1150 x 700 with the text shown, looked at by
  eye: no rectangle or straight edge near any text, the halo hugging the
  words, and the art clearly continuing right up to the halo.
- A unit check for `textMask.ts`'s pure parts (radius from font size, line
  positions from rects) where there are any.

## Left to the builder

- How the mask is bound in each shader (a shared GLSL snippet beside
  `QUIET` in the blossom walk is the natural shape).
- The exact blur radius and coverage curve, tuned by eye within the
  anti-goals above.
- Order of scenes; how to share the mask uniform objects so a resize updates
  every bound material at once.
