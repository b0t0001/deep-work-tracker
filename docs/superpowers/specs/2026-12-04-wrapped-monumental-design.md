# Wrapped: the years and month slides, made monumental (12/04/2026)

## Intent

Two slides in the Wrapped story are boring, and they are boring for the same
reason. The user, 12/04/2026: *"tree rings doesn't look awesome just yet"* and
*"the 'january is your biggest month' slide. still super boring. did we not come
up with a new idea for this one??"*

Asked what those two should make them feel, they said: **inevitable,
awe-inspiring, monumental - especially the years one.**

### Why they are boring

Every slide the user likes is a *scene*: an event or a place. Fireworks over
water, lanterns rising, a galaxy, an ink landscape. These two are **charts in
costume**. `month` is literally a bar chart. `years` is a radial bar chart, which
is why it reads as a dartboard - its own builder flagged that the centre "reads
as a bullseye".

### The unlock

**The caption already carries the comparison.** `month`'s detail line is
"162 h, against 91.6 h in an average month this year" and `years`' is
"229 h in 2023, 546 in 2024, 1,070 in 2025, 1,007 this year". The ranking is
*stated*. The art was drawing bars because of an unexamined assumption that the
picture had to carry the figures. It does not, and never did.

So both scenes stop encoding a ranking and start being a place.

### Why the pair does not repeat itself

Monumental has two axes and they get one each:

- **years ascends - or rather, descends forever.** Compounding. You are inside
  something with no end in the direction you are travelling.
- **month arrives.** Mass coming toward you.

Neither resolves. The fall is still falling and the storm is still coming when
the slide ends. That is where "inevitable" lives: not in the subject, in the
fact that the slide gives you no resolution.

### The answer to "how are you even making them"

Recorded because the user asked it of the mountains: there is no model and no
texture anywhere in this story. Every scene is geometry and a shader.

## Goals

- `years` and `month` each read as monumental and inevitable at a glance.
- Every figure still comes from `sessionRows`. No new IPC, no new query, no new
  dependency.
- Both hold the story's rules: night ground as given, nothing darkens the text,
  4.5:1 on every measured line, `introMs` <= ~3000 ms, a skipped intro eases in
  over ~350 ms, art takes most of the screen.
- Both stay inside the frame budget the story check enforces at 1150x700,
  1900x1000 and 2560x1440.

## Non-goals

- **Not a redesign of the story.** Twelve other slides are settled.
- **No new data.** `yearlyHours` already exists in `shared/wrapped.ts`.
- **No volumetric raymarching** for the storm, and no deep-zoom arbitrary
  precision for the fall. Both are how these ideas normally get expensive.

## Anti-goals - what would make this a failure even if it ran

- **Anything that could be mistaken for a photograph.** This is the rule the
  story has broken twice, most recently on the tree rings
  (*"you are not very good at creating realistic looking things"*). Both of
  these are deliberately chosen to be **pure mathematics and pure weather-as-
  pattern**, with no real object to render badly.
- **A chart with the lights turned down.** If a reviewer can point at the
  picture and read off a ranking, it has failed.
- **A third sparse point cloud.** The hours galaxy and the constellation panel
  are both points of light. The storm is a *massed* form; it must not read as
  scattered sparkles.
- **A screensaver.** A fractal that merely sits there rotating is the failure
  mode of the years slide, and it is close to what the rings already do.

## Constraints that come from the build, not from taste

- One `WebGLRenderer` for the whole story (`Stage.tsx`); a scene renders into a
  target and a finish pass copies it. **Never a second GL context.**
- A scene is `wrapped/scenes/<id>.ts`, a factory returning `frame(t)`,
  `still()`, `introMs`, `skipIntro()`, `resize()`, `dispose()`, and it must free
  everything it made.
- Shaders are warmed through `warmUp()` in `sceneKitA.ts`, never `compileAsync`
  directly - three.js keys a program partly on where it writes, so a compile
  without a render target bound is thrown away.
- **GLSL inlines every call.** Count how many times `main()` calls an expensive
  function; loop over repeats rather than unrolling. Aurora went 4,091 ms ->
  310 ms on this alone.
- Clear colours are set as given: `setClearColor(new Color(hex))`.
- Scenes measure the text with `lineRects` / `placeRects` from `contrast.ts` and
  keep clear of each measured line plus 2.5% W; a scene may dim **its own**
  light under a line, never add a plate or scrim.
- The reduced-motion still is drawn two animation frames after the text lands,
  so a scene that measures text gets a correct measurement on its one frame.
- **The frame budget is a number, not a feeling** (my call, raised by the
  builder check): **GPU-synced p95 <= 16 ms at 2560x1440** - one frame at 60 Hz.
  The story's settled scenes sit at 4-8 ms synced with `streak` worst at 12.2,
  so 16 is headroom rather than a stretch. **When a scene cannot hold it, trade
  sharpness before structure**: cap device pixels as `streak` does with
  `MAX_PX_PER_UNIT` and say in the report what it cost. First-visit shader
  compile is already reported by the story check as each slide's `longest` draw
  (`course` is the outlier at ~670 ms); keep a new scene's under ~250 ms, which
  every scene but `course` manages, and do not extend the harness to measure it
  differently.
- **The reduced-motion still may carry no data** (my call). Every still in this
  story is a picture; the figures live in the caption, which is this design's
  whole unlock. A scene must not distort its composition so that one frozen
  frame also works as a chart.

## Approaches considered

### For `years`

| | What it is | Why not |
| --- | --- | --- |
| Ascending tiers | Camera at the base of a four-tier structure, craning up | **Rejected by the user**: *"definitely not a building b/c you can't simulate those well"*. Correct - architecture is a real thing rendered badly. |
| Branching cascade | An L-system, four generations, mass per year | Reads organic and delicate rather than monumental, and it is a tree again, which is where the rings came from. |
| Receding ranges | Fractal terrain, four ridgelines | The `course` slide is already mountains. Two mountain slides read as a repeat. |
| **The endless fall** | **Chosen.** A fall into a fractal set that never lands | See below. |

### For `month`

| | What it is | Why not |
| --- | --- | --- |
| The single shaft | One colossal column of light, the other months faint behind | Still a bar chart underneath; it escapes that only by camera and scale, and if the camera is wrong it is the same slide dimmed. |
| Twelve monoliths | The chart as architecture | The most literal translation of what is already there, so the likeliest to still be boring - and architecture again. |
| **The storm** | **Chosen by the user**: *"i like the idea of a giant storm. it should be like weather. go for it"* | See below. |

## `years` - the endless fall

**229 h in 2023, 546 in 2024, 1,070 in 2025, 1,007 so far in 2026. Headline
4.4x.**

You are falling down a shaft whose walls are the boundary of a fractal set. The
same structure keeps arriving from below, larger each time. It does not end, and
the slide finishes mid-fall.

### What carries the data, and what does not

- **Each year is a band of the fall, and how long you spend in it is that year's
  hours.** 2023 goes by quickly; 2025 is the long one. This is the only data
  channel and it is honest and checkable: band duration is proportional to
  `yearlyHours`. `ringWidths` in `shared/wrapped.ts` already returns exactly
  these normalised shares and its check already covers them - reuse it, rename
  it if the ring name now misleads, and keep the assertion.
- **A band is a colour**, from palette C, in year order. Cobalt, pink, orange,
  yellow is the existing year ramp and should be kept so the slide still agrees
  with itself.
- **2026 does not close.** Its band is open at the bottom and its filaments fray
  into the dark, because the year is not over.
- **The zoom rate is not a data channel.** Do not try to make the magnification
  literally 4.4x: it is in the caption, and at 4.4x total the fall would barely
  move. Say so in a comment so the next person does not "fix" it.

### How it is drawn

- **Distance-estimated boundary, not filled escape bands.** A filled escape-time
  field is a flat patch of colour, which the story's own rule forbids - light is
  dots or strands. The distance estimate gives fine luminous filaments, which is
  both on-rule and far better looking.
- **Log-space fall, and this is the load-bearing trick.** Map the fall so that a
  constant downward velocity is an exponential zoom - in log space, zooming *is*
  translating. Then **wrap the log coordinate modulo the set's self-similarity
  period**. The structure repeats forever, the velocity is constant, and
  **float32 never runs out of precision**, because the coordinate never grows.
  A literal deep zoom would hit float32's limit within seconds and dissolve into
  blocks. This is the difference between the idea working and not.
- **Parallax for depth.** Two or three layers at different log offsets, fainter
  and softer behind, so it is a shaft and not a flat pattern. A flat zoom reads
  as a screensaver; this is the specific thing that stops it.
- Night ground, unchanged.

### Motion, and how long the fall lasts

`introMs` around 2,400 ms: begins nearly still, close on a single filament, then
the fall starts and accelerates to cruise as the text lands. A skipped intro
eases the remainder in over ~350 ms.

The builder check asked the right question here - a slide is on screen for as
long as the user leaves it, and band duration is the only data channel, so a
three-second glance could show one band and nothing else. Three calls, all mine:

- **The four bands traverse in about 7 s** after the intro. Long enough that
  2025 is visibly the long one, short enough that a patient viewer reaches 2026.
- **After 2026 it keeps falling in 2026's colour, forever. It does not loop.** A
  loop would say the years repeat, which is false and is the opposite of what
  the slide is for. Falling on in the open band says "and it continues", which
  is the sentence.
- **The parallax layers carry the structure, not the dwell.** Because the layers
  sit at different log offsets, the band above and the band below are both in
  frame at any moment. A three-second glance therefore still shows a shaft with
  history above it and more of it below - the composition does the work that a
  compressed timeline would otherwise have to.

### Cost, and where it will go wrong

One full-screen fragment shader, no geometry - potentially the cheapest scene in
the story, or the most expensive, depending entirely on iteration count at
2560x1440. The builder must:

- cap device pixels if needed, as `streak` does with `MAX_PX_PER_UNIT`, and say
  what it cost in sharpness;
- keep the iteration loop a loop, not unrolled;
- report CPU and GPU-synced frame cost at all three sizes, and the first-visit
  compile, measured, in the report.

## `month` - the storm

**January, 162 h, against 91.6 h in an average month.**

A colossal storm front, filling the frame and still advancing when the slide
ends. The other eleven months are a low horizon of small cloud masses it rises
out of - present, never labelled.

### What carries the data - and the horizon does not

- **January is the only thing on this slide carrying a figure.** The storm's
  mass and height is scaled against the *average* month, not the maximum, so the
  picture says what the caption says: 162 h against 91.6 h.
- **The horizon is scenery.** The builder check caught a real contradiction in
  the first draft, which had the eleven other months each sized by their own
  hours: sized by hours *and* in calendar order is a bar chart with weather on
  top, which is exactly the anti-goal two sections up. So (my call) the low
  masses are **not** the eleven months, are not in calendar order, are not
  sized by anything, and their count is whatever composes well. They are the
  ground the storm rises out of. If a reviewer can read a ranking off the
  horizon, the slide has failed.

### How it is drawn

- **Particles and strands, never a volumetric raymarch.** The cloud mass is
  points; the rain is strands; the lightning is line segments. A raymarched
  volume is how this idea becomes unaffordable, and it is also how it becomes
  photoreal.
- **Massed, not sparse.** This is the third points-based scene in the app and it
  must not read like the other two. The galaxy is sparse points *of* light; this
  is a dense body that happens to be made of points and reads as one solid form
  with soft edges.
- **Lightning is fractal branching**, which quietly rhymes with the years slide
  without repeating its motif. It is also the one place light may be bright.
- **Night ground, and the headline colour changes with it.** `month` is
  currently `paper`; this changes it, and that is a deliberate call rather than
  an oversight - a storm on paper is an ink storm, and ink on paper is
  `course`'s identity.

  The builder check found the one thing in this design that would have failed
  the build rather than merely looked wrong, and it is worth recording the
  number. `SLIDE_LOOK` currently reads
  `month: { ground: 'paper', headline: 'cobalt' }`, and
  `wrapped-palette-check.ts` asserts 4.5:1 on every pairing. Measured on the
  palette's own values:

  | headline on night | ratio | |
  | --- | --- | --- |
  | cobalt `#1f4fd1` | **2.88** | fails |
  | pink | 5.86 | ok |
  | orange | 8.29 | ok |
  | cyan | 9.82 | ok |
  | yellow | 13.54 | ok |

  So the ground change alone is a hard check failure. **`SLIDE_LOOK` becomes
  `month: { ground: 'night', headline: 'yellow' }`** (my call). Yellow because
  the storm's one bright event is lightning and yellow is its colour; cyan is
  the adjacent slide's headline and would make the pair read as one slide.
- **The lightning holds 4.5:1 under the text, every frame** (my call, from the
  builder check). A flash is the brightest event in the story and the obvious
  temptation is an exemption for a few frames. There is exactly one contrast
  exemption in this story, `equivalent`, and it exists because the user said
  they did not care about that slide's text. Nobody has said that here, so:
  cap the flash's own light under each measured text line, unconditionally,
  using the per-pixel pattern `streak` already uses - and leave it as brilliant
  as it likes across the rest of the frame, which is most of it. No plate, no
  scrim, no new exemption.

### The existing plan and its check

`shared/wrappedScenes/month.ts` (`MonthPlan`, `MAX_COLUMNS`) is the bar chart's
geometry, and `wrapped-check.ts` has 15 assertions on it. **Keep the plan,
rewrite the check** (my call): hours per month, the peak index and the figure
are all still what the storm is scaled from, so the data half of that file
survives untouched and the column half goes. That is a smaller diff than a new
file and it keeps the convention that a scene's arithmetic is testable without a
GL context. Assertions about columns are deleted with the columns; assertions
about hours, the peak and the figure must still pass, and the count in the
check's banner moves accordingly.

### Motion

The front advances the whole slide and never arrives. `introMs` around 2,000 ms:
the horizon first, the mass building above it, the text landing as the front
takes the frame.

## What is left to the builder

Deliberately: the choice of set for the fall (Mandelbrot, Julia, or another with
a clean self-similarity period), the exact parallax arrangement, the storm's
silhouette and the rhythm of the lightning, and all tuning. The brief above is
what the slides must *be* and the traps that are already known; the frame is the
builder's to compose.

Required of both, in the report: the measured numbers, and your own judgement of
the capture looked at cropped - every rejected pass on this story was signed off
on reasoning and rejected on sight.
