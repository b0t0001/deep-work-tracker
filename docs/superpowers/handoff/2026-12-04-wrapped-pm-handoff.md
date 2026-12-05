# Handoff: managing the Wrapped rebuild (12/04/2026)

The project-manager session that ran the Wrapped rebuild from 12/03 is being
retired because its history grew too long. This file is what the next manager
needs. Read `CLAUDE.md` first: the stable rules now live there, under "The 3D
stage and palette C" in the Analytics tab section. This file holds what is
in flight and how the work was being run.

## Where things stand

- **Branch:** `followups`, pushed. The user never runs git; you branch,
  commit, merge and push. Never commit to `main`.
- **Done and merged** (plan `docs/superpowers/plans/2026-12-03-wrapped-restart-build.md`):
  - Task 1: palette C.
  - Tasks 2-7: six scenes ported from the approved prototypes (hours, bigday,
    streak, output, timer, equivalent).
  - Tasks 8-15: eight scenes built to frames (first, projects, newprojects,
    month, week, peak, course, closing).
  - Task 16: cleanup.
  - Fixes after the user saw the preview on 12/04:
    - the grey ground on every dark slide (756a884);
    - the focus ring on Back (cc567ee);
    - lint ignoring `notes/**` (1f3a389);
    - closing's skipped intro easing in (009f7d8).
- **The ledger** (per-task rulings, parked items, every fix round):
  `.superpowers/sdd/2026-12-03-wrapped-restart-build/progress.md`. That folder
  is git-ignored scratch. It also holds every task's brief, report and review,
  and `builder-common.md` / `frame-builder.md`, which are the instructions
  every scene builder was given. Reuse them for any new scene work.

## Since that session (12/04, later)

Everything above under "In flight" and "What is left" is done except the final
review and the merge to `main`:

- **The lantern slide's (1,1,1) sky** was the stage's blank path clearing the
  screen directly instead of going through the target and the finish pass. Fixed.
  Three night slides (`week`, `output`, `timer`) still ground at (1,1,1) for a
  scene-local reason; that is now a recorded known gap in CLAUDE.md and the one
  thing `wrapped-story-check` still reports.
- **Task 17 landed.** `scripts/wrapped-story-check.ts` and `--story` in
  `scripts/shoot.ts` are merged and are the whole-story check. It refuted the
  parked "bigday shader hitch" (bigday's longest draw is 11.3 ms; the real
  blocking compile is `course`, 525-598 ms in one draw) and found `streak` to be
  the one performance outlier.
- **`streak`** now draws its exposure at one device pixel a layout unit
  (`MAX_PX_PER_UNIT`), which took a GPU-synced frame at 2560x1440 from 1,360 ms
  to under 13.
- **The `years` slide** was redrawn twice: off space entirely to tree rings,
  then abstract - line boundaries and radial strands in flat palette C, after
  the user said the realistic version looked like a photograph of a stump. That
  is now a general rule in CLAUDE.md ("Abstract, never photoreal").
- **The reduced-motion contrast hole**, found while chasing streak's headline:
  the still was drawn before the text reached the DOM, so every scene that dims
  under the type drew its one frame with the capping off. See CLAUDE.md.
- **The worktrees under `dwt-wt/` are gone** and `notes/wrapped-frames/build/`
  is gitignored and untracked (259 files, 234 MB; the files stay on disk and the
  history still holds them).
- **`scripts/wrapped-check.ts` needs `--alias:@shared=./src/shared`** to bundle,
  because it imports a scene. Its header says so. A stale bundle in `out/` will
  otherwise run and report an older pass count, which is how this cost a turn.

Still to do: verify every intro in the preview (the harness cannot photograph
one), the final whole-branch review, and then **ask the user** before merging
`followups` into `main`.

## How the build was run (reuse this)

- **Parallel builders, each in its own git worktree.** Create one with:
  ```
  git worktree add ../dwt-wt/<id> -b wr-<id> followups
  ```
  Then junction `node_modules`, in PowerShell:
  ```
  New-Item -ItemType Junction -Path 'C:\Users\jamwa\Documents\dwt-wt\<id>\node_modules' -Target 'C:\Users\jamwa\Documents\deep-work-tracker\node_modules'
  ```
  Use the literal path, not `$id`, inside single quotes. Run at most four
  builders at once, on the opus model.
- **Each builder gets three things:**
  - `builder-common.md` (how to verify with the shoot harness, and the report
    format);
  - `frame-builder.md` ("you are the artist", plus a Lessons appendix);
  - its task brief.

  It commits on its own branch and never merges.
- **Every build gets a review.** A sonnet reviewer gets
  `reviewer-instructions.md`, the brief, the report and a diff file:
  ```
  git diff -U10 followups...wr-<id> -- . ':!*.png'
  ```
  Findings go back to the same builder with SendMessage (it keeps its
  context). After a clean review: `git merge --no-edit wr-<id>`, typecheck,
  push.
- **Look at every capture yourself, beside its frame, before review.** Most
  real problems were visual and were caught this way, not by reviewers:
  - sparse fireworks;
  - TV-static sky;
  - art squeezed into a third of the window;
  - washed-out ink.
- **Builders share one scratchpad.** Two overwrote each other's capture
  scripts. Tell each to keep files in a private subfolder.
- **Stale shoot-harness Electrons get left running.** Before starting the
  preview, list Electron processes with their command lines. Close the
  harness ones with `CloseMainWindow`.

## Standing rules from the user (all still apply)

- **Notify only when testable.** One notification when the next version is
  ready to test; no progress pings or screenshots.
- **Preview first, never install unless told**, and never ask about
  installing. The preview is read-only and TEST-only, and its copy is
  discarded on close.
- **Never force-kill the app.** Use `CloseMainWindow`, and ask before closing
  the user's real app.
- **Back up the real database before any write**, and never delete user data
  without permission.
- **The sandbox redirects `%APPDATA%`.** Touch the real profile only through
  WMI `Win32_Process Create`, and launch the installed app via
  `explorer.exe`. See CLAUDE.md.
- **No Windows dialogs** for information. The app speaks in its own UI.
- **Search for real video or photos** of any scene the user names, and
  recreate what it actually looks like.
- **Conventional UI without being asked.** Guard against stray focus rings:
  verify by pressing keys after a click.
- **Formatting and scope:** dates MM/DD/YYYY, American spelling, no AI
  features until asked.
- **End-of-project to-do:** export every user-facing string for the user to
  rewrite.
- **Check a process's command line before stopping it.** The user's
  `python -m laptop.dashboard` was killed by mistake once; they may need to
  restart it.

## Visual rules the user taught during this build

All of these are in CLAUDE.md too:

- **Composition:** visuals take most of the screen, and nothing needs
  explaining.
- **Light:** light is dots or strands, never flat patches. Ground, water and
  paper are smooth, and ink is pigment.
- **Nothing darkens the text.** No plate, scrim or shadow.
- **The hours galaxy:** realistic, with fewer colours and more arms, all made
  of dots.
- **The tesseract** has no contrast rule. That is `equivalent`, the slide the
  user said *"i don't even care about visibility of the text"* of - not
  `bigday`, which this line used to name. `bigday` is an ink wash on paper and
  has been since the rebuild, so there is nothing for an exemption to rest on:
  it is held to 4.5:1 like every other slide, by keeping the stain off the
  measured lines of type.
- **Galaxy and motion:** *"trying too hard"* was the complaint that led to the
  galaxy being rebuilt in dots. Too-wild camera lunges were rejected in
  favour of smooth motion that explores one direction longer.
