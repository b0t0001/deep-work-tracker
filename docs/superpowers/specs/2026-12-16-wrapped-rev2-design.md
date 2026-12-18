# Wrapped revision 2: nine fixes (transition, timing, motion)

The user's list of 12/16/2026, items 1-8 and 10. Items 9 (cherry blossoms
replace the course slide) and 11 (neon sign on the ridge) are a matter of
taste and get still mockups first; they are not in this doc.

## Approaches
- **Parallel builders, one per slide or shared file, in their own worktrees
  (chosen).** The items touch different scene files; only the transition and
  the steel-wool timing share a seam, so they go to one builder. Each is
  capped; the branches are merged into `wrapped-rev2` and tested in one
  preview.
- One builder doing all nine in sequence: no merge work, but nine times the
  context and wall clock. Rejected.

## The items
1. **Transition (`transitions/match.ts`).** Rewritten to the user's shape:
   find a patch in the outgoing frame and a patch in the incoming frame whose
   colours match *each other* (Oklab distance between tiles of the two
   frames, not to the next slide's accent; on black grounds that is black,
   which is fine - "you can honestly just zoom into that"); prefer the
   interesting areas when the match is close (detail/contrast around the tile
   breaks ties). Zoom deep into the outgoing patch over **500 ms**, switch
   while both patches fill the screen, then zoom out of the matched patch in
   the incoming frame over **500 ms**. Total 1000 ms. No flat-colour layer.
   The switch may be a very short blend at full magnification, where both
   images are near-flat and similar, so it is invisible. Magnification deep
   enough to read as a physical zoom (the patch fills the frame). Still a pure
   function of progress; magnification never below 1. Update CLAUDE.md's
   transition notes and `first`'s CLIMB if it depends on 1500 ms.
2. **Slide 1 count-up** (hours headline): ~2 s instead of 0.85 s, slide 1 only.
3. **Racing surges +30%** (amplitude of the bursts in `race.ts`); keep the
   no-overtake and settle rules, re-run the race check.
4. **Lanterns (`newprojects`)** appear one by one in order of hours, each
   lit and rising before the next.
5. **Fractal (`years`)**: colour varies as a smooth continuous gradient; no
   abrupt steps.
6. **Waveforms (`week`)**: remove the dark mask under the text; instead the
   waveforms' own opacity drops under each measured text line (contrast
   4.5:1 still holds). Visible horizontal motion like real audio scrolling;
   the envelope height at each instant is the hours worked that day; the gold
   hero week moves most, the others visibly less.
7. **Steel wool (`streak`)**: its start must be visible - its clock is held
   until the new transition has finished zooming out.
8. **Output slide unit**: the unit with the largest count (words), not the
   most hours. Update the comment, CLAUDE.md line and wrapped-check.
10. **Hourglass (`timer`)**: the pour begins during the flip, from the moment
   the full bulb rises above the neck; the stream falls straight down in the
   world while the glass is still turning. No pause before flowing.

## Constraints (CLAUDE.md, Wrapped)
Contrast 4.5:1 on every text line, animated and reduced motion; nothing
darkens text; abstract, never photoreal; one WebGL context; introMs <= ~3 s;
reduced motion stays a still. Each builder runs typecheck, lint, its checks,
and the story check at 1150x700 + reduced motion; no new failures.
