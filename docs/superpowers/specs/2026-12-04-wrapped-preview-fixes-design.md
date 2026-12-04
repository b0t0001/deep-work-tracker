# Wrapped: the 12/04 preview fixes

Design for the round of fixes the user raised after running Wrapped in the
preview on 12/04/2026. Six items. One of them — a new slide-to-slide
transition — is a new file that every slide uses, and is the only piece here
with real design depth. The rest are corrections to scenes that already exist.

Read `CLAUDE.md`, "The 3D stage and palette C", first. Everything there still
holds: light is dots or strands, nothing darkens the text, art takes most of
the screen, `introMs` ≤ ~3 s, colours cleared as sRGB hex.

## Intent and the why

Wrapped is a December-only story inside the Analytics tab. The user is its
only reader and has been reviewing it slide by slide in the preview. These six
items are all things they looked at and could not read — either the picture
lies about the data, or the motion is illegible, or the slide is dead.

The why behind nearly all of them is the same: **a frame should be readable
without being explained.** Three of the six are cases where two things are
drawn on top of each other and neither reads.

## Goals

- The move between slides reads as one camera move, never as two pictures
  cross-faded.
- The fireworks slide opens on something a viewer can follow, and its fireworks
  obey the physics the scene is a photograph of.
- The week slide reads as audio, not as a filled area chart.
- Slide 11 draws, and responds to Back and Next.

## Non-goals

- No new slides, no new data, no change to any figure the story states.
- No change to the text, wording or layout of any slide.
- Not a performance project: the per-frame budget is unchanged and nothing
  here is expected to move it, except slide 11, which can only improve.

## Anti-goals

Things that would make this a failure even if it technically worked:

- A transition that spikes the frame's brightness. The user cut the old warp's
  burnout on 12/04 — *"it's too like flashy, yk? i need something buttery
  smooth."* No bloom, no hot light, no white flash, no speed streaks. The mean
  luminance may only ever walk between the two scenes' own levels.
- A fireworks slide with no low bursts. The user likes them — *"i like the
  occasional low firework heights"* — the complaint is only that they break
  below the waterline.
- A week slide whose flyby you cannot stop looking at long enough to read the
  number. The art serves the figure.

## Constraints

- One `WebGLRenderer` for the whole story. Never create a second GL context.
- Mid-transition the host already renders both scenes to textures and hands
  them to the transition as `from` and `to`. A transition gets the **incoming**
  slide's palette (verified at `Stage.tsx:525`), so `palette.headline` is the
  next slide's accent without any extra plumbing.
- Back replays the same transition forward. A transition must be a pure
  function of `progress`, or Back looks wrong.
- Text contrast of at least 4.5:1 over every scene, held by composition or by
  a scene dimming its *own* light under measured text lines — never by a plate.
- `scripts/wrapped-story-check.ts` and the per-slide checks must still pass.

## Approaches considered, for the transition

The current `warp` is a dolly with a cross-dissolve two thirds of the way
through. The user: *"the transition between all the slides is still weird. it
just doesn't look good we're probably gonna have to do a new one altogether."*
The fault is the dissolve — two busy 3D scenes at 50% each read as a glitch,
not a move, whatever the camera is doing around them.

**A. Colour-match zoom.** The user's own suggestion: *"maybe do one where you
zoom in on the color that's closest to the colors of the next scene."* Take the
incoming slide's accent, find the patch of the outgoing frame nearest to it,
and push the camera into that patch until it fills the screen. The incoming
scene opens out of that same flat colour. At the handover there is one colour
on screen and therefore one picture. Costs a small search of the outgoing
frame, and needs a fallback for when no patch is near enough.

**B. Iris in the incoming colour.** A soft-edged field of the next slide's
colour grows from a point and swallows the frame; the scene is revealed inside
it. Always works, needs no analysis. Reads as a graphic wipe rather than a
camera move, which is a step away from the cinematic register the rest of the
story is in.

**C. Fly the outgoing slide off.** Keep the dolly, drop the dissolve: the
outgoing scene scales past the camera and off the edges, revealing the incoming
already at rest behind it. Simplest, and fixes the double image. But every
transition is then identical and carries nothing of either slide.

**Chosen: A**, picked by the user on 12/04. B's behaviour becomes A's fallback
rather than a separate transition, so there is still one file. C is dropped: it
solves the stated fault and nothing else, and the user asked for A by name.

## The design

### 1. `transitions/match.ts` — the colour-match zoom

Replaces `warp` as the default. `warp.ts` is deleted, not left behind;
`course.ts`'s `transitionIn = 'ink'` is unaffected and `ink` stays.

**Finding the patch.** At construction, once, not per frame:

1. Render the `from` texture into a 16×16 render target with a fragment shader
   that writes the perceptual distance from each tile's mean colour to the
   target colour, where the target is the incoming slide's accent
   (`palette.headline`).
2. `readRenderTargetPixels` once — 256 pixels, about 1 KB. One readback per
   transition, never per frame.
3. The best tile's centre is the zoom centre. Its distance is the confidence.

Distance is compared in a perceptual space (Oklab, or at minimum linear RGB
weighted for luminance), not in sRGB bytes, or near-blacks all read as equally
close to everything and the centre lands at random on the night slides.

**The move.** `progress` 0 → 1 over the duration:

- The outgoing scene magnifies about the chosen centre, accelerating, so the
  chosen patch grows to fill the frame. Scale is never below 1 — a scale under
  1 samples outside the picture and paints a black border, which reads as a
  frame dropping in. This rule carries over from `warp` and is not negotiable.
- As the patch fills the frame, the outgoing scene is mixed toward the flat
  accent colour, reaching it fully at the handover. By then the screen is one
  colour, so there is no second picture to see.
- The incoming scene opens out of that flat colour, demagnifying from a scale
  above 1 to rest, decelerating. The last third is the arrival settling.

**The fallback.** When the best tile's distance is past a threshold — no patch
of the outgoing frame is near the incoming accent, which will happen going from
a night slide to a paper one — the centre falls back to the frame centre and
the move becomes B: the flat colour grows from that point rather than being
zoomed into. The user sees a slightly plainer move, never a wrong one. The
threshold is the builder's to set by measuring all thirteen transitions.

**Brightness.** The flat colour at the handover is the incoming accent, which
on some slides is brighter than either scene's mean. The mix toward it must be
weighted so the frame's mean luminance stays between the two scenes' own means
throughout. This is the anti-goal above and must be measured, not eyeballed:
sample the mean luminance across the transition and assert it never exceeds
`max(meanFrom, meanTo)`.

### 2. `first` — the opening 500 ms

The user: *"it's too jerky and i got no idea what's going on. change it to the
first 500 ms to just following a firework trail up into the sky, and only then
does it zoom out during the explosion."*

Today the hero shell breaks 70 ms after the slide appears (`PRE = CYCLE +
0.33`), so the camera is inside the explosion before the viewer has registered
there is a scene — and the file already concedes the drone shot "spends the
whole time under the transition's smear." Two pictures again.

- Shift the clock so the hero breaks at **500 ms**, not 70.
- For the first 500 ms the drone camera tracks the **rocket head**, which the
  vertex shader already computes as `mix(from, apex, 1 - (1 - k)²)`, instead of
  parking on the apex. Tight enough that the trail is the subject and climbs
  out of the bottom of frame.
- At the break, the existing pull-back runs unchanged to the wide shot. Total
  `introMs` stays at 3.0 s.
- The camera's path from tracking to pulling back is continuous in position and
  in its first derivative. A discontinuity there is what "jerky" means.

This only reads if the incoming transition is off screen by 500 ms. `match`'s
duration must therefore be at or under 500 ms, or `first` must hold its drone
shot until the transition ends. **The builder's call, but it must be one or the
other, stated in the report, and verified by eye in the preview** — the shoot
harness cannot photograph an intro (see below).

### 3. `first` — fireworks that break above the water

The user: *"it kinda seems like the fireworks are launching like in the water
sometimes? like it's overlapping... the 'bloom' literally goes over the water."*

The horizon is at `HORIZON = 0.778` and each shell stores `lift = HORIZON - y`,
its break height above the shore. The bloom reaches `lift - r` at its lowest.
Four of the sixteen in `SHOW` fail:

| shell | lift | radius | lowest ember |
| --- | --- | --- | --- |
| `y 0.68, r 0.14` | 0.098 | 0.14 | **−0.042** |
| `y 0.66, r 0.16` | 0.118 | 0.16 | **−0.042** |
| `y 0.63, r 0.16` | 0.148 | 0.16 | **−0.012** |
| `y 0.66, r 0.11` (willow) | 0.118 | 0.11 | +0.008, then droops below |

Negative is below the waterline. Because the lake mirrors the same bloom, the
real one and its reflection meet at the shore and fuse into a single mass
straddling it — which is the "overlapping" the user sees. The rockets are fine:
they launch from `y = 0`, which in this space is the shoreline.

The rule is physics. **Every shell's lowest ember stays above the shoreline.**
Not just the sphere: willows have the highest gravity of the three kinds
(`PHYS[WILLOW][1] = 0.07`) and nine-second strands, so their embers fall well
past the sphere's own radius. The floor is computed per shell from its radius,
its kind's gravity and its life, and `SHOW`'s `y` values are raised to clear it.

Low shells stay low — that is the look the user likes. They move up only as far
as the floor requires, and the frame's composition is otherwise unchanged.

`scripts/wrapped-check.ts` gains an assertion over every entry in `SHOW`, so
this cannot come back the next time someone tunes the composition.

### 4. `week` — audio, not an integral

The user: *"the audio waveform should stretch through the entire thing, and i
want a flyby of each waveform. i want it to look like audio, not an integral."*

- **Drop the fill.** Each ridge currently has a filled body under its curve
  (`aB.z` flags the underside; `pass(w, fill)` emits both). The fill is the
  "integral". Ridges become strokes only. The occlusion the fill was doing —
  near ridges hiding far ones — has to be kept some other way, by depth rather
  than by an opaque body, or the stack turns into a wire tangle.
- **Fill the frame.** The waterfall currently recedes into a wedge and leaves
  the top left empty. It spans the full width and height.
- **The flyby.** My call, stated as mine, for the builder to correct if the
  picture argues otherwise: the intro flies the camera along the stack from
  week 1 to week 52, each ridge passing the camera in turn, and settles into
  the resting wide view. Under 3 s, as every intro is. The biggest week stays
  highlighted and its label stays legible at rest.

The slide's figures (`weekRidges`, `ridgeHeight`, `ridgeCurve` in
`shared/wrappedScenes/week.ts`) are correct and do not change. Note that
`textLines` and `MAX_LINES` also live in that file and are imported by
`Stage.tsx` and by three other scenes — do not move or rename them.

### 5. `newprojects` — thin the dots unevenly

The user: *"still too many dots towards the bottom on the lantern slide. cut
the density by like 50%, but don't make it uniform."*

A build on `wr2-sparse` already took the haze from 16,000 motes to 4,000, but
thinned it evenly and the user has not seen it. This is a follow-up on that
branch, not a fresh start: cut the remaining density by about half **in the
lower band specifically**, and leave the thinning uneven — clumps and gaps,
not a uniform scatter at lower density. Lanterns, glow, per-hero dust and the
labels are untouched.

### 6. `course` — slide 11 is dead

The user: *"slide 11 just doesn't show anything rn and i can't control it."*
Slide 11 is the shan shui.

The cause is almost certainly the aurora bug again, several times larger.
`PAPER_FS` calls `skyline` about fourteen times; GLSL inlines every call, and
each `skyline` is four `summit` calls plus a four-octave `crag`, so the
program carries on the order of 170 copies of the noise function. `course.ts`
compiles synchronously on its first `renderer.render()` — `compileAsync`
appears only in `closing.ts`, which is where this was fixed once already. A
multi-second block on the main thread explains both halves of the symptom:
nothing draws, and Back and Next do not answer either.

The shan shui is being rebuilt on `wr2-course` for separate reasons (the user
rejected its look on 12/04 — too angular, too smooth, wrong colour). This adds
two requirements to that rebuild rather than being its own task:

- **Compile off the main thread**, via `renderer.compileAsync`, as `closing.ts`
  does.
- **Do not write one monolith.** Count how many times `main()` calls an
  expensive function — each call is a full copy at compile time. Loop over
  repeats instead of unrolling them. Aurora went from 4,091 ms to 310 ms by
  looping alone, and this shader is larger than aurora was.

The rebuild's report must state the measured first-render time.

## What is left to the builder

- Every number not fixed above: the transition's duration, its easing curves,
  the fallback threshold, the 16×16 search grid's size if 16 proves wrong, the
  flyby's path and pacing, how much each shell's `y` moves.
- Which of the two ways the `match`/`first` timing is reconciled.
- How `week` keeps near ridges in front of far ones without an opaque fill.

## Verification

- **The shoot harness cannot photograph an intro.** The page does not render
  during the harness's arrival loop, so a scene's clock reads about 16 s on the
  first drawn frame. Every `--times` capture is of the settled hold. Items 2
  and 4 are intro work and **must be verified by eye in the preview**; a
  `--times` capture of them proves nothing.
- The transition's luminance claim is measured, not eyeballed, across all
  thirteen transitions.
- `scripts/wrapped-check.ts` gains the shell-floor assertion.
- `npm run typecheck`, `npm run lint`, `npm run build` and
  `scripts/wrapped-story-check.ts` all pass.
- A night slide's corner pixel still reads (11,12,16) within 3.

### 7. `years` — tree rings, not four black holes

The user, 12/04: *"it's very unrealistic to have four black holes next to each
other. That makes no fucking sense."* They are right, and the objection is to
the object, not the layout: four bodies of different size, labelled and
readable at once, is what makes the slide work. Asked whether to swap the
object or leave space altogether, they chose to leave space — the story
already carries a galaxy (`hours`) and the Analytics tab a constellation, so
a third cosmic frame reads as a default rather than a choice.

The slide is a **trunk in cross-section**, and each year is one growth ring
whose **width** is that year's hours.

**Why this and not the alternatives.** A core sample and a stack of notebooks
were the other two offered. Rings win because the physical fact and the datum
are the same fact: a tree really does lay down a wide ring in a good year and
a narrow one in a lean year, so nothing is being illustrated by analogy. It is
also the only one of the three that absorbs the awkward number — see below.

**It handles the down year honestly.** 2026 is 1,007 h against 2025's 1,070,
so every "it grew every year" visual has to either shrink at the end or lie.
On a trunk a narrower ring after a broad one is not an error, it is the thing
rings are read for. Draw it as it is.

**Four rings is correct, not a simplification.** The history starts in 2023,
so the stem is four years old, and four rings around a pith is what a real
four-year-old stem looks like.

**The anatomy, researched rather than guessed** (Arizona LTRR):

- A ring is pale **earlywood** closed by a sharp dark **latewood** line. The
  boundary is that contrast — the last dark cells of one season against the
  first pale cells of the next — and on a true ring it is sharp the whole way
  round. Gradual or interrupted boundaries are what a *false* ring looks like,
  so do not soften them.
- **Rays** run radially outward across the rings as fine lines. They are a
  real and prominent feature and the picture looks wrong without them.
- Ring width is the datum; it is **width, not area**. The outer rings enclose
  more area simply because the circumference is larger, and that is fine.

**Constraints.** `4.4x` and its detail line are unchanged: the ratio of the
outermost ring's width to the innermost's *is* 4.4, so the picture states the
headline directly. Wood is pigment and grain, not speckle, and not dots of
light — the dots rule governs light, and this is a lit solid. It must not read
as a second `course`: that slide is already ink on paper, and two paper
landscapes in one story is the clash to avoid. Ground and headline colour are
the builder's call within palette C, stated as theirs.

### 7a. `years` — abstract, not a photograph of a stump

The first build followed section 7 and researched real end grain, and the
result looked like a photograph of a stump. The user, 12/04: *"the tree ring
looks too much like an actual tree. it should be more abstract. remember, you
are not very good at creating realistic looking things."*

This is a general rule, not a note about one slide, and it is now in
`CLAUDE.md`: **research the reference for structure and behaviour, then render
it in the story's own graphic language.** The research instruction on its own
produces photorealism, which lands in the uncanny zone and reads as cheap CGI.
Every other slide in the story is strands, dots or lines on a flat ground -
the stump was the one photographic object in it, so it was out of step with
its neighbours as well as with what we are good at.

**The treatment, chosen by the user from three:** ring boundaries as fine
drawn lines, the wood implied by dense **radial strands** rather than by
texture, flat palette-C colour on night. It reads as a drawing of a
cross-section, and it speaks the same language as `first`'s firework strands
and `week`'s waveforms.

Everything in section 7 that is about **data** stands unchanged: one ring per
tracked year, width proportional to that year's hours, outer/inner = 4.4,
2026 drawn narrower than 2025, nothing propped to a minimum, and the picture
and the detail line fed from one source (`yearlyHours`, `ringWidths`).

**One thing the change fixes for free.** In the photoreal build the outermost
ring's outer edge was the *bark line*, which measured ~6% under its uniform
and, at two angles where a bark fissure sat, inverted the down year. An
explicit drawn boundary has no such ambiguity, so the picture becomes exactly
as measurable as the number beside it.
