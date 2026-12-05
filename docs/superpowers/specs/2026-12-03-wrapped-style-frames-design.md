# Wrapped, restart: one set of style frames, then build

Decided with the user on 12/03/2026. It replaces direction B
(`2026-12-03-wrapped-direction-b-design.md`) and the per-slide plan before it wherever they
disagree.

## Why

Round after round, the preview has read as a pile of unrelated pieces. The user's verdict on the
last one was: *"this entire thing just doesn't look good... it definitely doesn't feel cohesive"*.

The specific complaints:
- the sphere is dim and colourless;
- the fireworks lack colour;
- the text has heavy dark shadows behind it (*"look how many shadows there are"*);
- the Voyager record is unreadable (*"i got no idea what the voyager thing is doing"*);
- the bars were blurry, four times over. That bug is now fixed (15e9fb1).

The cause is the process, not the engine. Five agents each styled their own scenes, and none of
them saw the whole set before building. Three separate darkening layers kept the text readable,
and their stacking produced the shadows. The defaults were gold on near-black, which drained the
colour. The slideshow itself works:
- scenes load and fall back cleanly;
- the white-flash transition and Back replay work;
- the figures are right.

## What stays the same on every slide

These are the user's words: *"the type and the colors should stay the same. the colors don't have
to be exactly the same, but it should be the same palette"*.

### Type

The current Wrapped type is kept unchanged on every slide:
- face: Archivo;
- the headline, caption and detail sizes and weights;
- the text box position.

### Palette C, "night and paper with shared hues"

This was the user's pick from three. There are two grounds and one shared set of hues, and each
slide picks the ground its art needs.

| Role | Colour |
| --- | --- |
| Night ground | `#0b0c10` |
| Paper ground | `#f3efe6` |
| Ink (text and line on paper) | `#16181c` |
| Light (text on night) | `#f2f4f7` |
| Hues | pink `#ff3d8b`, orange `#ff8a1f`, yellow `#ffd23f`, cyan `#2ec5ff`, cobalt `#1f4fd1` |

Rules for using it:
- Tints and shades of these are fine, and so is mixing them.
- A colour from outside the set is not.
- The headline's accent comes from the hues.
- Defined once, in code, and read by every scene. No scene keeps its own copy.

## Rules every frame must meet

These come from the user's rejections this week:

- **No darkening behind text.** No plate, scrim, veil or text shadow. The composition leaves the
  text box clear instead, and the text still reaches 4.5:1 against what is actually behind it.
- **No dim or colourless slide.** Every slide shows hues from the palette at real strength.
- **A different art style per slide is welcome**, as long as it holds to the type and palette
  above. *"i just want cool different art styles for each slide... they just still have to be
  cohesive though"*.
- **Motion:**
  - no cuts every fraction of a second;
  - not everything a fluid simulation;
  - realistic fire or ink spill is welcome where it fits, and must look real;
  - 3D only where it can look Blender-quality.
- **No Rui Huang copy, and nothing like the mixed-media reel.**
- **Research the real thing.** When a slide nods to something real (fireworks, 山水, a record),
  find video or images of it first and match them. *"whenever i mention a scene, i need you to
  search up a video of what it actually looks like and then try to recreate it"*.
- **No obvious statements**, and nothing that needs explaining to land.
- **Charts are crisp HTML**, never a stretched raster.

## What the user liked, to carry into the set

- the Matrix words on `output`;
- the fireworks on `first`, once they have colour;
- 山水 on `course`, after the reference image the user sent
  (`notes/wrapped-frames/shanshui-reference.png`);
- the moon rising on `peak`;
- the white light flash between slides.

These ideas are redrawn into the palette rather than kept as they are.

`week`'s Voyager record is the user's own idea, but they could not read it. The frame has to make
it obvious at a glance, or propose something else.

## Approaches considered

1. **Restyle in place.** Keep every scene and swap in the palette. It is fastest, but it keeps
   five sensibilities, so it would still read as a collection.
2. **Style frames first, then build (picked).** Keep the engine and data, and discard every
   scene's look. One designer draws all slides as one set; the user approves the set; then each
   frame is built.
3. **Full rewrite.** It would also redo the engine, and nothing the user has complained about
   lives there.

## The plan

### Phase 1: frames

One designer, a fresh agent unanchored by the old scenes, makes a still frame for every slide
`buildWrapped` produces for 2026 (14 today):
- each frame is 1600x900;
- it uses the real headline, caption and detail text from the real data;
- each frame has one line naming its art style and the reference it nods to.

They are delivered as one contact sheet, plus each frame full size, for the user to judge side by
side. The frames can be made by any means that is fast:
- SVG, canvas or a three.js still;
- a quick spike, not production code.

Frames whose look depends on motion (fireworks, Matrix) also get a two-line motion note.

The user approves the sheet, or marks frames to redo. Nothing in Phase 2 starts until it is
approved.

### Phase 2: build

Each approved frame is built as a scene against the existing scene contract. The scene agents may
do this in parallel, but they build to the frame and do not restyle it. Each build is checked:
- a capture beside its frame;
- in the preview, live, at 1600x900.

The palette module and the removal of the plate, veil, `calm()` scrim and text shadows land in the
host first, so every scene inherits them.

## Kept as is

- the Stage, the scene and transition contract, and the fallback on load failure;
- the warp transition's white flash, and Back replaying it;
- `shared/wrapped.ts` and its figures and checks;
- the December-only rule;
- reduced motion shows stills;
- nothing draws while hidden;
- about 2 ms of CPU a frame per scene;
- no new dependencies.

## Non-goals

- No new slides and no new figures.
- No change to the dashboard or the rest of the app.
- No AI.

## Decided by the user

- **Wrapped ignores the Settings accent** and uses only the fixed palette (12/03/2026, *"Yes, fixed
  palette"*). The rest of the app still follows the accent. The CLAUDE.md line about Wrapped
  taking three fills from the accent is superseded once this lands.

## Settled for the builder (the manager's calls, open to the user's correction)

- **The palette covers the chrome too.** The progress bars, Back/Next, the `3 / 14` count and
  Close all use Light on night and Ink on paper. Text on paper switches to Ink, as the `has-paper`
  class already does for `course`.
- **Figures come from the real history.** Run `buildWrapped` in the preview, which is a copy, and
  capture through CDP. A fixture is not used, because the frames must show what the user will
  actually see.
- **The frames are a look reference judged by eye.** A build passes when the user, shown a capture
  beside its frame, agrees it is that frame. There is no pixel diff.
- **Delivery:**
  - `notes/wrapped-frames/` holds each frame and `sheet.png`;
  - the sheet is sent to the user as a file;
  - Phase 1 ends there, as a hard stop.
- **Research.** Agents cannot watch video. Pull frames from footage instead: draw the
  `<video>` onto a canvas in the built-in browser and save a contact sheet, as was done for the
  Instagram reel. Stills and web search fill in the rest.
- **Looks win over budget, within reason.** A scene may spend up to about 4 ms a frame, since
  Wrapped runs full-window in the dashboard. Prefer a shader or a baked loop over a large particle
  simulation. Never lower the resolution to fit.
- **The white flash on a paper slide fades into the paper**, which is near-white already.

## Revisions after the first sheet (12/03/2026)

The first sheet (`notes/wrapped-frames/sheet.png`, a028c65) passed on cohesion: *"not bad for the
cohesion"*. Six slides change. These are motion pieces, so each is built first as a throwaway
prototype and shown to the user running, not as a still.

| # | Slide | Was | Now |
| --- | --- | --- | --- |
| 01 | hours | star trails | **A spiral galaxy whose stars pop in.** It is tilted toward the viewer on the night ground. Every 2026 session is one star, popping in in date order with a small flash, so the galaxy fills in the way the year did. Each arm is one of the biggest projects, in a palette hue; smaller projects are white, and the core is warm. It turns slowly after the intro, bright and in full colour. *"i also still want the star popping up effect on the 1st slide... a spiraling galaxy"*. |
| 07 | bigday | Rothko field | **A real ink spill on the paper ground**, organic and fluid, with no rulers or strips. The stain's area is 15/24 of the page. *"the ink spill should look like an actual ink spill, but the area is 15/24 hours"*. |
| 08 | streak | seal stamps | **Steel-wool photography** after `notes/wrapped-frames/steelwool-reference.webp`. A spinning burn draws one loop per streak day, 34 in all, and the long exposure keeps every loop, so they build into a glowing orb. Each loop's brightness and spark shower follow that day's hours. Sparks arc, fall, bounce and skitter along dark rock lit only by them. It ends with a final burst, then the orb holds with embers dropping. Palette orange and yellow, burning white-hot. *"THAT looks fucking awesome... electrifying"*. A second reference, `steelwool-reference-2.webp` (*"make it look kickass"*), sets the spark character: a few thousand hair-thin streaks thrown off tangent to the ring and bending under gravity into tall parabolic arches that fill most of the frame; a near-white core ring with a soft glow, the orange deepening outward along each streak; a horizontal smear of light through the ring where the burn moved; and a carpet of sparks on the ground line that splash and skitter sideways. Each streak keeps its whole path, as in a long exposure, so the frame grows denser over the slide rather than showing moving dots. **Shape, the user's pick: an orb with a ring-bright rim.** The 34 loops are stacked at turning angles into an orb, seen nearly face-on so its rim burns like the ring in the second reference, with that reference's arches and ground carpet around it. |
| 10 | output | flat digital rain | **The Matrix words in 3D again**: columns of real task words falling at many depths, with perspective and depth fade, and the camera drifting through them. Cyan, cobalt and pink, with white heads. *"i want the 3D-ness of the matrix text back"*. |
| 12 | timer | sand bottle | **The granular LiDAR hourglass** from the deleted `longest` scene (in git history), brought back and recoloured to the palette. *"i liked the granular lidar thing of the hourglass that we had"*. |
| 13 | equivalent | 正 neon tally | **An Interstellar-style tesseract.** It is a lattice receding into darkness in every direction, and each cell is one 8-hour workday: 127 lit, the 0.1 just kindling, the rest dark. Each cell holds the timer distilled to its essence: a thin ring of light caught at a different point of its countdown, with no window chrome. Each ring's arc is stretched along the time axis into fibres of light, so the corridors are made of countdowns, the way the film stretches the bookshelf's moments. The camera drifts down a corridor, then pulls back to show the lit block in the void. Amber and gold (palette orange and yellow) on night, with fog for depth. Before building, pull frames from the film's tesseract scene. *"make it look awesome and cohesive and not just a literal copy and paste of the timer window"*. |

The other eight frames (first, projects, newprojects, month, week, peak, course and closing) stand
as drawn.

## Settled in the motion prototypes (12/03/2026)

The six revisions were built as throwaway pages in `notes/wrapped-frames/proto/` and iterated
with the user until approved (*"build them"*). **Each prototype page is the reference for its
scene**: build to it, not to the table above, where they disagree.

| # | Slide | What the user settled |
| --- | --- | --- |
| 01 | hours | **Dots only, in 3D, many arms.** A point-cloud spiral of sharp dots (about 4-6 arms with spurs) with a thick bulge and real depth, turning slowly. Warm core, cool white-cyan arms, a few pink dots. No glow fields, washes or painted dust (*"use dots instead for everything, not just flat patches of gray. that's not allowed"*). Projects do not colour the arms. Sessions pop in as small flares. Background stars drift only slightly. |
| 07 | bigday | **Black ink on rough paper.** Ink `#16181c` on paper, wicking through a rough fibrous surface: torn jagged front, feathering, dry pits and islands, splatter reaching toward the text. Area exactly 15/24. Cobalt headline. |
| 08 | streak | **As first built**, on night (*"geniunely looks electrifying"*). |
| 10 | output | **Endless fast flight** through 3D word rain filling the whole frame; the rain is dimmed only in a tight margin around each text line, just enough for 4.5:1. |
| 12 | timer | **All 60 minutes drain, then the glass flips and runs again, forever.** Sand always conforms to the glass. Twice the LiDAR dots. Larger, on night. |
| 13 | equivalent | **An endless smooth flight through the tesseract**: long straight runs, rare gentle turns, a little faster than first built. Rings of light stacked along the beams with uneven, clustered density (busy corridors, bare stretches). No count is encoded; 127.1 is the fun figure in the text. **The text-contrast rule is lifted for this slide by the user** (*"i don't even care about visibility of the text"*). |

Rules learned across the set:
- **Visuals take most of the screen.** No wide empty or faded band beside the text (*"less dark
  fade for the text. the visuals should take up a bigger chunk of the screen"*). Where contrast
  needs it, art is dimmed or capped only in a tight margin around the text, never by a plate.
- **Light is made of dots or strands, never flat patches.**
- **Nothing that needs explaining**: the hourglass's part-drained 54.4 min was cut for this.

## Left to the builder

- which ground each slide uses;
- each slide's art style;
- how the hues are distributed across the set.

All of these come back to the user through the contact sheet.
