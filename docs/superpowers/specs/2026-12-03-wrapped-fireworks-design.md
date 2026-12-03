# Wrapped: fireworks behind the first-session slide

Follows the unit-scenes design. Same renderer and scene interface.

## Why

The slide "PS Draft 15 Ending was your first session of 2026" is about the year starting. The
user: *"because this session was close to new year's, wouldn't it be awesome if it had
fireworks as the background? this can be a dark background as well. make it awesome, make it
cool, make it a little 3D too."*

## What the user decided

- Fireworks, every year, whatever the first session's date (option A). The slide is the
  year's start, so New Year's fireworks always fit.
- A dark slide.
- Awesome, cool, a little 3D.

## Approaches considered

- **A scene in the shared Wrapped renderer (picked).** Particles in three.js: shells rise,
  burst in 3D shells of sparks that fly toward and away from the camera, fall under gravity and
  fade, with additive blending so overlapping sparks glow. Spectrum colours, a few bursts
  overlapping.
- **2D canvas particles.** Rejected: "a little 3D" is the ask, and the renderer is already
  there.
- **Only near New Year's (option B).** Rejected by the user.

## Design

- One more scene module on the scene interface (`init / frame(t) / still() / dispose`),
  chosen for the `first` slide.
- **Spark trails** come from the same faint-afterimage trick as the sky's motion blur, or from
  short streak sprites, whichever looks better.
- **Text stays readable:**
  - the headline sits left;
  - bursts favour the right and upper area, or the scene dims behind the text block;
  - text holds 4.5:1.
- The headline takes a spectrum colour, as on the other dark slides.
- **Reduced motion:** one still frame mid-burst. **Hidden:** draws nothing.
- **Budget:** a capped particle count, one draw call for the sparks, and the `--live` probes
  as for the rest of Wrapped.

## Left to the builder

Burst count, shapes (peony, ring, willow), timing, palette within the spectrum, and how much
depth.

## The opening shot (approved 12/03/2026)

The user: *"imagine this like a drone that's like following the firework as it goes up for a
short time, and then changes perspective to watch the whole show"*. Only after that do the
other fireworks start and the headline pops in.

- **The chase (~1.2 s):**
  - the camera starts low and close behind and beside the first shell;
  - it follows the shell up, lagging slightly so its trail streams past the lens, with a
    little handheld drift.
- **The pull-back (~1 s):**
  - at the burst, the camera eases out and arcs round to the wide shot;
  - the first burst's sparks fly past it as it goes.
- **The show:** at the wide shot the other shells start launching, and the headline, caption and
  detail pop in, staggered.
- **Skipping:** a click or arrow press during the intro jumps to the wide shot with the headline
  showing. It does not advance to the next slide. Once the intro has finished, a click advances
  as normal.
- **Replay:** stepping Back onto the slide replays the intro, since leaving it disposes the
  scene.
- **Reduced motion:** no intro, just the wide shot mid-show with the text already in place.
- **Left to the builder:** the exact camera curve, easing and timings.
