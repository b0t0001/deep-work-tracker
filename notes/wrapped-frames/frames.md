# Wrapped 2026: style frames (Phase 1)

Fourteen frames, one per slide `buildWrapped` produced for 2026, read from the real history in
the read-only preview. Each is 1600x900 with the real headline, caption and detail, in the real
type (Archivo, `main.css` sizes and weights) at the real text-box position. The only CSS
changes are the ones the spec already asks for: no text shadow, no plate, the ground and
the text colour from palette C. `sheet.png` shows them in story order.

**What holds the set together:** the type, palette C and one composition rule. The art stays
right of the text and above or below it, so the type sits on clear ground. Nothing is darkened to
make room for the text. Seven slides use the night ground and seven use paper, alternating
roughly in pairs. The flash between slides goes to white on night and fades into the paper on
paper slides.

**Contrast** was measured on every glyph pixel. A mask of each line was drawn at its own
baseline, and the text colour (with the detail line's 0.75 opacity blended in) was compared
against every art pixel under it. The figure given is the **minimum**, not an average. Close,
Next and the `n / 14` count were measured the same way, and all 14 frames pass 4.5:1 on all six.

**Art carries the chart where it can.** The month bars, the 52 weeks, the calendar, the five
projects and the timer lengths are drawn from the slide's real chart data. Phase 2 builds those
parts as crisp HTML, as the spec requires. The canvas in these mockups is only a stand-in.

Sources for the mockups (throwaway canvas 2D, not product code) are in `source/`. Reference
images are in `refs/`.

| # | Slide | Ground | Headline hue | Min contrast (headline / caption / detail) |
|---|---|---|---|---|
| 01 | hours | night | yellow | 13.1 / 17.4 / 9.9 |
| 02 | first | night | pink | 5.7 / 17.4 / 9.9 |
| 03 | projects | paper | cobalt | 5.5 / 14.5 / 7.0 |
| 04 | newprojects | night | orange | 7.6 / 16.4 / 9.4 |
| 05 | month | paper | cobalt | 5.7 / 14.8 / 7.1 |
| 05 | years *(replaces month)* | night | pink | 5.8 / 17.5 / 10.0 |
| 06 | week | night | cyan | 9.6 / 17.4 / 9.9 |
| 07 | bigday | night | orange | 8.1 / 17.3 / 9.9 |
| 08 | streak | paper | cobalt | 5.6 / 14.7 / 7.1 |
| 09 | peak | night | yellow | 8.9 / 12.2 / 7.2 |
| 10 | output | night | cyan | 9.6 / 17.4 / 9.9 |
| 11 | course | paper | ink | 13.6 / 14.8 / 7.1 |
| 12 | timer | paper | cobalt | 5.7 / 14.8 / 7.1 |
| 13 | equivalent | night | orange | 8.1 / 17.4 / 9.9 |
| 14 | closing | night | pink | 5.7 / 17.4 / 9.9 |

---

### 01 hours: "1,017 h"
- **Ground:** night.
- **Style:** a star-trail long exposure. Concentric arcs turn around a pole at the right, every
  trail in one of the five hues, on a faint cobalt sky glow.
- **Reference:** circumpolar star-trail photography (`refs/star-trails-yarigatake.jpg`).
- **Motion:** the trails lengthen as the exposure runs, slowly and all together, like a
  time-lapse of one night. The headline counts up as the arcs grow. No cuts.

### 02 first: "PS Draft 15 Ending"
- **Ground:** night.
- **Style:** fireworks over water, as a photograph. Peony and chrysanthemum shells with drooping
  streaks, a yellow willow, coloured smoke lit from inside, and every burst broken up in the lake.
- **Reference:** `refs/fireworks-over-water.jpg` and `refs/fireworks-long-exposure.jpg`.
- **Motion:** shells rise as thin trails and burst one at a time, each about 1.5 s apart, never
  together. The stars droop under gravity and fade from the hue to white-hot tips, the smoke
  lingers, and the reflection ripples.

### 03 projects: "HW"
- **Ground:** paper.
- **Style:** a two-drum risograph print. The five projects are pink halftone pills, with a
  cobalt pass printed slightly off-register under each one so they overprint to violet. A yellow
  halftone sun sits behind HW, and each label is printed in ink.
- **Reference:** two-colour risograph prints (`refs/risograph-two-colour.jpg`).
- **Motion:** the pills print in one after another, each colour stamping down separately with a
  small registration wobble. Mostly still.

### 04 newprojects: "10"
- **Ground:** night.
- **Style:** ten sky lanterns rising, one for each new project, sized by its hours (Startup the
  largest). They are lit paper in orange, yellow and pink, with far lanterns as specks and a warm
  haze rising from below.
- **Reference:** the Pingxi sky lantern release (`refs/sky-lanterns-pingxi.jpg`).
- **Motion:** the lanterns drift upward at different speeds and sway a little, with their flames
  flickering. One slow continuous rise.

### 05 month: "January"
- **Ground:** paper.
- **Style:** a Swiss grid poster. There are twelve cobalt columns on thin ink rules, January's
  column is pink and towers through a solid yellow sun, and there is one figure label (162 h).
- **Reference:** Josef Muller-Brockmann's grid posters
  (`refs/muller-brockmann-musica-viva.jpg`).
- **Motion:** the columns rise left to right and the sun slides in behind January. Then it
  holds.

### 05 years: "4.4x" — replaces month
- **Ground:** night.
- **Style:** four black holes, one per year of the history, Interstellar's Gargantua with the
  two effects Nolan's team took out put back. Mass is hours worked and a Schwarzschild radius
  is linear in mass, so the horizons are honestly sized: 2023 is 0.214 of 2025, 2024 is 0.510,
  2026 is 0.942. The disk is cobalt through cyan; the approaching limb runs to white, the
  receding one is nearly extinguished with a pink fringe where it still reads. No gold.
- **The physics is computed, not painted — but fitted, not integrated.** Two closed-form
  branches of the Schwarzschild solution, blended: Beloborodov (2002) while the swept angle
  is small, and `b = b_c(1 + exp(C(r) − ψ))` once the ray winds near the photon sphere, with
  `C(r) = 4.29 − 5.835/√r` fitted to an RK4 integration. Mean error 1.0%, worst 4.3%; no
  lookup table, 0.07 µs a solve. Each disk particle solves it at ψ for its direct image and
  at 2π − ψ for the image lensed round the far side, which is what throws the back of the
  disk over the top of the shadow and under the bottom. Doppler and gravitational shift are
  both on — `g = sqrt(1 − 3M/r) / (1 + Ω α sin i)` — with the brightness band-limited rather
  than bolometric, which is why the receding side goes to almost nothing.
- **Spin is a/M = 0.6, Nolan's value, for Nolan's reason.** Bardeen's exact critical curve
  gives the shadow and the photon ring; at near-extremal spin it is honestly D-shaped and
  reads as a mistake, so at 0.6 it comes out 2% narrower than tall and offset 1.2 M, which
  reads as a sphere. The ring closes all the way round because ring light has wound many
  times and samples every azimuth, so its Doppler tilt is an average, not the disk's. The
  near side of the disk crosses in front of it as a band, leaving the black disc intact
  behind. The star field is lensed by the same deflection, which smears stars into arcs
  round each Einstein ring.
- **References:** Thorne, James, von Tunzelmann & Franklin, arXiv:1502.03808, figures 15a–c
  (`refs/gargantua-thorne-fig15a-no-shifts.jpg`,
  `refs/gargantua-thorne-fig15b-doppler-hue.jpg`,
  `refs/gargantua-thorne-fig15c-full-shift.jpg`) — 15a is the geometry the film used, 15c is
  the fully shifted render the user asked for. Also the EHT images (`refs/eht-m87.jpg`,
  `refs/eht-sgr-a-star.jpg`) for how asymmetric a real ring is.
- **Motion:** the disks turn. Every strand is a real orbit, so advancing the particles in φ
  moves them along their own lensed paths — the arch shears, the bright limb boils, and the
  shadow and ring stay put. Slow: about one inner orbit in six seconds.

### 06 week: "49.0 h"
- **Ground:** night.
- **Style:** the year played as a sound. The 52 weeks form a glowing audio waveform running
  cyan, then cobalt, then pink across the year. A yellow playhead is parked on the loudest week
  (01/12), with month ticks underneath.
- **Reference:** an oscilloscope or audio-editor waveform. No reference image was saved; see the
  report.
- **Why it replaces the Voyager record:** the user could not read the record. A waveform with
  one marked peak reads at a glance as "the loudest week of the year".
- **Motion:** the playhead sweeps across the year and the waveform lights up behind it. The
  playhead stops on the peak, which flashes yellow.

### 07 bigday: "15.0 h"
- **Ground:** night.
- **Style:** a Rothko colour field. Two soft-edged, brush-dragged fields stand for one day: 15
  hours of yellow into orange-pink over 9 hours of cobalt night, glowing on the dark wall.
- **Reference:** Mark Rothko's colour-field paintings. No free image was found on Commons; see
  the report.
- **Motion:** the fields fade up slowly, like a gallery light coming on, with a very slow
  breathing of the edges. Never fluid.

### 08 streak: "34 days in a row"
- **Ground:** paper.
- **Style:** seal stamps on a calendar. September to December is drawn as ink dots, larger on
  the days worked, and each of the 34 days of the run is pressed as a pink or vermilion seal
  with white carving.
- **Reference:** the red seal (印章) on Chinese and Japanese paper. No image was saved.
- **Motion:** the seals stamp down day by day in date order, each with a tiny press. This is
  the one rhythmic slide. Keep it quick (about 60 ms a stamp) but not a cut.

### 09 peak: "10 PM–12 AM"
- **Ground:** night.
- **Style:** a moonrise over water. A warm yellow-to-orange moon is half risen at the horizon,
  its glade breaks into ripples of yellow, orange and pink, a cobalt sky darkens upward, a few
  stars show, and a low headland sits on the left.
- **References:** `refs/moonrise-friedrich.jpg` and `refs/moonrise-philippine-sea.jpg`.
- **Motion:** the moon rises a little and the glade shimmers continuously. The flecks flicker
  independently, the way real water glitters.

### 10 output: "98,535 words written"
- **Ground:** night.
- **Style:** Matrix digital rain, made of words. The columns are streams of letters from
  writing words, with a white glowing head and a cyan tail that turns cobalt. Some streams are
  pink and yellow. The rain is dense at the right and thins toward the text.
- **Reference:** Matrix digital rain, frames sampled from footage
  (`refs/matrix-digital-rain-frames.png`). It shows a bright head, a solid tail that cuts off
  rather than fading slowly, and large glyphs.
- **Motion:** the streams fall at different speeds, and the glyphs inside a stream re-letter
  occasionally, as in the film.

### 11 course: "MATH 1410"
- **Ground:** paper.
- **Style:** 山水 after the user's reference. Peaks dissolve into mist on the left and right, a
  far range is washed in the 青绿 (qinglu) blue-green tradition, and the centre is an open lake.
  An ink shore with two trees sits at the lower left, an ink headland at the right, and birds
  fly toward a pink sun. A pink seal marks the corner.
- **References:** `shanshui-reference.png`, plus Wang Ximeng's *A Thousand Li of Rivers and
  Mountains* for the blue-green (`refs/qinglu-shanshui-wang-ximeng.jpg`).
- **Motion:** the mist drifts slowly, the birds cross, and the far range blooms in like ink
  spreading in wet paper.

### 12 timer: "60 min"
- **Ground:** paper.
- **Style:** sand art in a glass bottle. Each timer length is a poured layer as thick as its
  number of runs, shortest at the bottom, and the 60-minute layer is the thick pink band. The
  layers have wavy boundaries and are labelled at the side.
- **Reference:** Andrew Clemens' sand bottles (`refs/sand-bottle-clemens.jpg`), and the
  Hourglass sand this timer replaced.
- **Motion:** the sand pours in layer by layer through the neck, each layer settling into its
  waves. A realistic granular pour.

### 13 equivalent: "127.1"
- **Ground:** night.
- **Style:** a neon tally. There are 25 full 正 characters (five strokes each) and a 26th with
  two strokes, for 127 workdays. They are bent glass tubes, a row each of pink, cyan, orange,
  yellow and pink, and the unlit slots are faint dashed tubes.
- **Reference:** 正 tally marks (`refs/tally-sei.jpg`) and real neon signage.
- **Motion:** the tubes light one stroke at a time with a neon flicker-on, quickly in sequence.
  Then the whole wall hums at a very slight steady flicker.

### 14 closing: "1,017 h, That was 2026."
- **Ground:** night.
- **Style:** an aurora over a ridge, as photographed. There are rayed curtains with a bright
  cyan hem and pink upper fringes, stars, a black ridge and a lake mirroring the colour.
- **Reference:** `refs/aurora-abisko.jpg`.
- **Motion:** the curtains ripple sideways slowly and the rays shimmer. It is the calmest slide,
  so the story ends at rest.

### Between slides: the white flash
Kept as is. On night slides it flashes white and opens onto the next scene. On paper slides it
fades into the paper.
