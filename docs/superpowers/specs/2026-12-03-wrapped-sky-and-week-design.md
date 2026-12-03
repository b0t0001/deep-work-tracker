# Wrapped: the constellation behind the opening slide, and the biggest week in its year

A small change to the Wrapped story (`components/Wrapped.tsx`, `shared/wrapped.ts`).

## Why

The opening slide states 1,017 h and the biggest-week slide states 49.0 h, each as a
number with nothing around it. The user wants each to show its context: what this year
added to the whole history, and where the week sat in the year.

## 1. The opening slide: the year joining the constellation

**What the user decided**
- The slide is **dark**. The headline takes the accent colour, like the other dark slides.
- The background is the **real constellation**, ported in, **rotating**.
- **Before and after:** every session before the year is shown dim from the start, then the
  year's sessions pop in bright, one by one, quickly, as a fast shimmer.
- A **little motion blur**.
- **Reduced motion is respected.**

**Approaches considered**
- **Reuse the real constellation's scene (picked).** Same geometry (`shared/constellation.ts`),
  same Galaxy shader, in a background mode.
- **A flat 2D copy on a canvas.** Rejected: it loses the glow and depth, which is the point.

**Design**
- Background mode of `Constellation`:
  - all time, the current project choice, Galaxy look;
  - no hover, legend, controls, ruler or wheel;
  - always turning, and it takes no pointer events, so a click still advances the slide;
  - dimmed enough that the text keeps 4.5:1 contrast.
- **Reveal**
  - Each star carries its order in the year; rows before the year count as revealed at the start.
  - A uniform drives the reveal, with the whole year in about 2 s, in date order. Because
    distance from the core is time, the year fills in as the rim growing outward.
  - A star pops with a short scale overshoot.
- **Motion blur:** each frame leaves a faint afterimage of the last (a translucent clear in place
  of a full one), so stars smear a little as they turn and appear.
- **Cost**
  - Only one constellation draws at a time: the Analytics panel's cloud pauses while Wrapped is
    open.
  - Wrapped's context is released on close (`forceContextLoss`).
  - Same lazy chunk, so nothing new loads outside Analytics.
- **Reduced motion:** the finished sky, still, with no turn, pops or blur.

## 2. The biggest-week slide: 52 weeks, with this one pointed out

**What the user decided:** option A.
- The year's weeks as bars of hours, rising left to right.
- Then a marker slides along and lands on the biggest week, which fills in the slide's contrast
  colour while the others dim.
- Dates along the bottom.

**Approaches considered**
- **Weekly bars (picked).**
- **A plain Jan–Dec line with a dot.** Rejected: it shows position only.
- **A calendar grid zoomed into the week.** Rejected: it repeats the calendar strip on the
  biggest-day slide.

**Design**
- The weekly series comes from `shared/wrapped.ts` and is checked by hand in `wrapped-check`.
- Motion is transform and opacity only.
- The marker travels from the start of the year, so a week near January still reads as a
  pointer landing.
- **Reduced motion:** the final picture.

## Constraints (both)

- Contrast:
  - text on solid fills uses onAccent;
  - never accent text on an accent tint.
- No `<title>` tooltips.
- Shots and probes run under `--reduced-motion`.
- Must read at 1150 and 1900 px, and in a small dashboard window.

## Left to the builder

Exact timings, the strength of the dim and of the afterimage, the marker's shape, and the
bar spacing.
