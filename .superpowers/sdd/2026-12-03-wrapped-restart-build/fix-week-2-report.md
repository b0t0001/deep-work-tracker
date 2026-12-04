# Fix report: `week` — audio, not an integral

Worktree `C:\Users\jamwa\Documents\dwt-wt\week2`, branch `wr2-week`.
Commit `e00cdf5`. Not pushed, not merged. Nothing outside the worktree was
touched (the brief and the earlier report in the main checkout were read only).

## What the research changed

The brief asked for research rather than a guess. The canonical 3D audio
waterfall is **sndpeek** (CCRMA / Princeton): its waterfall is a stack of line
slices, each older slice pushed back in depth and **faded**, not hidden behind
a body. That is the answer to the brief's open question — "how does `week` keep
near traces in front of far ones without an opaque fill" — and it is the
reference the fade/thin/alpha scheme below is copied from, not invented.

The second thing the reference settles is what "audio, not an integral" means
mechanically. An integral is **one-sided**: a body between a curve and its
baseline, which is what the filled ridges were. A waveform is **two-sided**: a
fast oscillation about a centre line, inside a slower envelope. That
distinction, not the fill alone, is what makes the new picture read as sound.

Sources: <https://ccrma.stanford.edu/~ge//software/sndpeek>,
<https://soundlab.cs.princeton.edu/software/sndpeek>,
<https://chuck.cs.princeton.edu/chugl/examples/deep/sndpeek.ck>.

## 1. The fill is gone

Each week is now a run of dense vertical strands, symmetric about its own zero
line. The envelope is unchanged data — `ridgeCurve(days, cols)` times
`ridgeHeight(hours, topHours, 1.25)` — and the carrier is computed in the
vertex shader: a per-strand hash for the ragged edge a waveform has, and a slow
term over about eighteen strands that bunches them into bursts and lulls, which
is what stops it reading as noise poured into a shape. A shimmer breathes the
carrier in place during the hold; it never travels, because travelling would
move the data.

Light is at the crests and on the zero line and dimmer in between (`0.26 + edge
+ zero` in the fragment shader). A body lit evenly is a filled area; a body
with a bright outline and a bright centre line is a waveform.

**Occlusion, and why this one.** Fog, depth order and per-trace opacity are all
used, because sndpeek uses all three and none alone is enough:

- far weeks are dimmer (`x1.0` near to `x0.42` far) and thinner (half-width
  1.05 px to 0.72 px),
- they are drawn first, so near strands land over them,
- and each strand writes alpha (`0.95` near to `0.38` far), so a near trace
  hides a far one **across its own few pixels and nowhere else**.

That last is the whole of the occlusion and it is not an opaque body: nothing
is drawn that is not a strand. A dead week still draws its zero line (the
amplitude floors at 0.55 CSS px), so it stays in the sequence as the flat line
it was.

## 2. The frame is full

The oblique march was the wedge. Every week now spans `x` 0.02W to 0.92W, with
a 0.055W skew left across the year for depth, and the zero lines climb from
0.88H to 0.04H. Nothing is left empty but the gutter the month names sit in —
the labels moved from the trailing diagonal (which the march gave them and
which no longer exists) to that gutter, still level with the week each month
begins. All twelve are drawn at 1600x900 and at 1150x700.

The half-height of a full week is 0.115H — about eight rows, so the biggest
week towers without swallowing a season.

## 3. The flyby

The scene is a 2D orthographic composition, so the camera is a magnification
about a travelling centre, applied in `toClip`. `flyby` in
`src/shared/wrappedScenes/week.ts` is the whole of it: **one** eased parameter
drives both the scale (3.6 → 1) and the centre (week 1's zero line at the foot
of the stack → the middle of the frame). `introMs` is unchanged at 2600.

Two things I changed from my first attempt, both because the capture argued:

- **Smoothstep, not ease-out cubic.** An ease-out is 87% done at half time, so
  the "flyby" was over in half a second and the rest was the wide view. A
  smoothstep holds the camera in among the traces and settles at the end. Its
  derivative is zero at `p = 1`, so every component's is — which is the
  hand-over continuity the brief demands.
- **The reveal outruns the camera** (`REVEAL_BY = 0.7`). At first the reveal
  head was only three or four rows ahead of the camera row, so the top half of
  a zoomed-in frame was black. The last week is written by 70% of the intro;
  the remaining 30% is the camera settling.

An earlier version also had a corner in the camera's speed where the camera row
clamped at the end of the stack — found by the check, not by eye, and that is
exactly the "jerky" fault. The camera row now climbs on the same smoothstep.

**Skip** follows `first.ts`'s idiom: the progress is frozen where the click
came and the remainder eased in over 350 ms, so there is no snap.

The text margin is **off during the flyby** and fades in over the last quarter
of it. Left on, it hung a dark panel in the middle of the move with no text in
it.

## Verification

### How I saw the intro

The brief says the harness cannot photograph an intro. **On this slide it
can** — `--times 500` and `--times 1300` at `--live` land mid-flyby, with the
camera visibly zoomed and only part of the year written. I do not know why it
differs from the slides where it did not work, so I am stating it as an
observation rather than a correction to the brief: the three flyby captures
below are real frames of the intro from the real build, at 500 ms, 1300 ms and
2200 ms, and they show the zoom easing out and the reveal running ahead. What I
have **not** seen is the skip, or the slide in the preview; the skip is covered
only by code review against `first.ts` and by the check's continuity
assertions.

### Captures

All in `C:\Users\jamwa\Documents\dwt-wt\week2\notes\wrapped-frames\build\week2\`.
I looked at every one with the Read tool and iterated six times (filled ridges →
strands with a black plate behind the text → softened margin → baselines and
lift retuned → smoothstep flyby with the reveal ahead → contrast floor).

| file | what |
| --- | --- |
| `06-week-fly-500.png` | 500 ms, 1600x900 — the flyby, in among the traces |
| `06-week-fly-1300.png` | 1300 ms — halfway out |
| `06-week-fly-2200.png` | 2200 ms — the text arriving, the camera nearly at rest |
| `06-week-t3.png` | 10000 ms, 1600x900 — the hold |
| `06-week-1150.png` | 10000 ms, 1150x700 |
| `06-week-reduced.png` | `--reduced-motion`, `still()` — the finished hold |

`--console` printed no page errors on any run.

### Measured, not eyeballed

- **Frame cost**: 0.20 ms median, 0.40 ms p95 over 70 frames at 1600x900, by
  temporarily wrapping `draw()` in `performance.now()` and printing through
  `console.warn` (which is what `--console` forwards). The instrumentation was
  reverted before the commit; `grep WEEKCPU` on the scene returns nothing.
  Budget is 4 ms. There is no per-frame allocation and no per-frame JS work
  beyond eleven uniform writes; the picture is one instanced draw call of about
  34,000 strand quads plus two label quads.
- **Text contrast** at 1600x900 on the real history, read with `System.Drawing`
  in PowerShell over the cyan headline's bounding box, excluding the glyph
  pixels themselves: mean background L 0.00298 → **9.95:1**, brightest single
  background pixel L 0.0593 → **4.83:1**. Both over 4.5. The 3% floor on the
  text margin was chosen by measuring: at 5% the worst pixel was 3.5:1.
- **The same measurement on the build that shipped** (`06-week-t3.png`, the old
  filled version) reads 9.19:1 on the mean and **0.55:1** on its worst pixel —
  a full-brightness ridge line straight through the headline. This is strictly
  better.
- **The night corner pixel reads (1,1,1), not (11,12,16).** I checked the
  *previous* capture of this slide and it reads (1,1,1) too, so this is not a
  regression from my change and the scene never touches the clear colour. I did
  not chase it further; it may be the harness's page background rather than the
  stage's ground, but I did not prove that and someone should.

### Checks and gates

`scripts/wrapped-week-check.ts`: **45 checks, all passing** (the helper's 38,
unchanged, plus seven on `flyby`):

```
ok   opens tight on week 1
ok   lands on the resting wide view
ok   the camera arrives at rest (0.24 against 1050 px per unit at its fastest)
ok   no kink along the path (worst 68.5, typical 23.4)
ok   the magnification only ever eases down, and never below 1
ok   progress outside 0-1 is clamped
ok   one week, and no weeks at all
all passed
```

The kink test is scale-free on purpose: it asks whether the worst change in
speed is an **outlier** against the typical one, because an even curve has a
large change of speed everywhere and a fixed threshold just encodes the easing
that happened to be in place when it was written. It caught the clamp corner.

`scripts/wrapped-check.ts` 95/95. `npm run typecheck`, `npm run lint`,
`npx prettier --check` on the three touched files and `npx electron-vite build`
all clean. `scripts/wrapped-story-check.ts` does not exist on this branch.

## What I judged rather than measured

- **Whether it looks like audio.** I believe it unmistakably does, from the
  captures, but that is my eye against the user's.
- **The density, the strand spacing (3 device px), the carrier's slow period
  and the brightness split between outline, interior and zero line.** All tuned
  by looking.
- **Dropping the oblique perspective.** The brief asked for the frame to be
  filled and the march was the wedge, so it went. It costs the picture some of
  the 3D depth the old version had, and someone could reasonably want a middle
  ground.

## What I would still improve

- **The dimmed region behind the text is still visible** as a soft rectangle in
  a field this dense. It is a gradient over 46 px with a 3% floor, not a plate,
  and the rule only allows dimming your own light — but it is the one place the
  art visibly steps aside, and a shape-aware margin (per glyph rather than per
  line) would read better.
- **The peak week's lower half clips the bottom edge** at 1600x900 and crowds
  the `6 / 13` footer. Symmetry costs that: the biggest week is week 2 of the
  year, which sits at the foot of the stack. Raising the whole stack fixes the
  clip and empties the top.
- **I could not drive the preview**, so the skip and Back/forward were not seen
  running. The brief asked for the flyby to be verified by eye and I did that
  from harness captures of real intro frames; the skip was not.
- **GPU time is unmeasured.** 34,000 instanced quads is a lot more geometry
  than the old 5,300, and while CPU is a fifth of what it was, I have no
  GPU-synced number for a frame.
