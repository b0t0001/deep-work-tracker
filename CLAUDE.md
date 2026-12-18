# Deep Work Tracker

A desktop app that replaces a manual time-tracking spreadsheet. The user runs a
looping interval timer while doing focused work; the app records every session
automatically, tags it with what was being worked on, and surfaces analytics
that the spreadsheet made painful to extend.

## Why this exists

The previous workflow was: start a looping timer in a separate app, work, stop
it, then hand-type the start and stop times into a spreadsheet that computed
durations and weekly trends. Two problems: manual transcription, and analytics
that were hard to change once written as formulas.

The app must be _at least as good as the old timer_ at the timer part, or the
user will stop using it. Two non-negotiables carried over from the old tool:

1. **Always-on-top compact window.** The timer must stay visible above other
   applications while working.
2. **Looping.** A preset runs work/break intervals repeatedly until stopped.

## Stack

- **Electron** — required for always-on-top and for accurate background timing.
  Chosen over Tauri because the machine has Node but no Rust toolchain.
- **React + TypeScript + Vite** — renderer UI.
- **electron-vite** — build tooling for main / preload / renderer.
- **`node:sqlite`** — SQLite built into Electron's bundled Node 24
  (`DatabaseSync`), used in the main process. Chosen over better-sqlite3, which
  is a native module: its prebuilt binary targets Node's ABI, not Electron's, so
  it needs a node-gyp rebuild, and that needs Visual Studio Build Tools — the
  multi-gigabyte dependency avoided by not choosing Tauri. `node:sqlite` has the
  same synchronous API shape, ships with the runtime, and cannot break on
  install.
- **Recharts** — analytics charts.

### Why Vite and not Next.js

This gets questioned, so it is recorded here. Next.js is not an alternative to
Vite — Vite is a build tool, Next.js is a framework built around a Node web
server, with its own bundler. The real question is whether this app should have
a server. It should not: there is no network, no URLs, no SEO, and the data is
a SQLite file on the same disk as the UI.

Running Next.js inside Electron has two forms, both worse here:

- **Static export** disables middleware, Server Actions and API routes, and
  Server Components execute at _build time_, so they cannot read live session
  data. All of Next.js's weight, none of its benefits.
- **Standalone mode** boots a real HTTP server inside the desktop app: slower
  startup, port and lifecycle management, harder packaging, and a network hop
  between the UI and a local file.

Structurally, Electron needs three builds with different targets (`main` = Node,
`preload` = sandboxed bridge, `renderer` = browser). electron-vite handles all
three; Next.js has no concept of a main or preload process, so it would have to
run _alongside_ another bundler rather than replace one.

Next.js would be the right call for a future web or mobile client reading this
data over a network. That is a separate application, and the React components
would largely port to it. It is not a reason to add a server to the desktop app.

## Architecture

Three processes, strict separation:

```
src/
  main/      Electron main. Owns windows, tray, notifications, DB, timer truth.
  preload/   contextBridge. The ONLY surface between main and renderer.
  renderer/  React UI. No Node APIs, no direct DB access.
```

Rules:

- `nodeIntegration: false`, `contextIsolation: true`. Never relax these.
- The renderer talks to the main process only through the typed API exposed in
  `preload/index.ts`. No `ipcRenderer` calls scattered in components.
- All SQL lives in `main/db/`. Never build SQL strings in the renderer.

### Timer correctness

The main process is the single source of truth for both timers.

**Store a target end timestamp and derive remaining time from `Date.now()`.
Never decrement a counter on an interval.** A decrementing counter drifts and
breaks outright when the machine sleeps or the window is hidden. The renderer
ticks only to repaint; if renderer and main disagree, main wins.

### Two independent timers, two windows

The user ran two Hourglass windows at once. The app reproduces that literally.

**1. The session timer** — the countdown for the work session, one per timer
window. On expiry it cues and starts another lap of the same length
(Hourglass's loop, on by default). No break interval — breaks are not tracked.

**A loop is one session, not one row per lap.** This is the reason the app
exists rather than a hand count, in the user's words. Output is entered once,
at stop, and read as a rate across the whole loop; a row per lap split a
2.35-hour MATH 1410 loop into two rows and pinned the quantity on the last lap
alone. So expiry with loop on does not end the session: the countdown restarts,
and running time, pauses and the pace loop carry straight on. The row records
`laps` (laps begun, so stopping ten minutes into lap two is two).

**`planned_duration_s` is one lap - what the timer was set to - never laps ×
lap.** It was laps × lap for a day, and the user caught what that hid: two
45-minute laps showed "1.5 h planned, 1.16 h run", which reads as a goal met
early, when the goal was 45 minutes and the work took 70. Planned means what
the timer was set to on every other row (an imported row's Start is exactly
that), so a loop is the same setting gone round more than once. Migration 6
divided the looped rows written under the old rule.

**Why planned matters this much:** the user sets these timers *slightly short
on purpose* - a little less time than the work seems to need, to rush
themselves. So the number worth keeping is the goal they set, readable on its
own against what it actually took. The Data tab therefore shows **Planned**
(the goal), **Laps**, **Total** (planned × laps, derived, never stored) and
**Actual** as separate columns, and the add/edit form takes Planned and Laps
and shows the total as it is typed. A loop therefore runs past 100% of
planned, and "Are your timers the right length?" raises its ceiling above 100%
when a length's runs average past it rather than clipping the overrun.

**A loop is saved at every lap**, then finished at stop. The engine emits
`lap`; main writes the row on the first and updates the same row after
(`loopSessionId` on the timer instance), and stop finishes it rather than
writing a second. A loop written only at stop would be lost whole to a crash
in its fifth hour. An update writes only what the timer knows - timing, laps,
pauses, project, task, pace - never the stop prompt's quantity or reason, and a
row deleted mid-loop is written afresh rather than the loop being dropped.

Each lap ends on **exactly its planned length**, not the polling overshoot.
Expiry is noticed by a 100 ms tick, so the next lap starts at the instant the
last one ran out, and the overshoot belongs to it rather than being counted
twice or lost. A loop switched off mid-lap ends when that lap reaches zero.
`scripts/loop-check.ts` drives the engine through all of this with a fake
clock; `scripts/loop-record-check.ts` covers the row, the migration and the
backup round trip.

**2. The pace loop** — a target rate such as "100 words per 20 minutes",
expressed as **its own small circular window** beside the timer it belongs to.
It shows time to the next cue and the cumulative target by then (`300 words` on
the third lap).

Rules that hold it together:

- **It belongs to one timer, not to the app.** A writing sprint and a problem
  set running side by side keep different rates. It is configured from the pace
  button beside start, never from settings.
- **It is a view onto its parent's clock, not a second clock.** Everything it
  shows is derived from the parent's snapshot, so the two cannot drift apart.
- **It counts running time**, so pausing suspends it. A cue at an empty desk is
  worse than no cue.
- **The window exists exactly when a pace loop does.** Clearing the interval
  closes it; closing it clears the interval. There is no separate on/off to
  fall out of step. It closes with its parent and is skipped in the taskbar.
- **It records nothing.** The session it paces is the only row written.
  `pace_target_qty` / `pace_target_interval_s` are stored *on that session*, so
  prediction can later be compared against what actually happened.
- **It never asks for input.** The user will not log data mid-essay. It cues;
  they judge. Quantity is entered once, at stop.

### The pace window's lifetime and state

The pace window is part of a timer, not a window in its own right, and
everything about it follows from that.

- **Its accent is the app's accent.** Every window reads the same stored value
  through the shared `useAccentSync` hook and follows the same storage event, so
  they cannot disagree. Do not give any window its own copy.
- **It dims with its parent** when the session pauses — a paused session is not
  being paced. **Only the ring and the reading fade.** The card *is* the
  window's background, so fading the element itself makes the whole window
  see-through rather than quiet.
- **It ends with the session it was set for.** Looping does not pass through
  idle — expiry starts the next run directly — so a repeating session keeps its
  pace across laps, while stopping, auto-ending, or expiring without loop closes
  it.
- **Closing it is session-aware.** Mid-session, closing dismisses a window
  rather than abandoning the pace — the run is still being paced against it — so
  the values stay and clicking the pace icon brings the same loop back. With
  nothing running there is nothing to return to, so closing means remove it and
  the fields clear. Ending with a session behaves like the first case.
- **Re-arming needs no stored position.** Lap and remaining both derive from
  running time, so a pace switched off and back on lands wherever the session
  has got to — no replayed laps, no restart from zero.
- **Undo brings it back.** The pace a completed run was carrying is kept, and
  undoing the stop restores it with the window. Lap position needs no special
  handling: it derives from running time, which the restored snapshot already
  carries, so it resumes mid-lap rather than from zero.
- **It opens without taking focus** (`showInactive`). It appears as soon as the
  interval parses, which is while the user is still typing it, and activating
  would pull the caret out of the field mid-word.
- **Its close control is always visible**, not hover-only. A control that
  appears only once you happen to hover the right spot is one nobody knows
  exists.

### The pace panel

Opened from the button beside start, never from settings.

- **Opening it applies whatever the fields already hold.** Values left behind by
  a finished session are exactly the case where re-arming should be one click;
  requiring an edit meant retyping a value already on screen.
- **Enter walks the fields** — interval, quantity, unit — then closes the panel
  and focuses the clock, so the next Enter starts the session and its pace
  together. A pace can be set and started without the mouse.
- **The confirm button is a checkmark, not an X.** Settings apply as they are
  typed, so it confirms rather than dismisses.

### Which fields constrain input, and which must not

- **Digits only:** the pace quantity and the auto-end minutes. Both are counts.
- **No digits:** the pace unit. A digit there is always meant for the quantity
  box beside it, so it is dropped rather than rejected — the rest of the word
  still lands.
- **Deliberately unconstrained:** the clock and the pace interval. Both read
  durations like `one hour` and `20 min`, so letters are valid input. Do not
  "fix" these to numeric.

Partial forms stay allowed everywhere — an empty field, and `1.` mid-decimal.
Rejecting those makes a field impossible to clear or type a decimal into, which
is the same bug as the old duration field forcing a `1` back in.

### The two cues must differ in timbre, not volume

Session expiry plays **Hourglass's own beep**, extracted from `BeepNormal` in
its binary's embedded resources (`Hourglass.Properties.Resources`) and bundled
at `renderer/src/assets/sounds/`. The loop therefore sounds exactly as it
always has.

The pace cue is **synthesised**: a short double tick at a much higher pitch.

This is deliberate and must not be "simplified" back to one sound at two
volumes. The same waveform quieter is exactly the confusable case — in a loud
room a quiet beep and a loud beep are the same sound. Different timbre and
rhythm stay distinct however loud the room is.

### The clock is the duration field

There are no preset buttons. They crowded a 250 px window and Hourglass has
none: you type the time into the clock itself and press Enter.

Parsing follows Hourglass's TimeSpanToken, and what the clock displays is
always something you can type back:

| Input | Reads as |
|---|---|
| `90` | 90 minutes — a bare number is minutes |
| `5:30`, `1:30:00` | mm:ss, h:mm:ss |
| `one hour`, `1 HR`, `1hr`, `1h` | 1 hour |
| `onem`, `one min` | 1 minute |
| `1h30m`, `2 hours 15 min` | combined units |
| `twenty five min` | spelled-out numbers, including tens plus ones |
| `half an hour` | fractions and articles |
| `90 sec`, `30s` | seconds |

Enter starts the timer and rewrites the field into canonical form; leaving the
field does the same, which is the whole of the feedback. There was once a grey
echo under the clock showing how the input had been read - it was removed as
noise, because the field rewriting itself says the same thing in the place you
are already looking.

**The word matcher uses `(^|[^a-z])`, not `\b`.** Not style: the escape kept
collapsing through the tooling between source and file, leaving a literal
backspace that silently matched nothing. A pattern with no escape in it cannot
fail that way.

### Pause and stop are different actions

This distinction is load-bearing and was missed in the first draft.

- **Pause** — temporary. Bathroom, brief interruption. The session continues
  afterwards. **Paused time is not work time**: `running_duration_s` counts only
  time the clock was actually running, never the wall-clock span from
  `started_at` to `ended_at`. Pause intervals are recorded so this is auditable.
- **Stop** — the session is over, and the only point that asks for anything.
  The strip that appears offers Undo, a quantity and unit, and three
  reasons: done, tired, cut off. The unit arrives pre-filled from the last one
  this task was measured in, falling back to the most recent unit used at all,
  so the common case is typing one number. Both fields write as they are typed
  rather than behind a confirm button.
- **Only a reason ends the session.** The user, 11/11/2026: *"i only want the
  3 buttons (done, tired, cut off) to end the session"*, and the fields reset
  *"when I click one of the 3 buttons ... not the moment I hit 'stop'"*. The
  row is still written at stop - timing is never held hostage to an answer -
  but the task, duration and project stay on screen until a reason is
  picked, and the strip no longer dismisses itself (it used to after thirty
  seconds, which would now strand the fields). There is no checkmark: it
  closed the strip without a reason and was removed. Enter walks quantity ->
  unit -> the done button, focused rather than pressed. Starting a new run
  over an unanswered strip closes it, keeping the fields, and that session
  simply has no reason - still allowed, since `stop_reason` may be null.
- **The strip wears the dial's type and the accent.** *"the popup doesn't
  align with the rest of the app's UI design, and i swear the font isn't the
  same... i would also want the popup to use the accent color"*. It was the
  same face, Archivo - measured - at 11px and default weight beside a clock
  and project drawn light, tightly tracked and two or three times the size,
  which reads as another font. The strips are now tinted with the accent,
  the reasons are accent pills that fill on hover and focus, and Undo is the
  quiet one, plain text.
- **A session paused longer than the auto-end threshold ends automatically**,
  recording time up to the pause. Default 3 hours, configurable. This exists
  because the user's habit is to pause and close the window rather than stop.
  The threshold is deliberately long: it is a backstop for a pause that was
  forgotten, not a judgement about how long a break may be.

**Stopping must be undoable.** Undo stays on the strip until a reason is
picked, and the session stays editable in history afterwards. Accidentally
hitting stop instead of pause must never lose timing data.

### The app speaks for itself

**Information, validation and failures are shown in the app's own UI, never
in a Windows dialog.** The user's rule, 11/06/2026: *"i don't want windows
popups to convey the information, the app should display it itself"* - a
native message box breaks the app's look and reads as a different program
interrupting. A form marks the field and writes a red line under its
buttons; a tab that cannot load says so in place, with Try again; a save that
fails says why beside the button that was pressed. `ui:alert` was removed
rather than left for the next convenient use.

**A yes/no counts too.** *"deleting sessions still has a windows popup. this
should be an in-app popup"* (11/11/2026), which settles the question this
file had left open. Every confirmation in the dashboard - delete, the second
step for an imported row, restore, replace an import - is a strip in place,
under the thing it is about, with the action and Cancel beside it.
`ui:confirm` was **removed**, handler and preload entry, rather than left for
the next convenient use, exactly as `ui:alert` was.

The strip is under the thing rather than over the page on purpose: a modal
covers the row being deleted and makes the user trust a sentence instead of
reading it. In the table the confirmation is a row of its own spanning every
column, so the session - its date, project, task and hours - is still on
screen while the question is asked.

The exception is a failure with no window to speak in: startup steps that
fail before any window exists, and the damaged-database warning at launch,
still use a native dialog, because the alternative is saying nothing. The
file pickers stay native too - a picker is a picker, not the app failing to
speak for itself.

### Windows

Four kinds, from one renderer bundle routed by URL hash.

- **Timer window** — small, frameless, draggable, `alwaysOnTop: true` at
  `screen-saver` level, which is what keeps it above full-screen apps rather
  than merely above normal ones. **Several can be open at once**: each carries
  its own `TimerEngine`, so two timers never touch each other's clock and an
  undo in one cannot reach into another's session. New windows cascade so a
  second is not hidden behind the first.
- **Pace window** — see above. A child of a timer window.
- **Dashboard** — one window, tabs for Settings, Data, Analytics and Import.
- Settings that belong to the *app* (loop, auto-end, shortcuts) apply to every
  open timer and are inherited by later ones. Settings that belong to a *timer*
  (the pace loop) do not.

**Accents are named after stones** — Diamond, Ruby, Sapphire, Turquoise, Jade,
Amber, Moonstone — defined once in `shared/accents.ts` and read by every window
through `useAccentSync`. The hex value is what gets stored, so renaming one
cannot orphan a saved choice.

**The accent has an opposite, and it is computed.** *"in the data tab, I
want the color of the text that says manual to be whatever the opposite of
the current accent color is."* `complementAccent` in `shared/accents.ts` turns
the hue 180° and keeps the saturation (Diamond gives orange, Ruby cyan, Jade
magenta), lifted to a lightness of at least 0.65 because straight rotation
failed contrast for Turquoise and Jade; Moonstone, which has no hue, gets the
app's text white, as the user asked. `useAccentSync` sets `--accent` and
`--accent-complement` together, so every window follows a change live. Only
the `manual` source badge uses it. `scripts/accents-check.ts` asserts the
relationship.

**Text on a solid accent is computed too: `--on-accent`.** *"i don't want red
text on a red background. i would want white text on a red background is ok.
... this needs to generalize for all the accent colors and still be
readable"* (11/11/2026, of the stop strip on Ruby). White reads at about 5:1
on Ruby and Sapphire and about 2.5:1 on Turquoise, Jade, Amber and Moonstone,
so `onAccent` in `shared/accents.ts` takes whichever of white and the app's
near-black reads better, and `useAccentSync` sets it beside `--accent`. Every
solid accent fill with text on it uses it - the start button, the stop
strip's reasons, chips, segmented and primary actions, the active project
suggestion - and `scripts/accents-check.ts` holds all seven accents to 4.5:1.
**Never put accent text on an accent tint**; that is the red-on-red the user
rejected.

**Scrollbars are a thin, quiet pill, styled with `::-webkit-scrollbar`.** The
user asked for one like the Claude app's: *"a scroll bar with just a very
subtle gray slider... not at all intrusive, and it fits seamlessly within the
color theme."* Transparent track, no arrow buttons, a translucent white thumb
inset from the edge, a little brighter on hover. Do not add the standard
`scrollbar-color` / `scrollbar-width` properties anywhere: setting them makes
Chromium ignore the pseudo-elements and brings back the default bar.

**The tabs never show a focus ring.** Alt+Tab can leave a tab matching
`:focus-visible`, which drew an accent box around "Analytics" while the user
was only reading. The active tab has its underline; a keyboard-focused one
gets a faint fill.

**The dashboard mounts `useAccentSync` once, at its root.** It used to set
`--accent` itself and mount the hook only inside Analytics, so on every other
tab there was an accent and no complement until Analytics had been opened,
and the manual badge fell back to white. That is exactly the drift the
one-hook rule exists to prevent: no window or tab sets `--accent` on its own.

**Sizing is taken from Hourglass, not guessed.** The user's Hourglass config
runs it at 250x150 — its own minimum — and its XAML caps the timer text at
18 pt (~24 px) with 10 px padding. An earlier attempt rendered a 40 px clock in
a 216 px window, which read as cramped no matter how the spacing was tuned: the
window was never the problem, the type was. Current minimums are 250x136 for
the bar and 250x220 for the ring, which needs more height because a circle is
bounded by the shorter dimension while a bar is not.

**The bar's fill spans the whole window**, edge to edge, as Hourglass paints
it. Inset inside the card's padding it read as a panel with air trapped in it.

**The ring's face box must fit inside the stroke.** The dial is squared so the
circle and its container are the same thing, then the face sits at 66% x 54% —
half-diagonal 0.85r against a clear radius of 0.88r. Sizing the face against
the *dial* instead of the circle is the bug to avoid: the dial is as wide as
the window while the circle is only as wide as the window is tall.

**The timer window appears in timelapse videos the user posts to social media.**
Its visual design is a functional requirement, not polish. Clean typography, a
genuinely attractive ring, no visual debris. When trading off information
density against looking good, lean toward looking good — the dashboard carries
the detail.

### The timer window's chrome

Everything here was arrived at by iteration and is easy to undo by accident.

- **Fullscreen exists for projecting the clock onto a big screen**, not for
  everyday use. While fullscreen, switching between ring and bar is ignored -
  the variant carries a minimum size, and applying one to a fullscreen window
  resizes it out of fullscreen.
- **Each dial has its own minimum, and switching carries the window with it.**
  A window sitting *at* the old minimum snaps to the new one, which is what
  makes the ring shrink back on the way to bar. A size the user chose
  deliberately is left alone unless it is now below the new minimum. The test is
  `width <= minimum.width + 2`, not equality, because the OS rounds.
- **Minimize and close live on the timer window itself.** It is frameless, so
  without them there is no way to get rid of it but the tray.
- **Chrome is hover-revealed in both modes.** The header tools and the
  pause/stop controls fade in on hover and are otherwise invisible, because the
  window is filmed. In ring mode the title is suppressed entirely while the
  controls are showing - there is no room for both, and overlapping them was
  the bug that took the longest to settle.
- **The dial is declared before the chrome and reordered with flexbox.** This
  is a drag-region consequence, not a styling preference. See below.

### Closing a timer mid-session: recorded, and saved for later

Until 2026-11-06, closing a timer window or quitting the app disposed the
engine **without recording anything** - so a session paused and closed, which
is the user's stated habit, was simply lost. Hourglass never did that: a
running timer that is closed goes into its **Saved timers** list (ten, in the
right-click and tray menus, with Open all and Clear) and can be reopened where
it left off.

This app now does the same, with the session recorded first:

- **Closing pauses, records, then saves.** The window's `close` event (which
  quitting also fires, for every window) and Windows' `session-end` call
  `saveRunning()` in `main/savedTimers.ts`. Running is paused first, because
  time spent closed is not work. The row is written - or updated, for a loop
  or a timer that was itself reopened - and an entry pointing at it goes on
  the list. A timer that is idle or already finished saves nothing.
- **Reopening carries on in the same row.** `reopenSaved()` restores the
  timer paused, with its pace, and the window keeps the row id, so stopping
  it later finishes that session rather than starting another. The stretch it
  spent closed is the pause that closing opened, so it is recorded and never
  counted. The window takes its project and task from the restored session
  rather than pushing the last-used project over it.
- **The list is a shortcut, not the record.** Ten entries, newest first,
  stored as JSON in `app_settings` so a timer saved by quitting is there after
  the next launch. Clearing it, or an entry falling off the end, never touches
  a recorded session. A damaged value reads as an empty list.
- **Right-click works everywhere on the timer.** Most of the window is a
  drag region, where a right-click is the OS caption menu rather than a page
  event, so `system-context-menu` is answered with the same menu as
  `context-menu`.

`scripts/saved-timers-check.ts` (24) covers the logic on a copy; a run of the
real built app over CDP confirmed that closing the window records the row and
lists it.

### The tray

One icon for the whole app, not one per timer.

- **Its tooltip is every running timer**, joined - `25:00 running | 04:12
  paused` - so two timers can be read without focusing either.
- **Clicking it hides or shows all timers at once**, choosing by whether *any*
  is currently hidden, so one click always resolves a mixed state.
- The menu covers New timer, Show timers, Settings and data, and Quit.

### Electron drag regions: check this before adding any control

This has now broken the build three separate times. It is not background
reading — it is a check to run **before** writing the JSX, not a thing to
remember afterwards.

**The rule that keeps being broken:**

> Any interactive element that visually overlaps a draggable surface must be
> the **last sibling** in its container.

Electron resolves overlapping drag regions by **document order, not
`z-index`**. Writing chrome first and content second is the natural reading
order and it is wrong here: the later element wins, so a button declared before
the thing it sits on top of is silently dead. It renders, it highlights in
devtools, it never receives a click and never fires `:hover`.

Every occurrence so far was the same shape — an interactive control added to
the top of a component that overlays the dial:

| What broke | Why |
| --- | --- |
| Ring-mode header never appeared on hover | declared before the dial |
| Ring mode could not be dragged at all | drag zone declared before the dial |
| Pace window's close button did nothing | declared before the ring |

**Before adding a control that overlays a dial, ring or card, ask:**

1. Does it sit on top of a draggable surface? If no, stop — this does not apply.
2. Is it declared **after** that surface in the markup? If not, move it.
3. Does it need `-webkit-app-region: no-drag`? Buttons and inputs get this
   automatically; a plain `div` or the container around them does not.
4. If the visual order now disagrees with the markup order, fix it with flexbox
   `order`, never by moving the element back.

**Two more rules that follow from the same mechanism:**

- **A drag region consumes mouse events at the OS level** — no hover, no
  clicks, no `mousedown`. This is why a full-width clock input once turned the
  middle of the window into a dead band nothing could drag, and why the card
  drops `-webkit-app-region: drag` entirely while a field is focused.
- **`no-drag` nests inside `drag`, but `drag` does not nest inside `no-drag`.**
  Inverting the card to make a floating panel hoverable killed dragging
  outright.

**Symptom-to-cause, since these look like unrelated bugs:**

| Symptom | Cause |
| --- | --- |
| Button visible but clicks do nothing | declared before the draggable surface |
| `:hover` styles never apply | same |
| A region of the window cannot be dragged | a `no-drag` element covers it |
| Dragging stopped everywhere | `drag` nested inside `no-drag` |

### Global shortcuts

Bindings for pause/resume, stop and new-timer, set in the dashboard by pressing
the keys rather than typing an accelerator — nobody should have to know
Electron spells it `CommandOrControl+Shift+Space`. Backspace clears, Escape
cancels.

Registration **fails silently** when another application owns a combination
(and throws on a malformed one), so failures are reported back and shown in
red. A shortcut that quietly does nothing is worse than one you know is taken.

## Source data and its quirks

3.5 years of history exists in a spreadsheet exported to CSV: **2,545 logged
hours, 2,336 timer runs, 889 active days** (2023-03-27 to 2026-09-19), plus 376
days explicitly marked `N/A` as deliberate rest.

The old timer is **Hourglass** for Windows — a _countdown_ timer with loop and
always-on-top. `Start` and `End` in the CSV are **time remaining on the
countdown, not wall-clock time**. Every one of the 2,336 rows has `end < start`,
and `|start - end|` matches the recorded hours exactly.

**A blank `End` means the countdown reached 0:00:00** — the sheet leaves it
empty when a run went to term and computes the duration from `Start` alone. Its
own Total Time column agrees on all 19 such rows. Reading a blank End as
missing data instead discards 19 real sessions and 23 hours. A row with neither
reading is genuinely untimed and gets no row: an absence of timing is not a
zero-length session.

**Consequence: the historical data contains no time-of-day information.**
Time-of-day analytics can only ever cover sessions recorded by this app. Never
present a time-of-day chart that silently includes imported rows.

### One row is one timer run

Each CSV row is an independent timer set to a round duration and usually stopped
before it expired. Verified:

- **97% of 2025-2026 rows start at a round duration** (a multiple of 5 minutes)
  — that value is what the timer was _set to_.
- **72-84% of recent runs were stopped early.** Only 16-28% reached 0:00:00.
  `planned` vs `actual` duration is therefore a real and interesting signal, not
  bookkeeping.

An earlier reading of this data — that a block is one long countdown subdivided
by task switches — was **wrong for everything after early 2023**. That pattern
appears in 22 of 22 multi-row blocks in 2023-H1 and in essentially none
afterwards (0 in 2025, 1 in 2026). The user now starts a separate timer per
task. **Do not build a "switch task without stopping the clock" feature.**

### Block labels are a category; the number is noise

`HW 1`, `HW 2`, `HW 3` are the same thing. The user has confirmed the ordinal
carries no meaning — several consecutive timers in one sitting often share a
single label. **Only the category matters.** Do not store `block_index`.

Grouping consecutive runs into a working stretch is a _derived_ analytic,
computed from wall-clock gaps between sessions. It is never something the user
labels by hand.

**Consolidated to 36 projects on 2026-09-23**, from 66, with the session count
and the hour total unchanged — every merge was a rename, nothing was dropped.
The map lives in `PROJECT_ALIASES` in `main/import/csv.ts` with the reasoning
beside it. Most of the tail was mechanical: a `Block N:` prefix, a digit stuck
on with no space (the ordinal stripper only catches ` 1`), and two typos. The
judgement calls were put to the user rather than guessed — Entrepreneurship and
Startup stay separate, every application-shaped project stays distinct, summer
homework is homework, and `Tutor` joins `Job` while `Work` does not, because
Work's tasks are a valedictorian speech and thank-you cards rather than a job.

Stripping the number leaves 68 categories across the full history, but 2026 use
is concentrated: HW (153), College Apps (75), Startup (70), Entrepreneurship
(49), Job (38), College (29), Scioly (20), Scholarships (20), Sprocket (17).
Note the drift — `College Apps` / `College Applications` / `Applications`
are one thing, and so is a bare `College` **through 5/11/2026 only**: after
that date it means college itself (Penn logistics, placement tests, club
applications), its own project `College`. The 9/23 consolidation folded every
`College` into College Apps; the user caught it on 11/25/2026 (*"why did you
merge my imported 'college' project into college apps? everything after
5/11/2026 should be put into a new project called College"*). 31 sessions
were moved and `collegeAfterAdmission` in the importer keeps a re-import from
redoing it. A label's meaning can change with the date, as a unit's can. As are `Study for APs` / `Study AP` and
`Internship` / `Internships`. Free-text labels degraded over 3.5 years, which is
the argument for projects being real rows rather than strings.

### Output tracking is a first-class feature, not a nice-to-have

**2,262 of 2,336 runs (97%) record a quantity of work produced and a derived
rate.** Examples: `19 problems` -> `0.613 problems/minute`, `126 words` ->
`39.375 words/minute`. This drives pace targets ("100 words per 20 minutes").
Any design that treats it as optional metadata is wrong.

212 distinct units appear, dominated by questions (707), words (509), slides
(159), pages (57), cells (52). They need singular/plural normalization. Nine
rows record the literal value `unquantifiable`, which must stay representable.

## Data model

`sessions` is the atomic unit: **one row per session**, where a loop of
several laps is one session. Everything else is
derived. Record more per session rather than aggregating early — aggregation can
be recomputed, lost detail cannot.

- `projects` — id, name, color, archived. The category (`HW`, `Startup`, `Job`).
  A real row, not a string, so renaming fixes history and drift cannot recur.
- `tags` — id, name, project_id (nullable). The optional second dimension,
  chiefly course codes such as `WRIT 0580`.
- `presets` — saved session durations and pace-loop intervals. **Unused so
  far**: preset buttons were removed from the timer and return only as a
  settings toggle if asked for. The table exists for that.
- `sessions` — id, project_id, tag_id (nullable), task (free text),
  **session_date**, started_at, ended_at, planned_duration_s,
  **running_duration_s** (excludes paused time), stop_reason, stop_reason_note,
  work_quantity, work_unit, unquantifiable, notes, pace_target_qty,
  pace_target_interval_s, source (`app` | `manual` | `import` | `test`),
  **laps** (1 for a single run; planned covers every lap)

`test` is what any unpackaged build writes (`app.isPackaged === false`), so a
row written by `npm run dev` or a harness is marked automatically rather than
found later. It renders as an orange TEST badge in the Data tab, has its own
Source filter option, and is excluded from every analytics query. Added
2026-11-05 after five rows written by testing sessions had to be deleted from
the real history.

This includes `npm run preview`: what is recorded there is `test`, and is
deleted with the preview's copy when it closes - see "The preview is
read-only".

`session_date` is the local calendar date, separate from `started_at`.
Imported rows know their date but not their time of day, so without it the date
would have been lost and every trend with it. It is the local date rather than
UTC because a session at 11pm belongs to that day as lived, which is how daily
totals and streaks are read.
- `pauses` — session_id, paused_at, resumed_at. Makes `running_duration_s`
  auditable rather than a number nobody can check.
- `app_settings` — key/value text, added in migration 3. Everything else the
  app calls a setting lives in a plain object in the main process and resets on
  close, which is fine for a toggle the user can see and flip again. It is not
  fine for anything the app acts on unattended: forgetting the backup folder
  means the next unattended backup goes somewhere else in silence.

**Every finished run flows through one path.** Stopped by hand, expired, or
auto-ended, each emits `completed` and is recorded in the same place, so no
path can silently fail to record. That is also what makes undo possible: the
last completed run is held per timer window, and undoing deletes the row and
restores the timing exactly rather than making it be re-entered.

`stop_reason` is a small set the user defined from their own behaviour:
`finished_early`, `tired`, `interrupted`, a free-text `other` for cases none of
them fit, plus null when they skip it. Free text lives in `stop_reason_note`, so
it stays queryable as a reason rather than disappearing into `notes`. It is
**optional and one click** — roughly 75% of sessions end early, so a mandatory
prompt would fire almost every time and the logging would stop happening.

There is deliberately **no `completed` boolean**. Stopping early is usually
success (work finished faster) or good judgement (fatigue, returning fresh), and
a boolean would render a 16% "completion rate" that reads as failure and means
nothing. `planned_duration_s` and `running_duration_s` are facts; the
interpretation belongs to `stop_reason` or to nobody.

There is **no `focus_rating`** — cut at the user's request. Work quantity per
minute is already an objective efficiency signal, and notes carry the rest.

There is **no `rest_days` table**. Days with no work are simply days with no
sessions; averages run over calendar days in the range, not active days only.
The spreadsheet's `N/A` marks existed only to satisfy conditional formatting.

There are **no terms or semesters**. Rolling windows only.

Derived, never stored: rate (`work_quantity / running minutes`), streaks,
working stretches (from wall-clock gaps), totals.

### Manual entry and editing

Two separate needs, both required.

**Every field of every session is editable from the UI**, reachable from
settings and from the session history. The user's words: this data informs real
decisions, so being unable to correct it is disqualifying. Edits are applied to
the row in place; no shadow "corrected" copy.

**Sessions can be created retroactively.** Not everything is timed — a six-hour
club meeting (Penn Electric Racing) is entered afterwards from memory. These get
`source = 'manual'`.

**A session entered by hand requires date, project, task, planned, laps and
actual; output is optional.** Required fields carry an asterisk. A missing or
unreadable field is outlined in red and named in a red line under the
buttons, and nothing is written - never a Windows dialog (see "The app speaks
for itself"). Text that cannot be read as a duration is reported as
unreadable rather than missing. Laps defaults to 1. The rule is `shared/sessionForm.ts`, applied by the form
and again by main's `sessions:create`, so a write that skipped the form is
refused too. Edits keep the smaller rule (date and actual) because imported
rows without a project must stay fixable one field at a time.

This came from a session that silently went unsaved on 11/05/2026. Three
things combined, each now fixed: the page showed **two** blue "Add session"
buttons while the form was open and the bigger toolbar one only opens the
form, so clicking it with a filled form did nothing (it is now hidden while
the form is open); the empty Project field showed a grey `HW` placeholder that
read as a value (placeholders now say `required` / `optional`); and `save()`
had no `catch`, so a rejected write vanished (it now says so in a popup and
keeps what was typed). The form's button is never disabled - a disabled
button with a grey line beside it is the failure being fixed.
`scripts/shoot.ts --only probe-add-missing-project,probe-add-unreadable,probe-add-complete-enter`
shows all three paths.

**Manual entry must not be the default surface.** Opening the app presents the
timer; retroactive entry is deliberately one step further in. The timer is the
primary path and must stay uncluttered.

`source` matters analytically. Manual rows carry approximate times, usually no
work quantity, and no pace data. **Time-of-day analytics should weight or
exclude them** — a remembered "about six hours" is not evidence about when focus
happens. Charts must never silently mix precise and remembered timings.

### Browsing the data

The table holds thousands of rows, so it is filtered and paged rather than
capped. A fixed cap is the failure mode to avoid: it silently hides the rest
and leaves no way to reach it.

**The default view is the 100 most recent sessions**, newest first, no filters.
That is the question the tab is opened to answer — what have I been doing
lately — so it must be what you land on without touching a control.

Filters, all applied in SQL rather than by slicing an array in the renderer:

- **Search** over task *or* project name, debounced 200 ms. Both, because the
  two are used interchangeably when looking for something: "the essay" is a
  task, "College Apps" is a project, and nobody remembers which one a given
  label ended up in. `%` and `_` in the box are escaped so they stay literal.
- **Project**, listed alphabetically and only for projects that have sessions.
  It was most-used first, to keep the busy few on top of 66; the user asked
  for alphabetical on 11/25/2026, once the list was down to 37.
- **Source** — Any / Timed / Manual / Imported. `source` already drives which
  rows analytics may use, so being able to see each set is how that gets
  checked.
- **Date range**, as From/To plus 7 days / 30 days / 90 days / 12 months.
- **Rows per page** — 100 / 250 / 1000 / All, as a dropdown.

Project is a column in the table as well as a filter. Task alone does not say
which category a session belonged to, and that is usually the question.

**Source and rows-per-page are dropdowns, not segmented buttons.** Four buttons
spend a row's worth of width to say one word each, and the selected one takes
the accent fill - which made a filter state the loudest thing on the page,
louder than Add session. The date presets stay as buttons because they are
one-tap shortcuts rather than a persistent selection.

**The pager is two arrows and `5 / 24`, kept small and on the left**, with
Undo / Redo / Add session on the right of the same row. It reports a position;
it should not look like the primary action of the page. Between the dropdowns
and this, the controls went from five full-width rows to three.

Rules that hold it together:

- **Totals cover the filter, not the page.** `querySessions` returns the row
  count and summed hours for the whole filter, so turning a page cannot change
  the figure in the header.
- **"All" is a real option.** A null limit means no limit — SQLite reads a
  negative `LIMIT` as unbounded.
- **The pager sits above the table**, because "All" runs to thousands of rows
  and a control below that is one nobody reaches.
- **Any change to a filter or page size returns to page one.** Staying on page
  14 of a filter that now has three shows an empty table.
- **A date filter excludes undated rows rather than guessing.**
  `session_date` arrived in a later migration, so rows can be null. Comparing
  those through `COALESCE` sorts them before every real date, which means an
  open-ended `to` sweeps them in while a `from` drops them — the same row
  appearing or vanishing depending on which end of the range was typed. They
  show only when nothing is filtered.
- **Date inputs need `color-scheme: dark`.** Chromium otherwise paints the
  native calendar glyph for a light page: a black icon on a near-black field.

Three layout faults that each looked like something else, all found by
screenshotting the real dashboard rather than reading the markup:

| Symptom | Cause |
| --- | --- |
| Every row twice as tall as it needs to be | `2026-02-20` wrapping; the date column needs `nowrap` |
| Table cramped beside a third of an empty window | `.panel` capped at 900px, a reading width; the Data tab opted into `.panel--wide` at 1500px. Both caps are gone now — see **Width belongs to prose, not to panels** |
| A dead gap between the numeric columns | they were absorbing the spare width; give it to Task with `width: 100%` |

Giving Task the slack then squeezes the numeric columns into wrapping
`1.5 question` over two lines, which undoes the height saving - so `.num` is
`nowrap` too. Fixing one of these without the others makes the table worse.

**Deleting an imported row asks twice.** Imported rows are 3.5 years the app
did not record, sitting in the same table as a session from ten minutes ago
with the same Delete button beside them — the only place where a misclick costs
something this app cannot reconstruct. App-recorded and manual rows keep the
single confirmation; a second dialog on every delete would train the reflex
that makes both meaningless.

**Replacing an import is confirmed; a first import is not.** Replace deletes
every imported row before writing the new ones, which is the largest
destructive action in the app and the only one hiding behind a button labelled
as an import. A first import has nothing to lose, so it goes straight through.

**The import must report its failures.** `commit()` once had no `catch`, so a
rejected invoke left the button disabled forever and said nothing — the import
never ran, the Data tab stayed empty, and nothing on screen connected the two.
The button also sat below the full projects table, which at 66 projects is a
scroll long enough that choosing a file looks like the whole interaction. Any
destructive or long-running action in the dashboard needs both: a visible
trigger and a visible failure.

### The Analytics tab

**Every panel carries its own range, and there is no central one.** There was
one `Averages over` picker at the top of the tab, shared by the figure row and
every panel below it, on the argument that one definition of "the past 8
weeks" cannot disagree with itself. The user rejected it in those terms:
*"you're misunderstanding the spec. every single PANEL needs to have a
timescale control dropdown somewhere that will change how the data is viewed!
it shouldn't be one central control"*. They are right that two things were
conflated. What the shared picker was protecting is that the same words cover
the same days everywhere, and that still holds — every control reads `WINDOWS`
and resolves through `windowRange` in `shared/windows.ts`. Only the *choice* is
local.

- **A choice is stored per target, sparsely**, in the same `app_settings` row
  as the layout (`Layout.ranges`). Sparse, so a target nobody has touched
  follows its default if the default ever changes — the same argument as
  appending an unknown panel rather than treating a stored order as the
  complete list.
- **Two tiles in the figure row deliberately have none.** The baseline tile
  compares the first year against the last and both ends have to be fixed for
  that to mean anything; wired to a control it read +321% on one setting and
  +295% on another, the same claim with two numbers. (The baseline tile has
  since gained a one-ended control, below; the insights card has no control
  at all, because each insight reads its own window - see "The fun fact
  became insights".) A
  dropdown that cannot change the figure beside it is worse than no dropdown.
- **Narrowing has two shapes, and `shared/ranges.ts` exists because of it.**
  An aggregate that still carries dates — `daily`, `ratesByUnit`, `pace` — is
  filtered in the renderer. Three others had already thrown their dates away:
  `SUM(hours) GROUP BY project` over the whole history has no "past week"
  hiding inside it. So the main process sends those three again grouped by day
  (`projectDays`, `hourDays`, `plannedRuns`) and they are re-totalled per
  range. A panel must not have to know which shape it was handed.
- **`bucketMinutes` is shared with the main process** for the same reason: the
  renderer re-buckets the planned-length chart per range, and two copies of
  the thresholds would drift — with the drift looking like the range control
  changing the shape of the chart.
- **`all` means no filter, not `windowRange('all')`.** Every window ends on the
  **last complete day**, which is right for an average and wrong for a
  calendar — it would leave today's square unfilled on a grid whose whole job
  is to show that today is filled.

**A rate is only comparable within one unit AND one subject.** The rate panel
was a scatter of every session, and it was unreadable for a reason that was
not about the scatter: *"this graph doesn't tell me anything! i can't read any
data points, are you trying to tell me if im getting more efficient? that
doesn't make sense because right now you would be comparing MATH 1410
questions to CIS 1200 questions"*. The unit rule was already in this file; the
subject half was missing, and without it no movement in the series could mean
anything. There is now a course picker beside the unit picker, the title names
both, and the sessions pool into weekly or monthly bars with the value written
on each - the Hours-by-project format, which the user named as the one they
can read.

- **The bar is the pooled rate**, total quantity over total minutes, not the
  mean of each session's rate. Those are different numbers: a ten-minute
  session at 2 a minute and a two-hour session at 0.5 average to 1.25 one way
  and 0.58 the other, and only the second answers "how many did I get through
  per minute of work".
- **Empty buckets are left out, not drawn as zero.** The hours chart does the
  opposite and is right to - a week with no work really is zero hours. A week
  with no sessions has no *rate*; a bar at zero would read as a collapse in
  pace.
- **Sessions under five minutes and manual sessions are excluded**, and the
  caption says so. A quantity over two minutes is where every
  impossible-looking rate in the history came from, and a manual row's
  minutes are a remembered estimate - which `CLAUDE.md` already says to
  exclude wherever timing is the point.

**`shared/courses.ts` is a stand-in for tags, and should be deleted when tags
are real.** Course codes live in the task text the user already types; `tags`
exists in the schema for exactly this and nothing writes to it. When something
does, this file is replaced by a join, not extended.

The pattern is not the obvious one, and the difference is measured. Over the
2,353 quantified sessions a naive `[A-Za-z]{2,5} ?\d{3,4}` found 24
"courses" and **half were not courses**: `ALYZE 2022` from "Analyze 2022",
`EVIEW 645` from "Princeton Review 645+", `RNELL 100` from "Cornell 100",
`GRADE 2019`, `LANG 2018`, `PRING 2027`, `ST 1600` from a video title. Two
rules remove all of them:

- **The letters must be capitals as typed.** Every real code is written that
  way; every false positive came from an ordinary word. This would need
  revisiting if the user ever typed one in lower case.
- **A number in 1900-2099 is a year, not a course number.** A real course
  numbered in that span would be missed, which against twelve invented
  courses is the right way round - and those sessions still appear under All
  courses.

Only 114 of 2,353 quantified sessions carry a code at all, so **All courses is
the normal case and says plainly that it mixes subjects**. The picker lists
only the courses present in the chosen unit: offering `CIS 1200` while
`words` is selected is an option that selects an empty chart.

**One comparison box, not three readings of one number.** The tab showed
"3.21 h a day over the past week", "3.75 h a day worked in the past week" and
a Stats table whose first row was 3.21 again. The difference was that the
first divided 22.5 hours by 7 calendar days and the second divided the same
22.5 by the 6 days that had work on them - defensible separately, indefensible
together, and the user said so: *"look at how much redundant data there is...
I want ONE general box that i can quickly do comparisons on."* Both tiles and
the whole Stats panel are gone. `CompareBox` asks [Average|Median] hours per
[day|week|month] over [range] and answers with one figure, the same statistic
over the previous period of equal length, and over all time.

- **Only the calendar-day reading survives**, which `CLAUDE.md` had already
  settled: dividing by worked days answers how long a working day is, not how
  much gets done. The percentage moved from -31% to -41% as a result, because
  the worked-day version was comparing 6 days against 7.
- **An option that can only answer "—" is not offered.** `grainsFor` lists
  only the grains a range is long enough to fill, so "hours a month over the
  past week" is not in the menu rather than in the menu printing an em dash.
- **A grain that stops fitting is not forgotten**, only unused. Shortening the
  range falls back to the longest grain that fits and widening it returns to
  what was chosen.
- **All time has no previous period**, so there is no percentage. Comparing it
  against the stretch before the first session would be comparing against
  zero, and "up ∞%" is the loudest possible way to say nothing.
- The baseline tile stays and is **not** a duplicate: the box compares a
  period against the one before it, the baseline compares the present against
  a fixed point three years back, and no setting of the box produces that.

**The baseline tile's range moves one end only.** It had none at first,
because a comparison with both ends moving is not a comparison - wired to the
old shared window it read +321% on "past week" and +295% on "past year", the
same claim with two numbers. That was right about the first year and wrong
about the recent end: those are two different and equally true claims, and
what was missing was a caption saying which. So the first year stays fixed,
the control chooses what is held against it, and the caption names it -
"against your first year · 0.74 h a day then, 2.93 h a day over the past 12
months". Measured across its four windows: +295% over 12 months, +314% over
90 days, +472% over 30 days, +333% over the week, with the `0.74 h then`
unchanged in all four. **All time is not offered**: it contains the first
year, so the tile would be comparing the history partly against itself and
the percentage would fall as the history grew, which reads as getting
worse.

**The fun fact says what was done, not just how much.** *"285 components means
285 components CADded across XYZ sessions... it shouldn't just tell me '285
components.'"* The verb map in `shared/facts.ts` is built from the user's own
history - the distinct `work_unit` values listed by frequency against a copy
of the real database, and for each frequent one a sample of its tasks read -
not from guesses about what the words might mean. That is where `components`
→ CADded comes from: all 49 of its sessions are tasks beginning "CAD".

- **Where the work genuinely goes two ways, the tasks decide.** `page` is the
  case: 63 of them, split between a novel read in Chinese (`Read 三体`,
  `读三体`) and a Bio workbook worked through. `verbFor` counts which kind of
  task dominates rather than taking the first match, so one `Review Answers`
  among sixty written pages does not flip the sentence. The payload carries a
  sample of tasks per unit for this; a unit typed as a phrase (`seconds
  edited`) already contains its verb and is left alone.
- **Never a bare noun.** The fallback is "done".
- **Numbers are exact.** An earlier version wrote "nearly 300k words", which
  reads well and throws away the figure the card exists to show - *"no. big
  numbers should always be exact"*. 292,358, and a fractional quantity keeps
  its real precision with trailing zeros trimmed.
- **The verb map is still where output sentences get their verbs**, now
  read by the insights card below rather than by a fact tile.

**The fun fact became insights.** *"It doesn't just have to be about the total
amount of work. It could also be about the efficiency... The fun fact should
help me make sense of the data. It shouldn't just be raw data... I want you to
basically just have insights."* `shared/insights.ts` builds every statement
the history supports; `components/InsightCard.tsx` shows **exactly one**.
Each is a figure, the sentence it completes, and one small line of the
numbers it rests on, so it can be checked rather than trusted.

- **One at a time, chosen when the tab opens, with no way to step.** *"there
  should only be 1 fun fact at a time. i don't want an arrow button to click
  through these."* There was a ‹ › stepper with `3 / 21`; it is gone. The
  Analytics tab mounts each time it is shown, and the payload handler draws a
  random number and reads the id shown last (`dwt.lastInsight`, so it holds
  across launches). `pickInsight` weights toward the strong insights and
  never repeats the last one. Nothing changes while the tab is being looked
  at. Both values are read off the render path, for the reasons given beside
  the old fun-fact state.
- **No range control - the one panel without one.** *"only that panel should
  NOT have a timescale button."* Each insight reads the window its sentence
  needs, set in `PLAN` in `insights.ts`, and its detail line starts by naming
  it: records, streaks, totals, output and pace trends are all time; what is
  taking your time now (top project, top course) is the past 30 days; habits
  (weekdays, timers stopped early, share of days worked) are the past 12
  months and a typical working day the past 90; a comparison takes a period
  against the one of equal length before it (project share: past 12 months
  against the year before; session length: past 90 days against the 90
  before). The sentences themselves carry no window, so the detail line is
  the one place it is said.

- **What it says** is whatever the user kept from a list of candidates.
  *"make like a hundred of these fun facts. Make it so that I could never run
  out"* - so 152 were drafted, each computed on the real history, and written
  to `Documents/Deep Work Tracker/insight-candidates.md` for the user to mark
  by number. Everything not cut was built: about 125 builders, 111 of which
  fire on the history as of 11/06/2026 and the rest waiting on data only this
  app records. They live in four files by subject: `insights.ts` (the first
  seventeen, the plan and the choosing), `insightsDays.ts` (calendar, streaks,
  the shape of a day), `insightsWork.ts` (timers, output, projects,
  milestones, the quirky ones) and `insightsClock.ts` (time of day, pauses,
  stop reasons). `insightKit.ts` holds what they share, including the rules
  below as code. **A new candidate goes on the list for the user to pick,
  not into the card** - round 2 is on the list, unbuilt.
- **Every insight has a minimum sample and is skipped below it**, and every
  comparison has a floor below which it is not worth saying - a weekday 3%
  above average is not a strongest day. The numbers are `INSIGHT_MIN`, and
  `scripts/insights-check.ts` tests each insight's arithmetic on a fixture
  worked out by hand and again one step under its threshold, where it must
  not appear. An insight that speaks from too little data looks exactly like
  one that works.
- **Time of day is app-timed rows only**, at least 20 sessions over 5 days.
  On the history as of 11/06/2026 there are two, so the fifteen clock
  insights are built and silent - which is right, and they turn themselves
  on.
- **Pace is never compared across units or courses**, only within one of
  each, and pooled (total quantity over total minutes), with manual rows and
  runs under five minutes left out - the rate panel's rules. The sentence
  says "pace", never "better": a course getting harder is the usual reason a
  rate falls, and the card cannot tell the difference.

**The rules the user taught by cutting candidates.** These are the spec for
every insight written from here on. Each came from a cut, and each is
enforced in code rather than remembered - `insightKit.ts` holds them and
`insights-check.ts` asserts that what was cut cannot come back.

- **No comparison under 20%, and never a zero.** *"not really that
  interesting, number is too low/too small for any causality"* (+3% fall
  against spring); *"don't have a +0% bro that's sad"* (911.3 h against
  911.0 h this year to date). `moved()` is the 20% floor every comparison
  passes through, and `buildInsights` drops any insight whose headline is a
  zero - in one place, so an insight written later cannot forget.
- **Patterns of *when* read flexible work only.** *"no shit that's when i
  scheduled JPL to happen. Now, if it was like 60% of your CIS 1200 HW gets
  done on wednesdays, THEN that's a little more interesting."* Weekday,
  month, month-end and time-of-day insights read `flexibleRows`: everything
  except scheduled projects and meetings. Scheduled is a named list
  (`SCHEDULED_PROJECTS`: JPL, PER, Scioly, Job, Internship, Boeing,
  Sprocket) plus a shape test for the rest - one weekday holding 40% of a
  project's sessions, a third of its tasks meetings, or a typical session of
  2.5 h or more - which on the real history also catches Brahma Tech. Any
  task containing "meeting" is scheduled whatever its project. Records and
  streaks still read everything: a record set at a competition is a record.
- **Nothing the user obviously knows.** *"Bro i work everyday that's not
  very interesting lol"*; *"i know how many courses im taking"*. Cut: the
  same date in every year, days a week, the course count.
- **Stops, laps and runs to zero come from app-recorded sessions only.**
  Imported rows were laps of untracked Hourglass loops as often as single
  runs, so "stopped early" and "ran to zero" read from them were wrong.
  `isTimerRun` is app-only, and those insights wait for 30 app-recorded runs
  (`APP_RUNS`, and `INSIGHT_MIN.timerRuns`), loops for 5. Planned length
  alone - the favourite timer, round five minutes - still reads imports,
  because what a timer was set to is not affected.
- **Question counts drifted, so question rates stay recent.** *"inaccurate
  bc i think i changed how i count question completion"* about a +679% CIS
  1200 trend. `DRIFT_UNITS` (question, problem) are compared only within the
  past 90 days and never trended latest-against-first. **This is a known
  risk for any unit:** a unit's meaning can change without its name
  changing, and a long-range rate trend would report the change of
  definition as a change of pace.
- **An ended project is a finished chapter, not a lapse.** *"sprocket has
  gone quiet, because im not in high school anymore!"* There is no "gone
  quiet" insight, and the project-share shift never reports an ended project
  falling (`ENDED_PROJECTS`, plus anything idle 90 days).
- **No "came back to <task>".** *"that makes it seem like i don't script
  videos. false. i just coincidentally had the same session name"*. Task
  names repeat by coincidence, so a gap between two sessions with the same
  name says nothing about the work.
- **Nothing that restates another panel.** *"don't duplicate the baseline
  tile"*.
- **Typos in course codes are aliased, not counted.** `CIS 1299` was a
  sixth course that does not exist; `COURSE_ALIASES` in `courses.ts` maps it
  to CIS 1200.

**What the user liked, and what that means for the next ones.** Favourites
open three times as often (`FAVOURITE`) and "where it all started" a
quarter as often (`NOW_AND_THEN` - *"put it in rotation every so often"*).
The favourites were calendar moments (8 of 13 holidays had work), on this
day (*"love the 'this is what you did 2 years ago'"*), what opens and closes
the day, honest real-world equivalences stated with their basis (*"i did
NOT know that about 82 wtf"* - 132 decks of slides), hour marks crossed by
projects, milestones with forward projections (*"because then i want to
RACE to get there"*), records set recently, and fair before-and-after
improvements (*"latest 100 h took 24 days against 114 for the first... put
more stats like these"*). Round 2 of the candidate list is ideas in those
shapes.
- **Stopping early is reported as a habit, not a failure rate**, for the
  reasons under "There is deliberately no `completed` boolean".
- **Every insight is built from dated sessions.** The payload carries
  `sessionRows` - every counted, dated session, cut to the fields the card
  reads - because medians, records, courses and rates do not survive being
  summed by day. Its `hour` is null for any row not recorded by the app, so a
  time-of-day claim cannot be built from an imported row by forgetting a
  filter.
- **With nothing worth saying the card is left out** and the row closes up.
  It used to say so in place, because the range control lived on the card
  and a vanished card would have taken the only way back with it; with no
  control there is nothing to keep it for.
- **The old `fact` range target is gone.** A `fact` value stored by an
  earlier build is not a range target any more, so `resolveLayout` drops it
  on read like any unknown key - nothing to migrate, and `insights-check`
  asserts it. `buildFacts`/`pickFact` in `facts.ts` are no longer rendered;
  `scripts/stats-check.ts` still covers them.

**The year in review, in December only.** *"add a 'spotify wrapped' thing
that gives a fun breakdown of my working stats for this year. make it expire
by the end of every year. it should look super cool too"* (12/02/2026). A card
at the top of Analytics opens a full-window story inside the dashboard -
progress bars, click or arrows to move, Escape to close. No new window, IPC or
query: every figure comes from `sessionRows`, through `insightKit` helpers, so
it cannot disagree with the rest of the tab.

- **`wrappedYear` in `shared/wrapped.ts` is the whole date rule**: December
  only, the current calendar year, gone on January 1. Making it run all year is
  a one-line change.
- **A slide the year cannot support is left out**, and the insight rules
  apply: there is no this-year-against-last slide in 2026, because -5.8% is
  under `moved()`'s 20%. `scripts/wrapped-check.ts` (34).
- **Colour is palette C**, fixed and not the app accent - see "The 3D stage
  and palette C" below. (It was three fills from the accent until 12/03.)
- **Advancing past the last slide closes from a `useCallback`, not from inside
  a state updater** - the same fault as the panel drop that committed the
  wrong order, and evidently an easy one to rewrite.
- **Back and Next are buttons in a footer**, beside `3 / 13`, as well as the
  arrow keys; the first slide is a floor and the last says Finish. A slide
  arrives from the side it was stepped to, so going back does not read as
  forward.
- **The DOM's motion is transform and opacity only**: the headline counts up
  to its figure over 850 ms (the drifting shapes and row bars are gone; the
  scenes carry the motion now).
  Only a headline that starts with a number and has no slash counts - a
  percentage or a date counting up reads as one still being computed - and
  the last frame is the builder's own string. `prefers-reduced-motion` turns
  all of it off.
- **The harness photographs Wrapped under `--reduced-motion`.** A hidden
  window draws about a frame a second, so a count-up was captured mid-way and
  read as 830 h for 1,007 h - a figure that looks like data and is not. Any
  probe reading an animated value has the same exposure.
- **The slides added on 12/03** - where the year started, new projects (first
  seen anywhere in the history this year, so it reads every row), biggest
  week, longest session, strongest weekday (flexible work, past
  `weekdayLift`), peak hours (app-timed, past `peakShare`), the top five
  outputs and eight-hour workdays - each follow the insight rules. Two cuts
  are deliberate: **no slide counts units** (2026 has 103, because a unit is
  free text, so the count is about typing), and **the longest session is
  dropped when it prints the same figure as the biggest day** (01/17 was one
  15.0 h session). The output rows' bars are hours, never quantities across
  units. `scripts/wrapped-check.ts` (61).

**The 3D stage and palette C (rebuilt 12/03-12/04/2026).** Every slide now has
a WebGL scene behind its text. The design is
`docs/superpowers/specs/2026-12-03-wrapped-style-frames-design.md`, the build
plan is `docs/superpowers/plans/2026-12-03-wrapped-restart-build.md`, and each
slide was built to a still frame in `notes/wrapped-frames/NN-<id>.png` (six
of them to running prototypes in `notes/wrapped-frames/proto/`).

- **Architecture.** `components/wrapped/Stage.tsx` owns one `WebGLRenderer`
  for the whole story. Each slide's scene is `wrapped/scenes/<id>.ts`, a
  factory loaded lazily by file name, given a `SceneContext`: the renderer,
  size, slide, the year's rows and all rows, the year, `palette` and
  `textBox`. A scene returns `frame(t)`, `still()`, `introMs`, `skipIntro()`,
  `resize()` and `dispose()`, and must free everything it made. The host
  renders the scene into a target, then a finish pass copies it to the screen.
  **Never create a second WebGL context.**
- **Palette C replaces the accent here.** Wrapped no longer follows the app
  accent: `shared/wrappedPalette.ts` holds night `#0b0c10`, paper `#f3efe6`,
  ink `#16181c`, light `#f2f4f7`, pink `#ff3d8b`, orange `#ff8a1f`, yellow
  `#ffd23f`, cyan `#2ec5ff`, cobalt `#1f4fd1`, and `SLIDE_LOOK` gives every
  slide its ground and headline colour. `wrapped-palette-check` (48).
- **Nothing darkens the text.** No plate, scrim, vignette or text-shadow; the
  finish pass's grain, vignette and glow are zeroed. Art keeps off the words
  by composition, and under them it fades away to the slide's own ground
  through the text mask below.
- **The text mask is very slight** (12/17/2026). The user removed it (*"can
  you just remove the mask altogether on all slides"*), then brought it back
  *"very, very slight"*: `SLIGHT` (0.4, raised from 0.25 on request) in `textMask.ts` scales every
  slide's `STRENGTH`, including the whole-shell and whole-clump dimming that
  reads the same texture. The story check fails contrast on 12 of 15 slides
  at this setting, which is the accepted cost; `MASK_ON` false draws it
  empty. The strengths below are before `SLIGHT`.
- **The text mask: a wide soft box per line, shared by every scene**
  (12/16/2026). `components/wrapped/textMask.ts` draws, for each rendered
  line of headline, caption and detail - plus the footer controls (Back, the
  count, Next) and Close - the line's box expanded by 2.5% W, held at 1, then
  falling to 0 over `4 x max(12, 0.014 W)` CSS px with a smoothstep (the
  blossom walk's old `QUIET` shape, the one the user liked). `Stage` makes it
  once per story: one half-resolution canvas, uploaded as one texture, handed
  to every scene as `ctx.textMask`, freed on close. A scene includes
  `TEXT_MASK_GLSL` and fades its **art** toward its **own ground** at that
  pixel by `textMask()` - never darkens a light ground or lightens a dark one,
  and where a shader computes ground and art together it splits them first.
  **A new scene must apply `textMask()`** or its art sits on the words.
  The mask finds lines by the `.wrapped__*` class names (`LINES` in
  `textMask.ts`) - renaming those classes silently turns it off.
  - **The fade is faint, and only as strong as each slide needs.** The full
    clear box still read as a hole (*"the masking around the text is still
    super ugly"*, 12/17/2026); of four mock-ups the user picked a partial
    fade, so the art steps back behind the words rather than vanishing.
    `STRENGTH` in `textMask.ts` gives each slide the lowest of 0.45 / 0.6 /
    0.75 / 0.9 / 1 that holds 4.5:1 in the story check, animated and reduced
    (bigday, closing and first 0.45; peak, streak, timer 0.6; most 0.75; hours and
    years 0.9; course 1). A new slide defaults to 1 - measure it,
    then lower it.
- **Visuals take most of the screen.** `TEXT_BOX` in `Wrapped.tsx` is sized
  for the widest headline any slide can have and is only a layout hint for
  composition; holding art clear of all of it left half the window empty.
  The mask clears the actual lines, so art may run right up to them.
  - It **follows the entrance**: while a line, the slide or the counting
    headline is animating, the mask is redrawn every frame with each line
    scaled by how far its fade has got; otherwise only on text show, resize
    and slide change (emptied on slide change, so no halo of the previous
    words reaches the next scene or the zoom). The frame loop stops asking
    3 s after the text shows, once it has settled.
  - Measured by `scripts/wrapped-story-check.ts`, which holds every text line
    **and the footer controls and Close** to 4.5:1 against the pixels behind
    them; `scripts/wrapped-textmask-check.ts` pins the box shape.
  - **Rejected, and not to come back:** a mask shaped like the letters, which
    traced every word in the ground (*"the blue outline looks horrendous"*);
    and any glow round the words. Before the mask, each scene measured lines
    itself and capped its own light under them (`lineRects`/`placeRects`/
    `capFor`, per-vertex caps and `CAP_PILE` in `projects`); all of that is
    gone. `lineRects` survives only for `projects`' label layout.
  - **Two scenes use it differently.** `course` keeps a faint pale patch -
    the user's choice on 12/16: under the mask the sky lifts to at least
    `#8cbaef`, blossoms and petals stay over it lifted toward white to luma
    0.78, and only the wood fades. `bigday` feeds the mask into the stain's
    own keep-off edge instead of fading ink to paper, because fading punched
    pale blots into the stain.
- **Abstract, never photoreal.** *"the tree ring looks too much like an
  actual tree. it should be more abstract. remember, you are not very good at
  creating realistic looking things"* (12/04/2026, of a `years` slide built
  from photographs of real end grain). Reference research is for **structure
  and behaviour**, not surface: get the anatomy and the physics right, then
  draw them in the story's own language - strands, dots, lines, flat palette
  colour. The instruction to research a reference, given alone, produces
  photorealism, which lands in the uncanny zone and reads as cheap CGI. A
  scene that could be mistaken for a photograph is a defect. Every other
  slide is already drawn this way, so a photographic one is out of step with
  its neighbours as well.
- **The dots rule, and what it does not cover.** *Light is dots or strands,
  never flat patches* - a glow, halo, haze or bloom is drawn as particles or
  rays. It applies to **light only**: a sky, water or paper ground is a smooth
  shade, and ink on paper is pigment with brush grain, not speckle. Both were
  over-applied once (a moonrise whose whole sky read as TV static, ink
  mountains hollowed by white speckle) and corrected.
- **No smoke blooms, no flat glow patches**, even where a frame shows one.
- **`introMs` is at most about 3 s**, and the text waits for it. **A skipped
  intro eases the remainder in over ~350 ms**; snapping is a visible pop and
  was a review finding on four scenes.
- **`compileAsync` only caches with a render target bound**, so every scene
  warms up through `warmUp()` in `sceneKitA.ts` rather than calling it
  directly. three.js keys a program partly on where it writes: compiled
  against the screen, the programs the first real frame needs are compiled
  again and the block moves rather than goes. Measured on `course`: 1,426 ms
  inside `compileAsync`, then 1,337 ms in the first render, 9 programs
  becoming 14. A 1x1 target is enough to match. `closing` shipped without it,
  so the aurora fix was only half working for a day, and two builders found
  it independently - which is the argument for one helper rather than a
  fourth copy of the six lines.
- **GLSL inlines every call**, so count how many times `main()` calls an
  expensive function: that many full copies are in the program. Loop over
  repeats instead of unrolling them. Aurora went from 4,091 ms to 310 ms by
  looping alone.
- **Colours are cleared as given: `setClearColor(new Color(hex))`.** On 12/04
  a "fix" converted the clear through `convertLinearToSRGB`, and every night
  slide turned a flat grey (58,59,68 instead of 11,12,16) - the user caught
  it in the preview. Three already writes the clear so the finish pass shows
  the hex. **No check measured the ground**, which is why it shipped;
  `scripts/wrapped-story-check.ts` reads a corner of every slide now and
  holds a night one to (11,12,16) within 3. Inside a scene,
  uniform colours that a shader outputs directly do need `display()`.
- **The reduced-motion still waits two animation frames for the text.** The
  text mask is drawn from the text on screen, and `Wrapped.tsx` does not
  *render* the text until `onTextShow` - so a still drawn in the same tick as
  that call finds no lines and draws the one frame reduced motion ever gets
  with the art unfaded under the words. One frame is not enough either: React
  commits through its scheduler, which posts a MessageChannel message, and a
  macrotask can land after an animation frame. `maskSoon` in `Stage.tsx` is a
  follow chain: it measures from the second frame on, keeps going a frame at
  a time until the headline is there, then redraws the still. (Found with the
  per-line caps the mask replaced: on a first visit, no wait and one frame
  measured identically - streak's headline 4.26:1, projects' caption 1.23 -
  and two frames 4.96 and 8.42. The animated path never showed it, because
  its next frame re-measures.) **Any new check of a masked slide runs
  `--reduced-motion` as well as animated.**
- **Rebuilding under a running preview breaks it**: lazy chunks are renamed
  and the open window's imports 404. Close the preview, build, reopen.
- **The stage runs under the bars and the footer.** `.wrapped__advance` is
  `position: static` so the stage's containing block is the whole window;
  it was once clipped above the footer.
- **Back does not reverse a transition** - a slide arrives from the side it
  was stepped to, but the scene transition itself always plays forward.
- **The move between slides (`transitions/match.ts`, 12/16/2026) is a
  physical zoom**: 750 ms into the patch of the outgoing frame whose colour
  is closest (Oklab) to a patch of the incoming one, ties broken toward
  detail, then 750 ms out of the incoming patch (*"right now it's too
  fast"*). The zoom magnifies a screenshot, so it blurs: as it deepens the
  picture fades into one flat colour, the mean of the two paired tiles, solid
  across the deepest stretch, and the next slide opens out of that same
  colour - *"when it's all the way zoomed in, the colors should match
  exactly."* No brightness ceiling, and no colour neither slide contains.
  `first`'s `CLIMB` and `streak`'s burn hold are timed against its
  `DURATION_MS` (1500). The outgoing scene keeps its own clock through the move
  (`outgoingAt` in `Stage.tsx`); it used to restart at 0 under the zoom.
- **Back and Next hand focus back to the stage** after a click, or the next
  arrow key lights the button's focus ring.
- **`npm run lint` ignores `notes/**` and `.superpowers/**`.** The notes carry
  three.js's own sources, which crashed eslint with `Invalid string length`.

**The pond (`month`, 12/05/2026).** The storm was rejected (*"not the right
visualization for the biggest month"*); the pond replaced it from a mockup
approved over 18 iterations (`pond-white-v18.html`), which is the spec. Paper
ground, cobalt headline, white water in perspective, ink ripples and specks:
eleven small drops, then January as one big drop with a crater, a
quarter-strength shake and a front that erases the smaller ripples it passes
and shoves the specks, then drizzle with no lull and a big drop every 6-9 s.
On 12/17 it became a marsh (*"make this look more like a swamp/marsh. add some
grass"*): forty ink reed clumps on the water plane, some with cattails, each
with a faint reflection broken into dashes, and a line of grass in uneven
clumps along the far shore. The reeds bend to wind from the left in gusts that
travel across the marsh, and each ripple front kicks the clumps it
reaches - January's most of all (*"they should also be affected by the
rain"*). The sway is two lightly damped springs per clump, run on the CPU
(`stepSway`), so a reed swings past upright and settles over seconds:
*"they go back to their equilibrium position too quickly"* was the
verdict on driving the bend straight from the wind and the water. Blades
stand at their own angles, fanning both ways. A clump near the words dims as one piece rather
than being cut by the mask; `first` does the same with whole firework shells
(*"tf is this"* - a mask box truncating bursts reads as a hole). It shows no
data. One full-screen draw; cheap by three rules the user gave -
dead drops culled on the CPU, the height gradient analytic per drop in one
pass, and a drop skipped per pixel outside its ring band. The schedule, cull
and packing are pure in `shared/wrappedScenes/month.ts`, pinned by
`scripts/wrapped-month-check.ts`. Under the text the ink fades to the white
water through the shared text mask - the art goes quiet, nothing is laid
over it.

**The blossom walk (`course`, 12/16/2026).** A walk forward through a cherry
grove with the camera looking straight up: blue sky, a pale sun, trees
passing overhead, petals falling. It replaced the shan-shui scroll, from a
mockup approved over several rounds (`notes/wrapped-frames/proto/12-course-blossom-walk.html`),
which is the spec for the look; the design is
`docs/superpowers/specs/2026-12-16-wrapped-rev2-blossoms-neon-design.md`.

- **Straights and 90-degree corners, never wandering.** *"You walk forward,
  but I make like turns at like 90 degrees."* The path, the trees beside it
  and which ones are in view are pure in `shared/wrappedScenes/walk.ts`,
  pinned by `scripts/wrapped-walk-check.ts`; the heading never turns more
  than 90 degrees off its base, so the walk cannot coil back on itself.
- **Nothing pops.** A tree is written into a slot only beyond
  `visibleRadius`, and petals fade to nothing before they are recycled and
  are spawned where the far fade hides them. *"there should never be any
  sudden disappearances"*.
- **The memory rule: a fixed pool.** *"optimize it so that it doesn't like
  eat all my ram"*. 384 tree slots of 320 instanced blossoms and 96 branch
  segments each, and fixed petal buffers (5,000 specks, 360 near petals),
  allocated once; a tree is rewritten in place, `retained()` runs only when
  the walk crosses a 3-unit segment, and `frame()` allocates nothing.
  Camera-relative positions are taken in doubles on the CPU so a long walk
  keeps its precision. Measured over a 60 s hold: heap +1.55 MB, live GL
  about 16 MB. `scripts/wrapped-grove-check.ts` pins the slot writer.
- **Blossoms write depth only where they are opaque.** A depth prepass that
  wrote under a translucent bloom hid the blooms behind it and let the
  branches show through as dark scribbles; the prepass now discards below
  0.99 alpha and the per-bloom variation is a lift toward white, not alpha.
- **Specks are soft ovals capped at about 7 px** and fade out rather than
  grow. The mockup's uncapped rectangles read as glitch debris on the GPU.
- **Under the text** the scene changes only its own art, through the shared
  text mask: the sky lifts to at least `#8cbaef`, blossoms and petals lift
  toward white (luma 0.78), the wood fades out. A faint pale patch is the
  user's choice (12/16) - fading the canopy to bare sky left a visible
  rounded hole in it.
- The warm light is a gain, `dst * (1 + k)`, not additive, so it warms the
  pinks without washing them to white.

**The closing headline stays type.** A pink neon sign standing on the hill
was built from the same spec on 12/16/2026 and reverted the same day: *"undo
the neon sign it lowk looks atrocious"*. Do not bring it back.

**Verifying a scene without the preview: the shoot harness.**
`npx electron-vite build`, then
`npx esbuild scripts/shoot.ts --bundle --platform=node --format=cjs --external:electron --outfile=out/shoot/index.js`
(the build empties `out/`, so re-bundle after every build), then
`npx electron out/shoot/index.js --live --console --csv "<backup csv>" --out <dir> --wrapped-at <N> --times 800,3000,10000 --size 1600x900`.
It runs in a throwaway profile and presses Next until the count reaches
slide N. The real 11-30 backup has 13 slides and no `peak`;
`scripts/wrapped-peak-fixture.ts` generates a CSV that has one. Times below
~1.1 s land inside the slide transition. Captures are pixels: read a
background value with `System.Drawing` in PowerShell (no PIL here).
`scripts/wrapped-story-check.ts` drives the whole story: every slide visited
in order at 1150x700, 1900x1000 and 2560x1440 and under reduced motion, each
one captured, its console read, its ground sampled, the contrast of every text
line measured against the pixels actually behind it, and 20 Back/Next trips
compared for leaked GL objects and heap. Run it from the harness:
`npx electron out/shoot/index.js --story --live --csv <backup.csv> --out <dir>
[--size WxH] [--trips 20] [--reduced-motion]`.

**One tooltip for every chart: a quiet caption and a loud number.** *"just
make whatever the text is like gray and then make the font size smaller. The
actual statistic should be white and it should pop out and it should be in a
bigger font size."* Recharts' default draws `Hours : 10.51 h` - one line, one
size, the label and the figure given equal weight and joined by a colon. The
figure is the only part anyone hovers for, so it is 17px and white and the
words around it are 10.5px and dim; the colon went with the single line,
because a label above its value needs no punctuation to join them.

It is a `content` component (`ChartTip`), not the `contentStyle` /
`labelStyle` props, because those can only colour the default markup - they
cannot put the name and the value on separate lines at different sizes. It
names no font family: the app is on one face and chart text inherits it, so
naming it again would be a second place to change it.

**No hover highlight anywhere.** *"I hate this highlight effect. Get rid of
it."* `cursor={false}` on every chart. The grey band Recharts paints behind
the hovered band reads as a selection the user did not make, and on this tab
it also sat over the value labels that exist so the bars can be read without
hovering at all.

**The heatmaps now show the same box**, which took building them a hover
layer: they are hand-drawn svg, not Recharts, and their hover text was an svg
`<title>` that the OS draws - a different font, a different delay, a
different corner of the screen, and nothing about it stylable. Two tooltip
designs in one tab is the kind of difference the user notices before anyone
else does.

- **The box is a child of the panel**, positioned in the panel's
  coordinates. Not a `<foreignObject>`, which would inherit the svg's scale
  and grow with the grid; not a portal to `document.body`, which would escape
  the one rectangle it has to stay inside. It is clamped on both axes - at
  the right-hand edge of a 52-week grid it would otherwise be clipped by the
  panel's border radius.
- **The cell's position is read from the DOM, not from the viewBox.** The
  grid is scaled by `maxWidth`, so a cell's position in viewBox units is not
  its position on screen and the two disagree by the scale factor.
- **Every `<title>` is gone**, element and attribute both. Leaving one beside
  the styled box shows two tooltips, one of them late and in the OS's font.
  The empty-state track carried the *attribute* form, which a check counting
  only elements would have passed.
- **The hovered cell takes a thin stroke, not a rectangle behind it.** The
  objection to the chart cursor was a grey block appearing *behind* the thing
  hovered, which reads as a selection nobody made; a stroke on the square's
  own edge reads as the square lighting up.
- **The cells are deliberately not focusable.** Making 1,300 calendar squares
  tab stops would be a worse keyboard experience than none, and it is not a
  regression: a native `<title>` was never reachable by keyboard either. The
  svg keeps its `role="img"` and `aria-label`. If this is ever wanted, the
  answer is roving tabindex on one cell with arrow-key movement, not a stop
  per square.

`scripts/tooltip-check.ts` hovers a bar on all four bar charts and a cell on
both heatmaps through CDP
and reads the **computed** size and colour of the value against the words
around it, rather than trusting that a class was applied - and asserts that
no `.recharts-tooltip-cursor` exists while a tooltip is open, which is the
only way to tell `cursor={false}` from a cursor that is merely transparent.

Two things that check got wrong about itself first, both now recorded in it:
it computed a bar's position, waited 420ms and then hovered the coordinates,
which went stale the moment a layout change moved the panel - so it reported
"no tooltip" for a tooltip that was fine. And it hovered the middle cell of
each grid, which on this history is an empty day, so it proved the box opens
without ever proving it can show a figure; it now hovers candidates until one
answers with a digit.

**Sections and panels are dragged with pointer events, and the rest of the
page moves out of the way as you go.** *"when I'm modifying the layout of the
analytics tab, I should be able to move the headers around. And also, I want
you to add like a live preview of how my dragging is affecting the other
panels."*

**Why not HTML5 drag-and-drop**, which is what this used and is less code:
during a native drag the browser owns the gesture, the drag image is a
snapshot taken at `dragstart` and cannot be styled, and the only position
information arriving is a `dragover` per sibling rather than a continuous
track - so the siblings can be re-ordered but not animated. Native drag also
interacts with `-webkit-app-region`, which this project has lost three builds
to. Pointer events give a continuous position and leave the DOM ours to
animate; the cost is that capture and cancellation are ours to get right,
which is most of `renderer/src/lib/arrange.ts`.

- **Slot positions are captured once, at drag start**, and the target is
  "which captured slot centre is the pointer nearest". They are a property of
  the layout, not of what currently sits in them. Re-measuring each frame
  reads positions that are mid-animation and feeds them back into the hit
  test, which oscillates.
- **Nothing moves in the DOM until the drop.** The dragged element is
  translated under the hand, every other member is translated to the slot it
  would occupy, and an outlined placeholder marks where it will land. On
  release the order is committed once and every transform is dropped in the
  same render, so nothing visibly moves - the elements are already there.
- **The preview lives in the hook, not in the layout.** `onCommit` fires only
  on a successful drop, which is what makes Escape and a release outside into
  cancels without either being handled at the call site.
- **`prefers-reduced-motion` is honoured in the hook**, not only in CSS: a
  `transition: none` rule would stop the tween but the element would still be
  given a transform and then have it cleared, which is a flash rather than an
  instant move.
- **The grip is the handle, not the whole panel.** A drag that could start
  anywhere would swallow every click inside a panel, including the range
  dropdowns, which stay usable while arranging.
- **The hit test measures the dragged card, against slot rectangles.** Both
  halves were wrong once and each broke it differently. Measuring from the
  *pointer* puts the grip some 500px from a wide slot's centre for the whole
  gesture, and that constant dwarfs the vertical movement it is compared
  against: a card dragged a full slot down went from 502px away to 502.3px
  away. Measuring to slot *centres* has a blind spot wherever the widths
  differ - a half-width card dragged straight down never approaches the
  centre of the full-width slot beneath it, which is why the one section
  holding three panels was the one place reordering did not work.
- **Hysteresis, 28px.** A bare nearest-slot test has no stable answer on a
  boundary: pointer noise, or a slot edge under a resting hand, flips it
  every frame. That is half of what the user called spasming.
- **Auto-scroll, and document coordinates because of it.** Slots are captured
  as `rect.top + scrollTop`. Scrolling moves every element under a pointer
  that has not moved, so a hit test in viewport coordinates is wrong from the
  first scrolled pixel. When the page scrolls under a still hand the
  pointer's document position changes by exactly the scroll, and the target
  is re-picked from it.
- **Cross-section panel drops are still refused.** A section is a property of
  a panel (see `SECTIONS`); now that sections themselves move, the way to put
  Habits above Hours is to drag Habits.
- **"At a glance" is a section like the others.** It used to be rendered above
  the loop because its body is the figure row rather than a grid - which also
  made it the one header that could not be dragged. It goes through the same
  loop and the same drag group now; only its body differs.
- **`Layout.sections` is separate from `order`.** Panels move within a
  section and sections move as wholes; one flat list would make "which
  section is this panel in" a function of position. A stored layout with no
  `sections` key resolves to the declared order, so old layouts need no
  migration beyond that.

**The Modify panels bar is one row, at the right edge, with no instructions.**
*"I don't need the instructions when im modifying the layout of the data. All
it really should do is just the buttons should just move all the way to the
side. The done button should move all the way to the side."* The hint
sentence is gone - it was written when entering the mode was the only chance
to explain it, and the grips and hide buttons now appear on every panel the
instant the mode opens. Everything stays in the header row rather than
opening a second one, so nothing below the header moves when the mode is
entered, which matters because the next thing the user does is drag the
things underneath. **Done is last**, in the place Modify panels occupied, so
the button pressed to come in is the button pressed to leave.

**While arranging, a panel is a name on a card.** Every slot renders a
58px card with the panel's label and keeps its width, so a full-width panel
still reads as full-width. Three things follow, and the third is why it is
here rather than being a nicety:

- The arrangement goes from 3,002px to 888px at 1150px - from a third of it
  on screen at a time to all of it. *"I can't see where my panel goes"* was
  partly a bug and partly that moving the calendar to the top was a drag
  through three screenfuls.
- The preview geometry becomes exact. `targetSlots` falls back to an
  approximation only when slots differ in size.
- **A chart or a WebGL canvas that is not mounted cannot re-render,
  re-measure or stop painting mid-drag.** The one mount and unmount happens
  entering and leaving the mode, where there is no gesture to disturb.

`scripts/drag-check.ts` drives a real drag through CDP - 40 moves at 16ms,
the rate a hand produces - and samples every animation frame: the lifted
card's rectangle, the placeholder's, the frame deltas, and every node added
or removed under the grid. It covers reordering in both directions,
a two-panel swap, a wobble on a boundary, Escape, and auto-scroll, at 1150
and 1900. Two things it had to learn about itself: the card is measured
through `getBoundingClientRect`, so while auto-scroll runs a perfectly still
card appears to move by the whole scroll step - it reads as `viewport +
scrollTop` and allows the frame's own scroll, which is the difference
between "the page moved" and a 460px jump. And it asks whether the
constellation is painting by **photographing it**, not by reading the GL
buffer: `getContext` on a canvas that already has one returns the existing
context and ignores the attributes passed, so without `preserveDrawingBuffer`
a healthy canvas reads as 0 pixels lit - that probe reported a dead
constellation for a scene the screenshot showed in full.

`scripts/arrange-check.ts` drives a section drag the same way and asserts a
sibling has moved **while the pointer is still down** - a behaviour no amount
of reading the component can confirm. Pointer events are dispatched through
CDP rather than synthesised in the page: a synthetic `PointerEvent` does not
go through the capture machinery, so a handler bound with
`setPointerCapture` never sees the moves. It also captures mid-gesture, which
is the only way to screenshot something that is over before any other tool
could look.

**The reflow is not FLIP any more, and this is why.** FLIP animates by
measuring an element, comparing it with its previous measurement, setting
the inverse transform and transitioning it to zero. It is sound only if the
measurements are taken when nothing is moving. Here a render arrives on
every pointer move - every 8 to 16ms - while the transitions last 170ms, so
every measurement was taken mid-animation and fed back in as the next
"First" position. The error compounds. Recorded by `scripts/drag-check.ts`
driving a real 40-step drag:

```
lifted card jumped 97 times, worst 19,524,847px
```

Nineteen million pixels: every panel thrown out of the viewport, the tab
rendering as an empty dark rectangle - the user's *"everything else actually
goes black"* - and the card under the pointer somewhere off the end of the
world. `arrange-check.ts` passed 6/6 against it, because four coarse steps
with a 220ms settle between them let every transition finish before the next
measurement and the feedback loop never closed. **A check that waits cannot
see this class of bug.**

Reordering the DOM mid-drag was also what made it expensive: moving a panel
moves its subtree, so `ResponsiveContainer` sees a resize and a lazily
loaded WebGL canvas is re-parented and stops painting. None of that can
happen to a subtree nobody touched.

**The earlier fix - animating only while a drag is in progress.** The FLIP pass runs
on every render, which is right for *measuring* - positions have to be
current when a drag starts, and what moved them is not expressible as a
dependency - and was wrong for *animating*: any render that changed a height
got the full treatment, so changing one panel's range threw the whole page to
its previous layout and eased it back. That is the user's *"the panels want
to move up or something like that and then they quickly go back down... just
there for a split second"*.

It is invisible to a layout assertion, which is why the first version of the
check passed while the bug was live. `offsetTop` never moves - a transform
does not change where an element is laid out. Measured frame by frame on a
range change:

```
offsetTop  147 147 147 147 ... 147   (never moves)
rect.top   -353 147 -853 -839 -779 -682 -608 -482 -391 -367 -358 -353
```

A transform thrown 1,000px and eased back over fifteen frames, for a layout
change nobody dragged. `scripts/reflow-check.ts` samples every section and
slot on every animation frame for 500ms after a range change and asserts
that none is ever **transformed** - read from `getComputedStyle`, not
inferred from a position, because neither `offsetTop` (transform-blind) nor
`getBoundingClientRect` (scroll-sensitive, and section-relative for a slot)
can tell a transform from a layout change on its own.

**A drop must not commit from inside a state updater.** `finish` used to call
`onCommit` inside its `setDrag` updater, which reads as a tidy way to have
the drag state and the decision in one place and is a side effect in a
function React may call during the render phase - and does.

What that broke is not in the drag engine at all. `useLayout`'s `update` took
the new layout out of its own `setLayout` updater into a local variable and
sent *that* to the main process. React evaluates an updater eagerly only when
the component has no pending work: true of a click on a range dropdown, which
is why every other control persisted correctly, and false of a drop. So a
dragged order reached the database as the order it started with, while the
screen showed the new one - one write, 2ms after the release, with the
preview visibly correct and the engine passing the right array. `update` now
resolves against a ref that is written with every layout change, and `finish`
reads `drag` and `preview` from the render it belongs to.

**A range change re-renders only its own panel.** Each panel body is a
memoized `PanelContent` taking its range and custom text as props rather
than the whole layout, and the two handlers are `useCallback`s, so changing
one panel's range does not redraw the others - measured with a
MutationObserver over every panel, which went from four other panels
redrawing to none. Declared as a function and memoized separately rather
than `memo(function ...)` in one expression: `react/prop-types` cannot
resolve a component through the `memo` call and reports every prop as
undeclared.

Measured on the real history at both widths: `analytics()` 37-47ms (median of
7), payload 1,011 KB, no per-frame work in a panel that is not animating.

**Every dropdown offers the same presets, and one of them is Custom.**
*"every timescale dropdown should have the same presets... and then a custom
field where i can insert anything"*. Panels used to narrow the list for
defensible local reasons - the calendar dropped the shortest windows, the
comparison box offered five of eight, the baseline tile four - and together
those meant no two dropdowns looked alike. The list now lives once in
`shared/windows.ts` and every picker renders all of it.

**The single exception is the insights card, which has no dropdown at all**,
at the user's request: *"only that panel should NOT have a timescale
button"*. Each insight picks its own window and names it in its detail line
(see "The fun fact became insights"). It is not a panel with a shorter list;
it is the one panel with no list.

- **The order is the user's and is deliberately not monotonic.** 60 days sits
  before 8 weeks although 56 is shorter, and 30 days after 4 weeks although
  30 is longer. Those pairs mean different things to the person choosing - a
  month versus four weeks of work - and sorting by length would scatter them.
- **A month is a twelfth of a 365-day year**: 6 months is 183 days, 12 months
  365, 24 months 730. That keeps `1y` at the 365 it has always been, so the
  baseline figures and every stored id are unchanged. `1m` is **not** a month
  window - it is the 30-day one, which is why "past 4 weeks" (28) and "past
  30 days" (30) can both be in the list. `shared/span.ts` separately treats a
  *typed* month as 30 days, because someone who types "10 months" expects 300.
- **An option that cannot apply is disabled with its reason, never removed.**
  A list that changes length as you use it is a list you cannot learn. Two
  cases exist: All time on the baseline tile (it contains the first year), and
  a grain longer than the comparison box's period.
- **Custom stores the text, not the parsed days**, so "3 weeks" reads back as
  "3 weeks". It is parsed on every read; a span that stops parsing degrades to
  all time with the reason shown, rather than to a number nobody can account
  for. A half-typed span resolving to all time is the safe direction - it
  shows more than was asked for rather than a week nobody chose.
- **An unreadable span says so in the panel, in red, beside the field.** No
  dialog: see "The app speaks for itself". An empty field is not an error -
  it is a box nobody has finished typing in.

**Every point carries its number, which is what decides the grain.** *"numbers
still don't display on this chart"* - at past 8 weeks the hours chart drew 56
daily points and labelled exactly one, the peak, because 56 labels would have
collided. The user had already said a chart whose data points they cannot read
tells them nothing, so the answer is not to thin labels harder: it is to draw
fewer, bigger buckets.

**It is an area again, with every point labelled** (11/11/2026: *"this chart
should be an area chart, not a bar chart. i want the numbers to remained
labeled"*). It was bars for a while, on the argument that an area has points,
not slots, so a label has nowhere to sit that is unambiguously one day's. That
turned out to be answerable: what made a bar's label unambiguous was a visible
object under it belonging to one bucket, and **a dot is that object**.
`grainFor` / `MAX_BARS` were not changed and still guarantee there are never
more dots than can be told apart.

- **The dot needs a ring in the panel colour** to be visible at all - an
  accent dot on a 2px accent line is the line, which the screenshot showed and
  an element count did not. It is styled in `CHART_CSS`, not through the dot
  props, because an SVG presentation attribute does not reliably resolve
  `var()`.
- **`monotone`, not a plain cubic**: shape-preserving, so it never overshoots a
  dip into a curve implying hours nobody worked.
- **A flat fill**, no vertical fade - the "subtle gradient" the user had
  already had removed, and a second encoding of a value the height and label
  give.
- **An area's end points sit on the plot edges**, where a bar's sat half a
  band inside, so an end label would hang over the y axis or off the svg.
  `margin.left` cannot fix that (it is outside the axis). The x axis is padded
  by half the widest of the value labels and date ticks, measured at the live
  text scale, which moves the points inward instead. Measured at 1150 and
  1900: a dot for every label at every range, `0` still labelled, tightest
  gap 18.5px against the 4px floor, both end labels inside the svg.

`grainFor` walks day → week → month → quarter and takes the first whose bucket
count fits `MAX_BARS` (32, which is 34px a bar at 1,150px against a label of
12-31px). Choosing by count rather than by day thresholds means a custom span
of any length lands somewhere sensible without a rule being written for it,
and the condition tests the thing being guaranteed.

The threshold was found by measuring. Fixed day thresholds put all time on 45
monthly bars with **0.8px** between the closest pair of labels - which passes
an overlap test and still reads as one number. `axis-clip-check.ts` now
requires a 4px *gap* between value labels rather than merely the absence of
overlap, and sweeps 336 states. With the count rule, all time is 15 quarterly
bars and the tightest gap anywhere is 18.1px, at 30 days.

The grain is named in the title ("Hours per week", "Hours per quarter")
because a bar's value means a different thing at each one. A zero bar is
labelled `0` rather than left blank: an unlabelled bar among labelled ones is
exactly the ambiguity the panel exists to remove.

**The calendar's colour is a fixed target, not relative to the user's
history.** *"I shouldn't be grading myself based off the maximum... if you do
three or four hours of work every single day, that's great... what we want to
reward is consistency."* `shared/dayShade.ts`: 0-4 h ramps from just above an
empty day to the full accent, and 4 h and past it stay full. There is no
lighter shade for long days - an 8 h+ tier was dropped because the superstar
ring already says it: *"if 6 plus hours is a superstar day, then we don't need
a separate color for 8 plus."* It replaced four levels off the 90th percentile, under which a run of long
days pushed an ordinary three-hour day to a middling shade. Absolute also
means a day never changes colour when a record day is added.

**Superstar days get a ring: any day over 6 hours.** A fixed line the user
chose, not a statistic. It was two standard deviations above the average
worked day (7.5 h) for an hour; the user replaced it: *"just make it six
hours... if it's a seven hour day I'm doing a competition or PER"* - long club
and competition days are tracked like desk work, so a cutoff derived from the
history mostly picked those out. A white ring and an accent glow, static - a
pulse would keep the page repainting. The hover box says so; the key has a
swatch. `SUPERSTAR_HOURS` in `shared/dayShade.ts`.

**The calendar grid's zoom is bounded, and a day is always the same size.**
The grid is an svg with a viewBox and `width: 100%`, which is what makes it
the first thing you see at 12 months - and, unbounded, what made a 30-day
range draw 225px squares in a panel 2,304px tall. The user: *"the zoom of the
heatmap is NOT proportional to the timescale. look what happens - it zooms in
hella and then i can't see anything."* Measured at 1,900px before the fix:

| range | viewBox | scale | day square | panel |
| --- | --- | --- | --- | --- |
| 30 days | 96 | 18.7x | 224.9px | 2,304px |
| 8 weeks | 156 | 11.5x | 138.4px | 1,453px |
| 12 months | 816 | 2.2x | 26.5px | 353px |
| all time | 831 | 2.2x | 26.0px | 348px |

`MAX_CELL_PX` is 26 because that is what the two long ranges already drew -
the state nobody complained about - so the cap leaves them untouched and
every short range now matches them. **A week is a smaller picture than a year
because it contains less, not because its squares are smaller.** It is
expressed as a `maxWidth` on the svg rather than a transform, so `height:
auto` keeps the squares square and the panel short without a second rule to
keep in step.

`scripts/heatmap-size-check.ts` sweeps every range at two widths and two text
sizes. Its invariant took a failing run to state: "the same size at every
range" is true at 1,900px and **false at 1,150px**, where a 52-column year
needs ~1,800px and has 1,090, so it shrinks to 15.2px - which is correct, and
the assertion was wrong, not the code. What it checks now is that a square is
either at the cap or smaller *only because the grid ran out of room*. Two
things that bit while writing it: a bounding rect on the parent includes its
padding, so a grid filling every pixel measured 38px short; and a backtick in
a comment inside a template literal ends the literal.

**Axis sizes are measured, never typed.** Every `YAxis width` and chart
`margin` was a number chosen while looking at one chart with one set of data,
and both of those change underneath it: a range control can swap a two-digit
axis for a three-digit one, and the Modify panels A+ button scales every tick
to 1.6x while the typed width stays put. `scripts/axis-clip-check.ts` sweeps
every panel against every timescale at two window widths and two text sizes
and compares each label's box against the chart's svg: 216 states, 42 clipped
labels in four places. `renderer/src/lib/measure.ts` sizes them from the
widest label the chart is about to draw, at the size it is about to draw it,
using the browser's own text measurement rather than characters times a
constant - this is a proportional face, and `11/05` and `Nov '26` are not the
same width for the same character count. Same sweep after: zero.

Three things that are easy to get wrong here:

- **A y axis sized for its labels still needs a right margin**, because the
  last x tick is centred on the final point and half of it hangs past the
  plot. That is `Thu 5` and `Nov '26` being cut.
- **The top tick is centred on the top gridline**, so half its line box is
  above the plot too - `margin.top` is not only for value labels.
- **The tick size is read from the live `--an-fs`**, not passed down from the
  layout. The scale is a custom property on an ancestor, so a prop would be a
  second copy of it; `Frame` reads its own computed value and hands it to the
  chart body through a **render prop**, not a context - the chart body is
  written inside the same component that renders the frame, so it would sit
  outside any provider that component set up and read the default forever.

**Focus rings: check this before adding any control or overlay.** The user
has hit a stray focus ring at least four times - the amber box on a chart,
the accent box on a tab after Alt+Tab, the select's ring, and on 12/03/2026
a blue line across Wrapped whenever the arrow keys were pressed (*"this
isn't the 1st time ive encountered this issue... guard against [it] whenever
adding new features"*). Each one looked like a new bug and was the same one.
Before shipping a control, overlay or full-window view, ask:

1. **What is focused while it is on screen?** A full-window view or popup
   moves focus into itself on open and hands it back to the opener on close
   (Wrapped's `stage` ref). Focus left on something behind it lights that
   thing's ring the moment a key is pressed.
2. **Does a large clickable surface take focus?** A button covering a
   slide, a chart's `svg` with `tabindex`, a whole card: its ring is a box
   round the window. Give it `outline: none` with the keyboard path covered
   elsewhere (arrow keys, a real visible button).
3. **Is it a `select` or input?** Those match `:focus-visible` on a mouse
   click, so the global suppressor misses them.
4. **Verify by pressing keys, not clicking.** Clicking leaves
   `:focus-visible` false and hides the bug; an arrow key or Tab after the
   click is what shows it. Drive real key events through CDP and list every
   element with a computed outline, as the 12/03 probe did.

**A `<select>` needs its own focus rule** - the suppressor above does not
reach it, and that is only visible by measuring. Clicked with a real mouse, a
button and an svg report `:focus-visible` **false** while a select reports
**true**, because a select takes keyboard input once focused and the spec says
such a control always matches. So `:focus:not(:focus-visible)` is exactly the
wrong key for it, and the range dropdowns kept the amber ring after the chart
fix was signed off. `.dashboard select:focus` drops the outline and tints the
border instead.

**Panels sit in named sections: At a glance, Hours and consistency, Habits,
Projects and output, Explore.** A section is a property of a panel, like its width, not
a second arrangement the user maintains — otherwise a heading describes
whatever happens to be under it and stops being worth reading. So a drag
across a section boundary is refused rather than silently reordering the flat
list. A section with everything in it hidden renders nothing, not an empty
heading.

**Constellation: every session as one star in a 3D cloud.** *"I want like a
point cloud ... like one of those LiDAR things ... those obsidian mind maps
... every single point is like a session, but the three axes are like some
sort of characteristic."* It is the last panel, alone in an **Explore**
section, full width. The geometry is `shared/constellation.ts` (pure, tested
by `scripts/constellation-check.ts`); `components/Constellation.tsx` only
draws it with three.js (pinned `three@0.187.0`, bundled, no CDN).

**It is mostly about looks, and that is the brief.** The user, on seeing the
design: *"this is low-key more about looks than anything... it's good that you
found a way to connect the functionality to the looks, but this is just so it
looks sick."* So the data mapping holds, and where looks and mapping pull
apart, looks win - the spiral twist, the travelling swell and the dust are
there for that and carry no data.

**Two looks, switched in the panel head: Galaxy and LiDAR.** Galaxy is the
default. *"I want two distinct modes that I can change... Have a LiDAR point
mode where the individual points aren't actually super blurry, they're
actually solid. And then have a constellation mode, or a galaxy mode, let's
call it that, where it looks like a star."*

- **Galaxy is the glow described above, unchanged**: `GLOW_INTENSITY` 0.66,
  screen blending, the halo, swell, twinkle, core light and dust. There was a
  moment where it was nearly put back to the brighter first look - the user
  had been comparing the wrong build - and they settled it: *"The brightness
  right now is actually fine. The brightness before was actually not good."*
  Measured at the same camera against the build that shipped it, the light
  Galaxy adds is identical (15.7 against 15.7 mean luminance above the stage).
  Do not brighten it again.
- **LiDAR is a scan that gives off a little light.** The user's reference was
  a forest scan and a self-driving car's view: *"make the lidar points emit
  like a little bit of light, but not too much... the dots should look kinda
  sorta like this."* So each session is a small, solid, sharp-edged dot
  (the inner third of its sprite), a faintly hotter centre so it reads as a
  source of light rather than paint, and a tight falloff of its own colour -
  far narrower and weaker than a galaxy star's halo. Colours are pushed 40%
  more saturated than the shared palette, because without a halo the hue has
  only a few pixels to say which arm a point is on. Smaller and nearly
  uniform (output sizes a point 1x to 1.6x, against Galaxy's 2.5x); depth by
  size and fog. Screen blending, so a dense patch builds light the way a
  dense scan does, without passing white. No core light, no dust, no
  twinkle; the swell is a slight colour lift while the cloud turns.
- **The sitting lines are the same in both** - *"the lines right now are
  okay."*
- **Switching rebuilds nothing.** Both materials share one uniform object and
  draw the same buffers; the switch sets `points.material` and toggles the
  core light and dust. Both programs are compiled when the cloud is built, so
  even the first switch is not a compile. Measured: 9 live geometries before,
  after and back again, 6 programs before the first switch.
- **Remembered per viewer in localStorage**, beside the shape, for the same
  reason: a way of looking, not a setting the app acts on. The caption says
  "star" in Galaxy and "point" in LiDAR.

**And it must cost nothing the timer would notice.** *"This thing needs to run
like buttery smooth... it should not take so much bandwidth that I can't run
the timer normally."* The budgets and what was measured are below; any change
to this panel re-runs `--live` probes and keeps them.

- **Distance from the centre is time**: the first session at the core, the
  end of the range at the rim. It is counted in hours of work rather than in
  days (each session sits at the hours worked before it), which makes the
  rings honest: a ring is drawn where
  each year (quarter, month, week or day, whichever gives three or more) began,
  so the band between two rings is as wide as that period was productive, the
  way a tree records a good year. On a date radius every year would be the same
  width and the rings would say nothing.
- **Angle is the project**: a wedge per project as wide as its share of the
  hours in range, largest first, with a gentle spiral (`TWIST`) applied to
  every arm equally. No arm is narrower than a fortieth of the circle.
- **The user chooses which projects are shown.** *"there should be a way for
  me to hide something like College Apps or Sprocket or Scioly or JPL or SAT,
  because those aren't things I'm doing anymore now that I'm in college.
  Instead, let's put something like PER on there."* A **Projects** list in the
  panel head (in-app, never a Windows dialog) lists every project with sessions
  in range, most hours first, with a search box and All / None / Automatic.
  Stored as `Layout.constellationHidden`, the names hidden, in the same
  `app_settings` row as the rest of the layout:
  - **Absent** - every layout written before this - is the automatic view:
    the largest projects as arms (at most nine, each over 2.5% of the hours)
    and the tail pooled into **Other**. Unlabelled goes to Other.
  - **A list** means the user has chosen. Every project not in it is its own
    arm and there is **no Other**, so nothing they ticked - PER at 18 hours -
    can be swallowed by it. Hidden projects are removed, not dimmed, and the
    wedges re-divide among what is left.
  - **Hidden, not shown**, so a project created next month appears by itself.
  - **The first change does not jump** (`withProjectShown`): leaving the
    automatic view hides everything that was not already an arm, so unticking
    one project does not turn the thirty pooled ones into thirty new arms.
  - The panel is memoised on scalars, so it is handed the list as JSON text.
    The layout is re-parsed on every write, and a new array each time would
    rebuild the cloud on any unrelated layout change.
- **The coordinate system is one swappable function, `place()`.** Everything
  above produces three normalised numbers - out from the core, angle, length -
  and only `place` turns them into x, y, z. `cylinder` (the default, shown as
  **Disc**): height is session length on a log scale, 2 minutes to 8 hours.
  `sphere`: the project is longitude and length is latitude, short in the
  south, long in the north. The user asked whether spherical would be better
  and decided *"we can change the coordinate system if it doesn't look cool"*,
  so both exist behind a Disc / Sphere switch in the panel head, remembered per
  viewer in localStorage (a way of looking, not a setting the app acts on). The
  height ruler stands outside the rim on the right of the view and follows the
  camera; the sphere has none, because latitude is not a straight scale.
- **Size is output as a percentile within its own unit** (`unitKey` collapses
  plural and case), ranked over the whole history so a star does not grow when
  the range cuts its neighbours away. Units are never compared numerically.
  **Brightness is recency** within the range.
- **Colour belongs to the project, not the range.** Ranked within the range,
  College Apps was pink at all time and green at 90 days. Colours step round
  the hue circle by the golden angle from the accent's hue in order of
  *all-time* hours (`colourRanks`). Thirty-seven projects on a golden angle
  must collide somewhere, and with the user's own choice two did - PER and
  Entrepreneurship in one green. So when the arms on screen are closer than
  28 degrees, they are spread evenly round the wheel in the order their
  natural hues had, turned by the angle that moves them least: every colour
  stays near its usual neighbourhood and no two arms are unreadable. The
  Projects list uses the arm's own colour, so list and legend agree.
- **Lines join one sitting.** App rows: consecutive by clock, same date, under
  30 minutes from the end of the sitting so far (a nested timer does not pull
  it back), across projects. Rows without trustworthy clock times - imported
  and manual - join only consecutive rows of the same date *and* project,
  because without a clock there is no gap to measure and a cross-project join
  would be a guess. The caption states both rules.
- **The look, all in the shader.** In Galaxy each star is a pinpoint, a
  coloured body and a wide faint halo; overlapping halos add up under screen
  blending, which is the bloom - no full-screen post pass. A slow swell of light
  travels outward through time while the cloud turns, a soft accent light
  marks the core, and 900 points of fixed dust on a far shell slide behind the
  cloud as it turns, which is what makes it read as standing in space.
- **The turn starts after three seconds of idle.** It was five - *"enable
  the slow rotation after like a 5 second idle timer"* - until the user
  asked on 11/11/2026 to *"increase the idle rotation speed, and decrease the
  activation period for the idle mode from 5 to 3 seconds"*. Any pointer,
  wheel or keyboard input on the panel (drag, zoom, hover, the legend, the
  Projects list, the range dropdown) stops it and restarts the clock;
  `IDLE_RESUME_MS` (3,000) of nothing starts it again from rest, easing to
  full speed over `SPIN_UP_MS` (1 s, smoothstep). The clock starts only once
  the panel has first been on screen. Measured: in view to turning 3,015 ms;
  one pointer move stops it at once and it restarts 3,014 ms later.
- **The turn is `TURN_SPEED` 0.56**, one revolution in about 107 seconds. It
  was 0.32, a little over three minutes; 1.75x reads as turning at a glance
  and is still slow enough to follow one arm round.
- **The glow breathes, in both looks.** *"add a slow 'pulse' to the
  constellation in both lidar and galaxy mode for the glow"*. A sine on the
  wall clock, `PULSE_PERIOD_MS` 6,000 - slow enough to read as calm rather
  than as a signal, and not a multiple of the swell's 11 seconds, so the two
  never lock into one beat. It runs whether or not the cloud is turning, so
  it does not jump when the turn starts or stops.
  - **It swings around the settled brightness, never above it on average**
    - the user had settled Galaxy's level (*"The brightness right now is
    actually fine"*) and a breath that brightened it would undo that. A sine
    has a mean of zero, and it is measured rather than assumed:
    `constellationLight` renders 24 phases of one breath and reads the whole
    canvas, with the stars hidden for a baseline so the figure is the stars'
    own light. Galaxy: +27% at the peak, -28% at the trough, mean over the
    breath -0.33% against rest (screen blending flattens the brightest
    pixels a touch). LiDAR: +8% / -8%, mean -0.05%.
  - **Galaxy swings its whole glow (`PULSE_GALAXY` 0.3); LiDAR only the
    emission round each dot (`PULSE_LIDAR` 0.6 of the glow term)**, never the
    dot itself, so the scan stays a scan.
  - **The first depths were 0.14 and 0.35 and could not be seen**: peak and
    trough screenshots were indistinguishable, and the whole-canvas reading
    was ±0.7%, because lines, rings and dust are most of the canvas's light.
    Measuring the stars alone is what showed the swing was real but small.
  - `prefers-reduced-motion` turns it off, and with it every frame it would
    cost.
- **Interaction**: drag to orbit, hover for a `ChartTip`
  (date and project small, duration big, output below) plus a ring on the star
  and its whole sitting drawn bright, click a legend row to isolate an arm,
  double-click to reset, fullscreen for filming. `prefers-reduced-motion`
  turns off the turn, the swell, the twinkle, damping and the isolation fade.
- **The wheel scrolls the page until the cloud has been clicked.** A canvas
  that took the wheel on sight would stop the tab scrolling whenever the
  pointer crossed it. After a click or drag the wheel zooms until the pointer
  leaves; in fullscreen it always zooms; a wheel on the idle cloud shows a
  one-line hint saying so.
- **In Modify panels the stage takes no pointer events**, so a drag that starts
  on it does nothing rather than orbiting; the grip is the handle, as for every
  panel.

How it stays cheap:

- **A lazy chunk.** `Dashboard.tsx` imports the panel with `lazy()`, so
  three.js and this code are their own file (`Constellation-*.js`, 1.18 MB
  unminified like the rest of the bundle). Verified through DevTools network
  events (Resource Timing records nothing for file:// pages): the timer
  window requests only `index-*.js`; the dashboard on Settings, Data and
  Import requests only `index-*.js`; opening Analytics adds the chunk.
- **Drawn on demand.** A frame is drawn when something asks (`invalidate`):
  the controls moving, a hover, isolation, a resize, the range. The loop runs
  at the display's rate only while there is motion - the idle turn, damping
  settling, isolation easing. **A still cloud draws at `PULSE_FPS` (15)**,
  because the breath is motion: a six-second sine shows nothing at 120 frames
  a second that it does not at 15, and the frames are timed with a
  `setTimeout` but still drawn through `requestAnimationFrame` and
  `invalidate`, so every rule below still refuses them. Anything else that
  asks for a frame cancels the wait and is drawn at once. With
  `prefers-reduced-motion` there is no breath, and a still cloud draws
  nothing at all, as it did before. Off screen
  (IntersectionObserver), with the window hidden or minimised
  (`document.hidden`) or with another tab open (the panel is unmounted) it
  draws nothing either. A request made *during* a frame is absorbed by that
  frame (`frame = -1` while drawing): the controls fire `change` from inside
  `update()`, and before that guard every frame scheduled two - 37,866 frames
  in five seconds, measured, before it was found.
- **One draw call for the stars and one for the lines**: a single `Points`
  and a single `LineSegments` over typed buffers, glow in the fragment
  shader. Nine draw calls a frame in Galaxy, counting dust, the core light,
  rings and ruler; seven in LiDAR, which has neither. `devicePixelRatio` is capped at 1.5 and MSAA is off - soft
  sprites and faint lines show no stair-steps, and MSAA was the larger half of
  the frame cost. Shaders are compiled when the cloud is built, usually
  while the panel is still below the fold.
- **Hover is screen-space nearest-point**, at most once per frame on
  pointermove: 2,478 projections, no raycaster.
- **Range changes swap buffers in the same WebGL context**; the context is
  released with `forceContextLoss()` on unmount, because Chromium keeps at
  most sixteen and drops the oldest.
- **The payload adds numbers, not rows.** The panel reads `sessionRows`, which
  the insights card already gets, plus `sessionClock`: id, start and end in
  epoch seconds (app rows only), flat, from the same query, with `unixepoch`
  in SQL rather than `Date.parse` per row in the main process. A first version
  sent a second array of session objects: +428 KB and +5 ms on the process
  that keeps the timer's time.
- **The cloud is memoised on the payload arrays and the range's dates**, not
  on a filtered array. `within()` makes a new array every render, and handed
  one the panel re-uploaded every buffer whenever anything on the tab changed.

Measured on the real-size copy (2,478 sessions, 1,169 sitting lines), 11/06/2026,
and re-measured 11/11/2026 with the breath (device pixel ratio 1.5 on this
machine that day, against 1.25 before - the absolute figures moved with the
machine, so the comparison that matters was run back to back: the followups
build without the breath measured 0.4 / 1.0 ms and 0.8 / 2.1 ms per turning
frame on two runs, the breath build 0.4 / 0.9 and 0.8 / 2.0):

| | |
| --- | --- |
| `analytics()` | 41 ms median against 39 before (80 runs each), +26 KB |
| turning, all time, 1900px (`--live`), Galaxy | 120 fps (frames 8.3 ms apart, p95 8.5); CPU per frame 0.4-0.8 ms median, 0.9-2.0 ms p95, the same as without the breath |
| the same, LiDAR | 120 fps (8.3 / 8.6); CPU 0.7-1.1 ms median, 1.6-2.4 ms p95 on 11/11 |
| GPU-synced frame, 2248x775 device px | Galaxy 1.7-2.1 ms, LiDAR 1.4-1.9 ms across runs (5 ms with MSAA on) |
| still, 3 s | 40-41 frames (the breath at 15 fps), 0.4-0.8 ms each: under 1% of one core |
| still, 3 s, prefers-reduced-motion (`--reduced-motion`) | 0 frames, and no turn |
| scrolled off screen, turning, 3 s | 0 frames |
| 20 trips Data <-> Analytics | JS heap 20.7 MB -> 20.7 MB after GC, 9 live geometries -> 9, 1 canvas; 22.0 -> 22.0 MB on 11/11 |
| click Analytics -> panel built | ~500 ms (the whole tab's payload and the chunk) |
| panel scrolled into view -> first frame | ~110-150 ms |

`npx electron out/shoot/index.js --live --db <copy> --only
probe-cst-perf,probe-cst-memory,probe-cst-timer-scripts,probe-cst-settings-scripts,probe-cst-dashboard-scripts`
reproduces every row but the first; add `--reduced-motion` for the
reduced-motion row, and run `probe-cst-pulse` (without `--live`) for the
light over a breath. `--live` shows the harness window off
screen with occlusion tracking off; the normal hidden window draws about one
frame a second, which is fine for a picture and useless for smoothness.

**Nothing caps the width of text, and Settings is one section per row.**
Panels were once capped at 900px, then paragraphs at `78ch`, on the usual
argument that very long lines are hard to follow. The user rejected both:
*"any text, for example in the backup section, all the text just doesn't flow
across the page. I need the text to resize so that whenever the window
resizes, the text will follow it. It should not just be fixed to like a
maximum length. also this is because the opening the file folder stretches
across the entire window so naturally the text should as well."* The last
clause is the reason, not a preference: the folder path beside the prose
already spans the window, so a paragraph stopping short reads as text that
failed to fill its box. If line length is ever the complaint, narrow the
section, never the paragraph inside it.

Settings is **one full-width section per section, stacked, scrolled through**:
*"I don't want three sections across the page. I want one section per
section... I just have to scroll down in order to access all the settings."*
This replaced a responsive three-column grid. Inside a section, controls
still lay out sensibly - shortcut bindings at the right edge, accent swatches
in a row.

**The yellow box on clicking a chart was Chromium's, not the app's.** *"why
does a yellow box appear when i click on something?? remove this"*. Nothing in
`main.css` painted it. Measured in a real window with a real mouse click
through CDP — a scripted `el.click()` does not move focus, and `el.focus()` in
an unfocused window does not match `:focus`, so two earlier probes reported no
ring at all and nearly closed it as unreproducible:

| | |
| --- | --- |
| focused element | `svg.recharts-surface`, `tabindex="0"`, `role="application"` |
| computed outline | `auto 4.8px rgb(229, 151, 0)` |
| pseudo-classes | `:focus` true, `:focus-visible` **false** |
| author rules matching | none |

The amber is `-webkit-focus-ring-color`, which on Windows is the **system**
accent — so it is not the app's accent, it does not move when the accent is
changed, and it is a different colour on another machine. Looking for the rule
in this stylesheet was never going to find it. Recharts 3 makes the chart
surface keyboard-focusable, so every chart is a focusable element the size of
its panel.

`.dashboard :focus:not(:focus-visible) { outline: none }` is the fix: gone for
a pointer, kept for Tab. Verify the suppressor **matches** rather than assuming
it — the ring painted while `:focus-visible` reported false, and a rule keyed
on a pseudo-class the engine disagrees with would have done nothing. After the
fix the same click computes `none`.

### Automatic backups

`main/backup.ts` writes the whole history to a CSV twice a week. Settings shows
the folder, the schedule and what is currently kept.

- **Twice a week is an interval, not two named days.** A "Monday and Thursday"
  schedule needs the app running on Monday and Thursday. Every 3.5 days only
  needs it running at some point in between, which is how the app is used. It
  is checked ten seconds after launch and every six hours after that, so a
  backup that came due while the app was closed happens at the next launch
  rather than being skipped.
- **The schedule is derived from the files, not from remembered state.** "Is
  the newest backup older than 3.5 days?" cannot drift out of step with what is
  on disk, and needs nothing persisted — which matters, because app settings
  are currently in memory only and do not survive a restart.
- **They live in `Documents/Deep Work Tracker/Backups`, not in userData.**
  userData is where the database already is, so a copy beside it survives
  neither an uninstall nor a wiped profile — the two cases a backup exists for.
- **Documents means the local profile folder, not whatever OneDrive redirected
  it to.** `app.getPath('documents')` resolves the Documents known folder, and
  with OneDrive Folder Backup on that folder is inside the OneDrive tree — so
  the obvious call quietly puts the whole history into cloud sync. When the
  redirect is in force, `%USERPROFILE%\Documents` is used instead. The folder
  can also be overridden, stored in `app_settings` so the choice survives a
  restart; most app settings are still in-memory only, which is tolerable for a
  toggle the user can see but not for something the app acts on unattended.
- **One file restores everything.** Projects and tags are written as names
  rather than ids, because ids mean nothing without the tables that define
  them, and pauses are packed into one column as `paused|resumed` pairs
  separated by semicolons. A backup needing three files is a backup with three
  ways to go missing.
- **After the sessions, a `#projects` and a `#settings` section** (since
  11/16/2026). A session row starts with its numeric id, so a line starting
  with `#` can only be a marker, and `countRows` stops at the first one so the
  size guard counts sessions only. `#projects` carries every project with its
  exact name, hidden flag and colour - including projects with no sessions,
  which a name on a session row cannot. `#settings` carries `app_settings`
  (layout, the constellation's projects, saved timers) **except the backup
  folder**, which names a place on one machine and is kept as it is.
- **A backup is written whole, then named.** It goes to a `.partial` file
  nothing lists and is linked to its real name in one step (`linkSync`, which
  fails rather than replaces), so a crash mid-write cannot leave a truncated
  file under a real backup's name.
- **A backup and a restore are the identity.** Found 11/16/2026, after a
  preview round trip passed on analytics while six ways to alter data were
  still open: a restore renamed and merged projects (`Gen 2` -> `Gen`,
  `Tutor` -> `Job`), unhid hidden ones, dropped empty ones, trimmed spaces off
  free text, left Undo pointing at a database that was gone, and carried no
  settings. `scripts/backup-fidelity-check.ts` (16) asserts each one is
  closed. **Analytics cannot see any of these**; a round trip that compares
  only analytics proves very little.
- **Eight are kept, and the rest go to the Recycle Bin.** `shell.trashItem`,
  not `unlink` — deleting outright means a bug in the retention rule destroys
  data silently, while the bin holds them for 30 days. Only files matching
  `deep-work-backup-YYYY-MM-DD-HHMM[SS].csv` are ever listed or pruned, so
  anything else in that folder is left alone.
- **No backup ever overwrites another.** Names stopped at the minute until
  11/16/2026, so two backups in one minute shared a name and the second
  replaced the first - and a restore writes a safety backup of what it
  discards, which a "Back up now" in the same minute then wrote over. Found by
  a restore / back up / restore round trip in the preview. Names now carry
  seconds, the file is opened with `wx` (fail, never overwrite), and a taken
  name moves the stamp on a second. Old `HHMM` files still list and sort in
  order beside new ones.
- **An empty database is not backed up.** Eight slots at 3.5 days is a month of
  history; filling one with a snapshot of nothing pushes a real one out.

### Export to Excel: the sheet, not the backup

*"give me a option to back up my data to an Excel spreadsheet. And it should
be formatted in the same way that my Google Sheet is."* A button in Settings
> Backups writes `main/excel.ts`'s workbook wherever a save dialog is pointed
(a file picker is a picker, not the app failing to speak for itself; the
outcome and any failure are printed beside the button).

**It is not a backup and cannot be restored from.** The CSV above carries
ids, timestamps, pauses, stop reasons and pace targets, which is what
`restore.ts` needs; this carries the ten columns the user has been reading
for three and a half years. Two files with two jobs, and the Settings copy
says which is which.

**The countdown convention has to match the importer**, or a round trip
through the sheet would move every duration. `Start` is what the timer was
set to and `End` is what was left, so `Start - End` is the time worked.

- **A loop writes `planned x laps`.** `planned_duration_s` is deliberately
  one lap, so a two-lap 45-minute loop writes `1:30:00` and the subtraction
  still gives the real time.
- **Start is floored at the time worked.** A hand-entered row's planned and
  actual are independent - two hours recorded against a one-hour goal - and
  the subtraction would otherwise put a negative number in End. Taking
  `max(planned x laps, actual)` keeps the invariant and spends the goal
  rather than the fact. No timed row is ever in this case.
- **A run that went to term writes `0:00:00`, not a blank.** The sheet left
  those nineteen cells empty in 2023 and has written the zero ever since; the
  importer reads both the same way.

**Block is the project name with no ordinal.** The sheet says `HW 1`,
`College Apps 3`; the ordinal is recorded here as carrying no meaning, the
importer strips it and nothing stores it, so writing one back would mean
inventing a sequence. Unlabelled sessions leave Block empty.

**Cells are typed, so Excel can compute with them.** Dates are dates,
durations are a fraction of a day under `[h]:mm:ss` - elapsed time, because
plain `h:mm:ss` would show a loop past 24 hours as the remainder after
midnight - and hours are numbers under `0.00`. Work Done and Efficiency stay
text, because the sheet bakes the unit into both and splitting them would be
a different sheet from the one that was asked for.

**Two things the sheet does that are not obvious:**

- **It rounds a half up.** 0.215 displays as `0.22`, 0.0375 as `0.038`.
  `toFixed` rounds the binary double, and neither half is exactly
  representable, so it gives `0.21` and `0.037`. Measured against the real
  sheet that disagreed on 36 Total Time cells and 5 Efficiency cells.
  `roundHalfUp` is used by the exporter and by the check, so they cannot
  drift.
- **The unit's plural is not "add an s".** `normalizeUnit` stores
  `question`, `cad model`, `questions reviewed`. A unit that already contains
  a plural is left alone (`questions revieweds` otherwise), one ending in a
  past participle pluralises its first word (`applications submitted`), and
  anything else pluralises its last (`cad models`). Singular only at exactly
  1 - the sheet writes `0 questions` and `0.25 slides`.

**No row per calendar day.** The sheet has one for every day since March
2023 with `N/A` where the user rested; the app has no rest days, and those
marks existed only to satisfy conditional formatting. Writing them would mean
inventing a distinction the data does not carry, for every day before the
first session included. `test` rows are left out, as everywhere else.

`scripts/excel-check.ts` runs two ways. With no arguments it builds a
fixture - a run stopped early, one that went to term, a three-lap loop, an
unquantifiable session, an unlabelled one, a hand-entered row that overran
its goal, a fractional quantity, two multi-word units and a `test` row - and
reads the workbook back, checking each cell's *type* as well as its text.
With `--db <copy> --csv <the sheet's export>` it exports the real history and
matches every imported row against the line it came from: 2,474 of 2,474, with
Block, Tasks, End and Work Done exact. Two allowances are counted and printed
rather than skipped, both places where the sheet disagrees with itself - seven
Total Time cells written to three decimals on two days in August 2024, and
three Efficiency cells naming a shorter unit than their own Work Done
(`1 videos + 1 question` became `0.167 videos/minute`, the formula stopping at
the separator).

Two things that cost a run each: **ExcelJS reads any `h:mm:ss`-shaped cell
back as a `Date`**, near the 1900 epoch, so a duration written correctly as a
number reads as nonsense unless the guess is undone - the file is right and
the reader is guessing. And **a database copy taken weeks ago is behind on
migrations**; opened read-only it stays that way, and this one predated
`laps`, so the export's own query failed with `no such column`. The check now
copies it into the profile and lets the runner migrate it, which is what
happens to a real database anyway.

**`exceljs` 4.4.0 is the dependency this adds**, chosen because it both
writes and reads - the check needs to read the workbook back, and a
write-only library would have meant a second one for that. Its only advisory
is a transitive `uuid` bounds check on v3/v5/v6 with a caller-supplied
buffer, which nothing here reaches. `package.json`'s `allowScripts` is
unaffected: it is pure JavaScript with no install scripts.

### Confirming in place

Every rule the dialogs carried is kept, as steps of the strip rather than as
separate windows:

- **An imported row is still asked twice.** The first Delete on one opens the
  second step instead of deleting; its button says `Delete…` rather than
  `Delete`, so the two are told apart before either is pressed. App-recorded
  and manual rows keep the single step - a second question on every delete
  trains the reflex that makes both meaningless.
- **A first import is not confirmed**, a replace is. A replace deletes every
  imported row before writing, which is the largest destructive action in the
  app and the only one behind a button labelled as an import.
- **Restore states what comes in against what goes out**, and that a backup of
  what is being discarded is written first.

**The CSS had to move to the end of `main.css`.** The rules lost to `.action`
and to `.grid tbody tr:hover td`, both declared later and at least as
specific, so the strip computed as `rgba(255,255,255,0.03)` - the ordinary
hovered-row tint - and its action button as plain white. The hover rule is
the one that bites, because the pointer is always on the strip: it appears
under the button that was just clicked. The red is `--danger`, named once
from the `#e5484d` this file already wrote literally in `notice--bad`.

`scripts/confirm-check.ts` drives all four with real CDP clicks and reads the
result out of the database, because a confirmation has exactly two jobs and
neither is visible in the markup: **Cancel must leave the row alone** and
**Delete must remove the one it asked about**. A strip that renders
beautifully and deletes the wrong row looks identical in a screenshot. It
also counts `dialog.showMessageBox` calls - zero - which matters because
`showMessageBox` blocks the main process, so a surviving call would hang the
run rather than fail it, and a hang reads as a broken harness.

Two things that run needed. The computed background and button colour are
compared against a real row rather than against a colour written down in the
check, since what is being asserted is "this does not look like another row".
And the canned import preview missed `totalHours`, which the tab reads as
`preview.totalHours.toFixed(1)` - the renderer threw, unmounted the tree, and
from outside that looked like the Import tab failing to open rather than a
typo in the harness. It now prints the page's console errors.

`--db <copy> --shots <dir>` photographs all four against the real-size
history; the behavioural assertions stay on the fixture, where task names are
unique and a count means something.

### Committed is not the same as safe: checkpoint after writing

In WAL mode a committed row lives in `deepwork.db-wal` until a checkpoint
copies it into `deepwork.db`. Normally invisible — SQLite reads both as one and
checkpoints on the last clean close. But if the `-wal` is ever separated from
the `.db` while nothing is running, the database opens perfectly and is simply
missing everything since the last checkpoint. **No error, no corruption
warning, just rows that are gone.**

This is not hypothetical. On 2026-09-23 the database held 2,363 imported
sessions — proven by a backup taken while they existed — and afterwards the
main file reported `page_count 13` and `freelist_count 0`, meaning it had never
grown past an empty schema. The rows had only ever been in a `-wal` that was
later lost. **The cause was never established**, which is the point: the window
should not exist to be exploited by causes nobody has identified.

So **anything that writes rows worth keeping checkpoints**. `TRUNCATE` rather
than `PASSIVE` because the aim is to leave nothing behind, and it is allowed to
fail quietly since a concurrent reader can refuse it and the next write will
try again.

For a long time that rule was stated here and honoured by two functions.
`recordSession` and `importRows` called `checkpoint()`; **nine other write
paths did not** — work quantity, stop reasons, manually entered sessions, every
edit and delete from the Data tab, the pauses restored by undo, and the backup
directory in `app_settings`. Audited and closed 2026-11-05.

That gap was worse than it sounds, because each of those writes *modifies a
session row that had already been checkpointed*. Losing the `-wal` would not
have lost the session; it would have reverted the row to the version without
its output, leaving a session that looks complete and quietly has no
`work_quantity`. Nothing on screen would say so. Work quantity is on 97% of the
history and is a first-class feature, a manually entered session cannot be
reconstructed from a timer at all, and the backup directory is acted on
unattended — which is the case `app_settings` exists for.

Two mechanisms, because the writes have two shapes:

- **`checkpoint()`** for a finished run and a completed import: one-shot,
  decisive, worth an exclusive lock immediately.
- **`checkpointSoon()`** for everything else, which arrives in bursts. Work
  quantity is written as the user types it and an edit is a field at a time, so
  a `TRUNCATE` per keystroke would thrash the lock to no purpose. It coalesces
  onto a 1.5-second trailing timer, unref'd so it never holds the process open,
  and `closeDatabase()` flushes a pending one.

The residual window is that 1.5 seconds. That is not nothing, but the window it
replaced was unbounded. `scripts/checkpoint-check.ts` proves both halves by
copying the `.db` **without** its `-wal` — which is exactly what the 2026-09-23
loss looked like — and reading it: before the checkpoint the quantity is not
there, after it is.

### Two builds, one database — and why they are now separated

There are two copies of this app and they are the same source, never different
programs. They are only ever **different versions**:

| | `npm run dev` | installed |
| --- | --- | --- |
| runs from | `out/` in the project | `app.asar` under `AppData\Local\Programs` |
| updates when | you rebuild | you run the installer |

That skew is why a change can appear to do nothing — the desktop icon is a
snapshot taken at `npm run dist`, with no link to the source. Hence the
practice of reinstalling as part of the change.

**The real hazard was that both resolved `userData` to the same folder**, so
the two shared one SQLite file. `requestSingleInstanceLock` cannot help: it
only stops two copies of the *same* executable, and these are different
binaries that will happily run together. Two connections competing for one
file is what produced `database is locked`, and every test run wrote rows into
the real history — three such rows were found in it.

**Backups had to be split the same way.** `defaultBackupDirectory()` is based
on Documents rather than userData, so splitting the database alone left a worse
hole than before: a dev run writes a snapshot of its throwaway rows into the
real backup folder, and with eight retention slots enough of them push the real
history out. One such file — a single test session beside a 2,363-row backup —
was created before this was noticed. When `app.isPackaged` is false, backups go
to `userData/Backups` instead. **Anything that picks a location outside
userData needs this check**; the database split does not cover it.

So **the dev build now keeps its own profile**, `deep-work-tracker-dev`, set
before `whenReady` because `userData` is fixed the first time any path is
resolved. The installed app stays the daily driver with its own data; dev can
be run, tested against and killed without touching it. Verified: a dev run
created `deep-work-tracker-dev\deepwork.db` and left the real file at the same
row count and `quick_check: ok`.

### The preview is read-only

`npm run preview` is a third profile, `deep-work-tracker-preview`: the current
source running against a fresh copy of the real history, for trying a change
on real data before it is installed. **Nothing in it reaches the real
history.** Anything recorded is `test` (the TEST badge), and when the preview
closes its copy is deleted - and with it everything recorded there. The banner
says all of that and points real work at the installed app.

**This was decided after the opposite was tried.** On 11/06/2026 the user
logged real sessions in a preview and nearly lost them, and for one day the
preview copied its changes back into the real history on close (a three-way
merge against a baseline, with backups and refusal thresholds). The user
rejected it: *"isn't using the real production data like really bad
practice?"* It is - a snapshot of production for testing is normal; an
unreleased build writing to it is not, and no amount of safeguarding makes
the untested build trustworthy. The write-back code was deleted, not kept
behind a flag.

- **The copy is of the real file.** From inside the Claude sandbox the script
  detects the redirect (a probe file written to `%APPDATA%` turns up under a
  package's LocalCache) and takes the snapshot by starting a copy of itself
  through WMI, outside the sandbox, in `--snapshot-helper` mode, handing it
  every path and reading the result back through Temp, which is not
  redirected. Outside the sandbox it reads directly.
- **`VACUUM INTO`, read-only, counted and `quick_check`ed on both sides**,
  retried on a transient failure. The source is never opened for writing.
- **Discard first, discard last.** A copy left by a preview that was killed
  rather than closed is deleted before the next snapshot, so its rows cannot
  outlive it; a closed preview deletes its own.
- **It refuses to start while a preview is open** (Chromium holds `lockfile`
  in the profile; opening it fails with `EBUSY`), since replacing the copy
  under a running app would corrupt it.
- `--no-launch` takes the snapshot only; `--remote-debugging-port=N` is passed
  through to Electron so a check can drive the preview. Verified 11/06: a
  session created in the preview read back as `test` with the TEST badge,
  closing deleted the copy, and the real history - read from outside the
  sandbox - still had 2,478 sessions and no test rows.

### Claude's sandbox redirects AppData: the profile was split for seven weeks

**Read this before touching the real profile from a terminal.** The Claude
desktop app is MSIX-packaged, and every process started from its shell - Bash,
PowerShell, node scripts, `npx electron`, even the *installed*
`deep-work-tracker.exe` - has its writes to `%APPDATA%\Roaming` silently
redirected to `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\`,
and its reads of that folder see the redirected copy first.
`%LOCALAPPDATA%\Programs` (where the installer writes) and `Documents` are not
redirected, which is why installs and backups always landed for real.

From 9/19 to 11/06/2026 this split the app's data in two. Every instance
started from the shell after an install used the hidden copy, which received
the import and every session since - 2,478 sessions. A launch from the desktop
icon, when no shell-started instance was running, opened the real
`deepwork.db`: a 15-page file from 9/23, later corrupt. A second launch while
a shell-started instance ran just handed off to it (single-instance lock), so
the user mostly saw their data and occasionally saw none. That is the 11/06
"NO data", the "database disk image is malformed" on every launch, and very
likely the 9/23 "rows only ever in a -wal" loss. Every check run from the
shell read the healthy hidden copy and reported all was well.

Fixed 11/06/2026: a verified `VACUUM INTO` copy of the hidden database was put
in the real folder, the 9/23 file moved to
`Documents/Deep Work Tracker/Recovery/move-to-real-2026-11-06-1414/`, and the
app relaunched via Explorer; the real `errors.log` showed a clean start and a
copy taken from outside the sandbox read 2,478 sessions.

**Rules that follow:**

- **Never launch the installed app from the shell.** Use
  `Start-Process explorer.exe -ArgumentList '"<exe>"'` (Explorer starts it
  outside the package) or let the user use the icon.
- **Read or write the real profile only from outside the package**:
  `Invoke-CimMethod -ClassName Win32_Process -MethodName Create` runs a
  command through WMI, outside the sandbox. Copy files out to `Documents`, then
  inspect the copy. A read of `$APPDATA` from the shell proves nothing about
  what the user's app sees.
- **Prove where a launch went**: the real `logs/errors.log` gets an
  `INFO Started` line and the redirected one does not.
- **`npm run preview` handles this itself**: it detects the sandbox and takes
  its snapshot from outside it. See "The preview is read-only".

### One process, and a busy timeout

Two copies of the app meant two SQLite connections competing for one file, and
the connection carried **no `busy_timeout`** - the default is zero, so a write
while any other connection holds the lock fails instantly with `database is
locked` rather than waiting. The throw landed in the `completed` event handler,
where an exception is uncaught in main: Electron turned it into a crash dialog
and the stop never finished, so the clock kept running while the user was told
about SQLite. Adding `checkpoint()` to every session write made this far more
likely by taking an exclusive lock on each one.

Two fixes, both needed:

- **`PRAGMA busy_timeout = 5000`.** Verified across two real processes: without
  it the second writer threw immediately, with it the write waited 1,087 ms for
  the lock and succeeded. `node:sqlite` is synchronous, so this only helps
  across processes - within one process a blocked write cannot yield.
- **`requestSingleInstanceLock`.** A second launch opens another timer window
  in the running app instead of starting a rival process. Multiple timers were
  always meant to be multiple windows - each already carries its own
  `TimerEngine` - so nothing is lost by refusing to run twice, and the
  contention disappears at the source.

**Never force-kill the app to install over it.** `Stop-Process -Force` while
it holds the database open leaves `-wal` and `-shm` behind - a clean close
deletes both - and on 2026-10-02 the next launch reported
`database disk image is malformed` from whichever query touched the file
first. Ask the window to close (`CloseMainWindow`), wait, and force only as a
last resort. The checkpoint on every write makes a kill more dangerous than it
used to be, because truncating the WAL is exactly the moment to be interrupted
during.

**Errors go to a log file: `userData/logs/errors.log`.** On 11/06/2026 a
launch of the installed app failed partway through startup: no timer window,
the Data tab on "Loading..." forever, the user's 2,478 sessions intact on disk,
and the cause unrecoverable because the packaged app has no console. So:

- `main/errorLog.ts` starts right after `userData` is chosen (each profile has
  its own log) and mirrors every `console.error` / `console.warn` to the file,
  so the existing reporting needed no changes. It also catches uncaught
  exceptions, unhandled rejections, dead renderer or helper processes, and
  errors a page logs or throws (via `console-message`). Synchronous appends,
  1 MB then rotate to `errors.1.log`, and a failed write is swallowed - a
  logger that throws turns a report into a crash. One `INFO Started` line per
  launch separates runs.
- **Startup is a list of independent steps** (`step()` in `whenReady`): one
  failing is logged with its stack, the rest still run, and a dialog names the
  failure and the log's path. The app either works or says it does not.
- **Nothing in the UI may wait forever on a rejected call.** The Data tab and
  Backups had no `catch`; a failure now shows as a failure, with Try again and
  Open the error log. A stuck "Loading..." reads as "you have no data", which
  is the worst thing this app can say.
- **The tray must not depend on the database.** Its Saved timers submenu read
  `app_settings`, so an unreadable file took the tray icon with it; the read
  now falls back to an empty list.
- Settings shows the log's path with Open folder.

Verified by running the real build on the dev profile with its database
swapped for a file that is not one: the timer still opened, the tray still
appeared, both tabs said what failed, and every failure was in the log with
its stack.

**A read the app can live without must not be able to break it.** The two
project lookups run on every timer window's first paint. When they threw, the
invoke rejected, the renderer never caught it, and one bad read filled the
console while leaving the field empty with no explanation. They now go through
`safely()`, which returns a fallback and logs each distinct failure once -
repeating the same stack on every paint makes the log useless. A suggestion
list is a convenience; losing it must not take the timer with it.

**`healthCheck()` runs `quick_check` once at startup** and shows a dialog
naming the problem and pointing at Restore. A damaged file otherwise announces
itself as whichever query happened to touch the bad page, which reads like a
bug in that query rather than a damaged file.

**Recording a session must never throw into an event handler.** A failure is
logged and sent to the window as `timer:recordFailed`; the timer still stops
cleanly. Losing one row is bad, but a crash dialog over a clock that will not
stop is worse, and it hides which of the two actually went wrong.

### Restoring from a backup

`main/restore.ts` rebuilds the database from a backup CSV, which is what makes
the loss above survivable rather than merely detectable.

- **It replaces, never merges.** A backup is a whole-history snapshot; half of
  one grafted onto a different half is worse than either.
- **It takes a backup of what it is about to discard, first.** Restoring the
  wrong file is then an inconvenience rather than a second loss. **That
  backup is forced**, and if it cannot be written nothing is restored. Until
  11/16/2026 it went through the ordinary guard, which refuses a snapshot
  smaller than the largest backup kept - so after deleting a few sessions a
  restore discarded the current data with no copy, and the preview round
  trip showed `safetyBackup: null`. The guard is not needed here: pruning
  never evicts the largest backup. The one exception is an empty database,
  which has nothing to lose and must stay restorable.
- **It keeps the original ids**, so a restored database is the same database
  rather than a renumbered copy.
- **It validates the header before touching anything** and names the missing
  columns, so pointing it at the *source spreadsheet* by mistake is refused
  rather than half-applied.
- **Projects and tags are rebuilt from their names**, which is why the backup
  writes names rather than ids. A backup with a `#projects` section is
  restored with names exactly as written. One without - anything older than
  11/16/2026 - is still run through the import's clean-up (ordinal stripped,
  spreadsheet aliases merged), which is right for a backup that predates the
  9/23 consolidation and the reason that clean-up was there at all.
- **Free text comes back exactly**: task, notes, unit, project, tag and the
  stop-reason note are not trimmed. Blank still reads as null.
- **Undo and Redo are cleared** after a restore and after an import, and open
  windows are told the project list changed. The steps describe rows in a
  database that has just been replaced.

### Where labels are asked for, and why there

Split by what can be known when: **project before starting, output at stop.**
You know what you are about to work on; you cannot know how many questions you
got through until you are done.

- **Neither blocks.** A timer that will not start until a form is filled is
  worse than Hourglass, and losing to Hourglass sinks the project. Enforcement
  is by making gaps visible, not by refusing to run: the Data tab's project
  filter carries an **Unlabelled** option, so a week of missed labels is one
  filter and a few edits rather than archaeology.
- **The project field never compares raw strings.** An exact, case-sensitive
  lookup is what let `hw` become a second project beside `HW` and turned
  fifteen real categories into sixty-six; reinstating it in the timer would
  rebuild the mess by hand. `shared/projects.ts` ranks what is typed against
  what exists, the field offers the best matches as a list, and only a
  genuinely new name creates a row. `findOrCreateProject` resolves through the
  same function, so even text that never passed through the UI lands correctly.
- **Matching is lexical, not semantic.** It collapses case, spacing,
  punctuation and the trailing ordinal, then scores exact, squashed, prefix,
  word-prefix, initials, substring, edit distance and subsequence in that
  order. It will not know `essay` belongs with `Writing` - that needs the LLM
  work this project defers, and calling edit distance semantic would be a lie.
- **Suggesting and snapping are deliberately different thresholds.**
  `rankProjects` is generous, because a suggestion you ignore costs nothing.
  `canonicalProjectName` only accepts a match differing by case, spacing,
  punctuation or an ordinal, because silently filing a session under the wrong
  project is what makes the data untrustworthy. The tests that matter are the
  negative ones: `Job` must not become `JPL`, `SAT` must not become `Startup`,
  `Scioly` must not become `Scholarships`, and `HW reading` must stay itself
  rather than collapsing into `HW`.
- **The list is a floating menu, not a `datalist`.** A datalist only does
  literal prefixes, cannot be ranked, and cannot show which entry Enter will
  take. The menu floats over the dial rather than pushing it, because at 136px
  there is nowhere to grow, and it shows at most four.
- **Typing a new name is still how projects come into existence**, because a
  step between deciding to work and starting is a reason not to label. There
  is now a **Projects section in Settings** to tidy the list afterwards (see
  below) - creating stays free, and that is the other half of the bargain.
  Nothing about the timer changed.
- **A new window defaults to the last session's project.** Work comes in
  runs - several HW sessions, then several on the essay - so the previous
  answer is nearly always this one. Kept deliberately when finishing began
  clearing the fields: asked whether a new window should open empty too, the
  user said keep the defaults (11/07/2026).
- **Finishing a session clears the task, duration and project.** The user's
  rule, 11/07/2026: *"when i finish a session you should clear whatever i put
  in the 'what are you working on', time, and project name fields"*, refined
  11/11/2026 to *"when I click one of the 3 buttons ... not the moment I hit
  'stop'"*. A stop from the window's own button sets `awaitingReason`, and
  the fields (main's copy too, since main records the next stop) clear when
  a reason is stored. Every other finish - expiry without loop, auto-end, the
  global stop shortcut - has no strip to answer, so it clears on `completed`
  as before; a lap of a loop does not. The empty clock shows a dim `0:00`
  placeholder rather than a blank dial. **Undo puts them back** from the
  snapshot main kept. **A run that could not be written keeps them**:
  `recordFailed` arrives first, and the fields are then the only record of
  what the session was. `scripts/clear-fields-check.ts` (29) drives all of
  it, plus the Tab loop, with a real engine and real key events.
- **It lives under the clock, inside the dial, where the status word was.**
  `ready` / `running` restated what the digits already showed; what belongs
  there - and on camera - is what the session is for. It borrows the clock's
  treatment rather than the caption's: inherited family, light weight, tight
  tracking, no uppercasing, sized between the two so it reads as a subtitle and
  not a second headline, and **white like the clock** - it is the answer to
  what this session is for, which is the one thing besides the time worth
  reading at a glance. Only the placeholder stays dim, because an empty field
  is a prompt rather than a value. It must not go in the head: six icons and the task
  field already fill 250px, and a fourth control there pushed the window
  buttons off the edge.
- **Nothing else ever appears there.** The slot previously showed the status,
  then the echo of how a typed duration had been read. Both are gone at the
  user's request. The echo was redundant rather than load-bearing: the clock
  rewrites itself into canonical form on Enter and on leaving the field, so
  `30 min` visibly becomes `30:00` in the field itself, and a grey second copy
  underneath sat where the useful answer belongs.
- **Tab runs task to duration to project to start, and Shift+Tab runs it
  back.** Tab out of the clock focuses the project rather than the window
  buttons, because labelling a session and setting its length is one
  sequence and that is the order it happens in. The loop closes on itself:
  Tab off start returns to the task and Shift+Tab off the task goes to start.
  It has to be wired by hand at both ends, because the dial is declared
  before the header for drag-region reasons, so the browser's reverse order
  from the clock wrapped round to the window icons - *"shift+tab doesn't
  bring me in the reverse order. it cycles through all the icons"*
  (11/11/2026). In the project field Tab takes the highlighted suggestion only
  if something was typed, then moves on; Shift+Tab never picks.
- **The name, not the id, rides on the snapshot**, resolved to a row only when
  the session is written. That keeps the engine ignorant of the database and
  survives a project being created after the timer started.
- **A project set but never recorded is never created.** `findOrCreateProject`
  runs at write time, so abandoning a run leaves no empty category behind.
- **`projectId: -1` is the Unlabelled sentinel** in `querySessions`. A real id
  cannot be negative, and it keeps the filter one control - unlabelled is a
  choice of project, not a separate axis.

### Curating the project list

*"i should be able to manually adjust what projects the app recognizes"*
(11/09/2026). A **Projects** section in Settings lists every project the app
knows about, most-used first, with its session count, hours and last use, and
a search box. `main/db/projectAdmin.ts` holds the four operations; the timer
is untouched.

What prompted it was a project called `Entre` with no sessions sitting in the
timer's suggestions, left by the bug fixed in de53a3e where picking a
suggestion kept the typed text. A row could be created by a typo and there
was nowhere to remove it.

Why these four and not a general editor - each is one of the ways the drift
this app exists to prevent gets repaired:

- **Rename fixes history**, because sessions point at the row rather than
  carrying the string. **Renaming onto a name that already exists is not an
  error, it is a merge to offer**: that *is* the drift being repaired, and
  failing on `UNIQUE` would leave the user to work out what happened. The
  clash is found case-insensitively although `UNIQUE` is not, because `hw`
  beside `HW` is exactly the mess being undone - SQLite would accept the pair
  and the user would have made the drift by hand. Changing only the
  capitalisation of a project's own name is a rename, not a conflict with
  itself.
- **Merge moves every session and tag to the target and deletes the source**,
  in one transaction - a half-merged project is a state nobody could describe.
  This is how `College Apps` / `College Applications` gets fixed by hand. A
  tag whose name is already on the target is dropped rather than moved, since
  `tags` is `UNIQUE (name, project_id)` and two tags of one name on one
  project would be the same tag.
- **Hiding keeps the sessions.** `archived` has been in the schema since
  migration 1 and unused until now. A finished project - Sprocket, after
  leaving high school - stops being suggested while every analytic still
  counts its history.
- **Delete is refused while anything points at it.** `sessions.project_id` is
  `ON DELETE SET NULL`, so deleting a project in use would not fail: it would
  quietly unlabel every session that belonged to it, which is the one outcome
  this screen must not make easy. The refusal names the counts and points at
  merge and hide, because "cannot delete" without them is a dead end.

**What a hidden project does to matching, which is two different answers.**
`allProjectNames` and the snapping list both skip hidden projects, so `Scio`
will not be pulled into a `Scioly` the suggestions deny exists. But
`findOrCreateProject` looks the exact name up across **all** rows including
hidden ones, and unarchives what it finds. Inserting instead would throw on
`UNIQUE`, and a second row with the same name is precisely the drift the
function exists to prevent. So **typing a hidden project's name exactly
brings it back** - the user is working on it again, which is the only thing
hiding was ever about.

**Confirmations happen in the row**, not in a Windows dialog - see "The app
speaks for itself". A merge and a delete each open a strip under the project
they are about to change, stating what moves or goes with its counts. That
also keeps the thing being confirmed on screen while the question is asked,
which a modal cannot.

**Every write checkpoints.** A merge takes `checkpoint()` - one decisive write
rewriting hundreds of session rows, which is the shape the immediate form
exists for; rename, hide and delete take `checkpointSoon()`.

**Open timer windows are told.** A timer reads its suggestions once when the
window opens, so a name renamed, merged away or hidden would go on being
offered by every timer already on screen until it was closed and reopened -
and making a name stop appearing is the whole point of the screen. Main sends
`projects:changed` after every successful write; the timer, the Data tab's
add/edit form and the Data table all re-read on it. The Data tab's project
filter still lists hidden projects, because their sessions are there to be
found.

`scripts/projects-check.ts` drives all four on a fixture shaped like the real
history - two spellings of one project, one with no sessions, one with tags
that collide on merge: 40 checks covering rename, the rename-onto-existing
conflict, what a merge moves and drops, hiding leaving the suggestions while
snapping forgets it, the exact name bringing it back, and delete refused
while sessions or tags point at it. With `--db <copy> --shot <path>` it
photographs the section against the real-size history instead, which is the
only way to see that a list that reads well at five projects still does at
thirty-six. Two things that run needed: `capturePage` fails with
`UnknownVizError` unless the occlusion switches are set, and Settings scrolls
inside `.dashboard__body`, so `scrollIntoView` on a heading moves nothing -
the pane's `scrollTop` is what to set.

### Labeling must be fast

The user labels every session and it costs roughly 30 seconds each — about
19 hours over the 2,336 historical sessions. Reducing that is a real feature,
not a nicety.

Sessions are labeled **before** starting, with a predicted default: the most
likely project and tag given time of day, weekday, and recent history. This is
a frequency lookup over the user's own data, **not a model**. Every field stays
editable, dropdowns are keyboard-navigable, and the previous session's labels
carry over. Prediction is cold at first, since imported rows have no clock times
to learn from.

Timestamps are ISO 8601 UTC strings. Durations are integer seconds. Imported
rows have real durations but **null `started_at`/`ended_at`**, since countdown
readings cannot become clock times. Every query must handle that.

### Rates are only comparable within a unit

Words per minute and questions per minute are different quantities. **Never
chart, average, or trend them together.** Any rate comparison is scoped to a
single `work_unit`, and the UI must say which unit it is showing.

## Commands

```
npm run dev        # dev with hot reload
npm run build      # typecheck + bundle all three processes
npm run typecheck  # typecheck only (node + web configs)
npm run dist       # package a Windows installer
npm run preview    # current source against a read-only copy of the real history; discarded on close
npm run lint
npm run format
```

No test runner yet — Vitest arrives in Phase 2, alongside the first real
logic worth testing. Do not reference `npm run test` until it exists.

The timer engine is exercised directly in the meantime — see
**Working practices**.

`npm run dist` produces an installer; it does not update the installed app.
See **Working practices**.

`package.json` carries an `allowScripts` field. npm 11 blocks install scripts
by default, and Electron's postinstall is what downloads the 246 MB binary —
without the approval a fresh `npm install` silently yields an app that cannot
start. If that happens, run `node node_modules/electron/install.js`.

## Conventions

- TypeScript strict mode. No `any` without a comment justifying it.
- Functional React components with hooks. No class components.
- Database migrations are numbered entries in `main/db/migrations.ts`, applied
  in order at startup and recorded in `schema_migrations`. Never edit a
  migration that has already run; add a new one. Before any pending migration
  runs on a database that has sessions, the runner writes a full copy to
  `userData/pre-migration/` with `VACUUM INTO`, and refuses to migrate if it
  cannot. A transaction undoes a migration that fails; only a copy undoes one
  that succeeds and is wrong, which migration 4's first draft did.
- Keep business logic (streaks, totals, trend math) in plain testable functions
  under `src/shared/`, not inside components.

## Working practices

Three things learned by getting them wrong here, not general advice:

**Work on a branch, never commit straight to `main`.** Eight commits went onto
`main` directly before this was noticed, which also cost the user the
added/removed line counter in the desktop app — it measures a branch against its
base, and on `main` there is no base to measure against. Branch before starting
a piece of work.

**A branch lives for one feature, and it goes to `main` when that feature is
stable.** The opposite failure happened next: `followups` ran from 11/05 to
12/04 carrying the constellation, insights, backups and Wrapped, and nothing
was merged, so GitHub's `main` sat a month stale and the contribution graph
missed 300 commits. The user, 12/04/2026: *"once the feature is stable, we
should just push it to main."* So:

- **Stable means**: typecheck, lint, build and the feature's check scripts
  pass, and the user has tested it (in the preview or the installed app) without
  reporting a problem. For multi-task plans, the final whole-branch review too.
- **Then ask, every time, before merging into `main`.** The user, same day:
  *"I want you to ask me every single time... maybe you think it's a stable
  feature, but in reality there are problems."* Only the user knows whether it
  works in daily use. Ask once the bar above is met - name the branch, what
  goes in, and anything known to be rough - and merge and push `main` only on
  their yes. Not asking is how `main` went stale; merging unasked is how a
  broken feature would reach it. Start the next feature on a fresh branch from
  `main` rather than stacking it on the old one.
- **Never let a branch outlive its feature.** If work on a branch has gone past
  a week with a stable piece in it, ask to merge that piece rather than waiting
  for everything on the branch to finish.

**`npm run dist` does not update the installed app.** The copy under
`AppData\Local\Programs\deep-work-tracker` is a snapshot taken at build time
with no link to the source. Changes reach it only by rebuilding *and* running
the installer again, which upgrades in place. The user tests from the desktop
icon, so **rebuild and reinstall as part of the change** rather than telling
them to — a day was lost to them looking at a stale build and reporting bugs
that were already fixed.

**Exercise the timer engine rather than assuming it.** Bundling it standalone
and driving it from Node has already caught two real defects that review did
not: completed runs recording the polling overshoot, and every spelled-out
duration silently failing to parse. Anything touching the engine gets a script:

```
npx esbuild src/main/timer.ts --bundle --platform=node --format=esm --outfile=<tmp>/t.mjs
node <tmp>/your-test.mjs
```

**Screenshot the UI rather than reasoning about the markup.** Reading JSX and
CSS predicted none of the three table faults above, and a night was lost
diagnosing a missing desktop icon from window handles when one screenshot
answered it immediately. The dashboard can be rendered headlessly against real
data: bundle an entry that registers only the handlers the tab calls
(`sessions:query`, `sessions:projects`, `history:state`), point `userData` at a
copy of the database, load `out/renderer/index.html` with hash `/dashboard`,
click through to the tab with `executeJavaScript`, and save
`webContents.capturePage()`. It takes a minute and it is the only way to see
what the user sees.

**The user does not run git commands.** Branch, commit, push and merge are all
done here, without being asked each time. Give them the result, not the
instructions.

**Editing gotchas that have each cost a wasted turn more than once:**

- **Large heredocs fail.** Writing a long file in one `cat <<'EOF'` block dies
  with `unexpected EOF while looking for matching quote` and writes nothing.
  Split it across two appends, or stage the content in a temp file and splice
  it in with Python. Check the file afterwards — a failed write leaves the
  original untouched, which is easy to mistake for success.
- **Prettier runs after every change, so exact-match patches go stale.** It
  collapses multi-line imports to one line, reflows ternaries, and rewraps JSX.
  A patch written against what was authored will not match what is on disk.
  Re-read the region before patching by exact string.
- **Backslash escapes collapse in transit.** `\b` in a regex has arrived in the
  file as a literal backspace character, which silently matches nothing and
  looks like a logic bug. Prefer patterns with no escape at all — `[^a-z]`
  rather than `\b` — and when one is unavoidable, read the line back and
  confirm what actually landed.

- **Python on Windows writes CRLF.** `open(p, 'w')` in text mode turns every
  line feed into carriage return plus line feed, so a scripted edit leaves the
  whole file with Windows line endings: 1,873 prettier warnings in one file on
  2026-11-05, and nothing wrong in git, which normalizes on commit. Open with
  `newline=''` for both read and write, or run prettier on the file afterwards.

**Sticky table headers need three things, not one.** `position: sticky` alone
looks like it should work and does not: table cells paint in document order, so
rows are drawn over the header without a `z-index`, and `border-collapse:
collapse` gives the border to the table rather than the cell so it scrolls away.
Sticky, a z-index, and `border-collapse: separate` together.

## Known gaps between this document and the code

Kept here deliberately: a spec that quietly disagrees with the build is worse
than no spec.

- **Tags are still unused.** `tags` exists for course codes such as
  `WRIT 0580`, and nothing writes to it. Projects are labelled; the second
  dimension is not.
- **The backup folder can be changed but not from the UI.**
  `setBackupDirectory` and its `app_settings` key work; no picker calls them.
  The automatic default is what matters and it is correct, so this is a
  convenience, not a hole.
- **Two night slides ground at (1,1,1), not (11,12,16).** `week` and `timer`,
  at every window size; `output` now grounds elsewhere (reported as art to
  the edges) and the other night slides are correct.
  (1,1,1) is night's own *linear* value, so something in those two scenes
  reaches the screen having been sRGB-converted twice. `SLIDE_LOOK` gives all
  nine the same `ground: 'night'`, so it is scene-local, and removing
  `output.ts`'s `scene.background = new Color(...)` does **not** fix it -
  ruled out by capture. Both shades read as black, so nothing on screen shows
  it; it is recorded because it is the same colour-management class as the
  clear that turned every night slide flat grey, and that one was visible.
  `wrapped-story-check` reports it as GROUND on every run, so it cannot be
  forgotten - and that is the only thing standing between the story check and
  a clean pass.
- **`wrapped-story-check` reports LEAK on every run, and no GL object leaks.**
  Over 20 Back/Next trips the JS heap rises about 1.5-2 MB while buffers,
  textures and programs are identical before and after: 18.0 -> 19.5 MB on the
  run that first landed the check, 18.2 -> 20.0 MB after the 12/04 fixes, with
  8 buffers, 11 textures and 3 programs both times. Every reading is taken
  settled and after two forced collections, so it is not a reading of a
  different moment. The budget it breaks is `within()`'s 5%, which on an 18 MB
  baseline is 0.9 MB - tight for a heap that grows as 14 lazily loaded chunks
  warm up their inline caches. It is recorded rather than chased because the
  thing a leak would show first, GL objects, is flat; if it is ever chased, the
  question is whether 90 KB a trip is retention or V8 settling, and the answer
  needs a heap snapshot diff, not a bigger budget.
- **Fullscreen is still unexercised.** `wrapped-story-check` runs 1150x700,
  1900x1000 and 2560x1440; true OS fullscreen would seize the screen for
  minutes, so the largest viewport stands in for it and is reported as that.
- **`presets` is still an unused table.** Named in the schema for the settings
  toggle that would bring preset durations back. Nothing writes it.

## Working with the user

The user is new to agentic programming but technically capable (Arduino, KiCad,
LabVIEW, a CS course). So:

- Explain _why_ a choice is made, not just what changed. Skip basic programming
  explanations; do explain Electron/React-specific reasoning.
- Prefer small, runnable increments. Each phase should end with something the
  user can actually launch and click, not scaffolding that only works later.
- Flag when a decision is hard to reverse later (schema shape, IPC surface)
  versus trivially changeable (styling, layout).

## Deferred

LLM-powered insights ("your mornings are twice as focused as your evenings")
are explicitly **out of scope for now**, but the schema above is designed to
support them: rich per-session rows with tags, ratings, and completion state are
exactly what a model would need. Do not add AI code until asked.
