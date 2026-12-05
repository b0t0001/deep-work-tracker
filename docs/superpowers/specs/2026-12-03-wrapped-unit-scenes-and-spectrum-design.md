# Wrapped: a 3D scene for the year's output, and a spectrum of colours

Follows `2026-12-03-wrapped-sky-and-week-design.md`. Same story, same builder.

## Why

The user wants Wrapped to keep getting more spectacular: *"im gonna keep asking for better &
better animations"*. The output slide (98,535 words written) is a number over a flat fill. Its
background should become a scene that fits the unit, in 3D, and the story should look like
Spotify's: *"we SHOULD use a spectrum of colors"*, not one accent.

## 1. Which unit the slide is about

The headline unit becomes **the one the most hours went into**, not the one with the biggest
count. By count, words win every year, because a word is a tiny unit, so no other scene would
ever be seen. The bars are already sized by hours. 2026 is still words. The headline figure
stays that unit's own quantity.

## 2. The scenes (the user's picks)

They are 3D, nice, and free to explore art styles. *"you can have one that's like lidar
dots"*. **At least one is LiDAR-style**: solid glowing dots, like the constellation's LiDAR
look.

| unit (`unitKey`) | scene |
| --- | --- |
| words | Matrix-style falling columns of glyphs in depth, spelled from the real task names of that year's word sessions |
| question, problem | "?" marks falling through space, flipping to "✓" as they land |
| slide, page | cards fanning and shuffling past in perspective, like a deck |
| component | parts assembling in wireframe, or as a LiDAR scan sweeping over them (a good candidate for the dots) |
| anything else | the unit's own word, as 3D tiles drifting |

## 3. Colour

- The accent-derived tones give way to a **fixed spectrum of vivid fills**: hot pink, lime,
  violet, orange, cyan and so on, one per slide.
- The palette is defined once in `shared/`. Text on each fill is chosen by `onAccent`, and
  `wrapped-check` holds every fill to 4.5:1.
- Dark slides (the constellation opener, the biggest week) stay dark, with a spectrum colour as
  the headline.
- The scenes use the spectrum too.

## Approaches considered

- **three.js, which is already bundled with the constellation (picked).** Real depth, fog and
  point shaders, and the LiDAR look already exists to borrow.
- **CSS 3D transforms / canvas-2D fake depth.** Rejected: it caps how good "3D" can get, which
  is the point of the request.

## Design

- **One WebGL renderer for all of Wrapped.** The sky, the week and every unit scene draw through
  it, swapping scenes per slide. That means one context, released on close. The Analytics
  constellation stays paused while Wrapped is open (as in the sky design).
- Each scene is a small module, chosen by `unitKey` with the fallback. They are lazy, in the same
  chunk as three.js.
- Behind the text:
  - takes no pointer events;
  - dimmed or kept to the side as needed to keep text at 4.5:1;
  - the bars and figures stay readable.
- **Reduced motion:** one still frame of each scene.
- **Hidden or minimised:** nothing draws.
- **Performance budget as the constellation:** re-run the `--live` probes with Wrapped open.
- The output slide's series and the headline-unit choice live in `shared/wrapped.ts`, checked in
  `wrapped-check`.

## Left to the builder

The art style of each scene beyond the table, the exact palette, timings, and which scene gets
the LiDAR look. The builder is expected to explore and to pick what looks best on screen.
