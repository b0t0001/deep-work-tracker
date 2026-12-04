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

## In flight when this session ended

These two agents belonged to the old session, so their completion notices go
there, not to you. Check their results on disk.

1. **Lantern slide (`newprojects`): merged** into `followups` (ad3eb50) after
   this note was first written. There are a quarter of the dots, and the labels
   are now DOM text, which fixed the blur. **One open bug:** on this slide alone,
   empty sky captures as (1,1,1) instead of night (11,12,16). The stage is not
   the cause. With the same build, the fireworks slide reads (11,12,16), and
   changing the stage's clear made every other slide grey (tried and reverted).
   The value is exactly night's *linear* value written out unconverted, so
   something on this slide reaches the screen without the finish pass's
   conversion. Nothing obvious in `scenes/newprojects.ts` paints the sky: the
   lanterns' alpha is only their coverage, and the haze is additive. Find it
   with the shoot harness (`--wrapped-at 3` is this slide; the index is
   0-based). It is barely visible, so it can wait behind Task 17.
2. **Task 17, the whole-story check.** Worktree
   `C:\Users\jamwa\Documents\dwt-wt\story`, branch `wr-story`, brief
   `task-17-brief.md`, report `task-17-report.md`.
   - **What it does:** writes `scripts/wrapped-story-check.ts`, then:
     - captures every slide at 1900x1000, at 1150x700 and with reduced motion;
     - checks text contrast of at least 4.5 and no console errors;
     - runs 20 Back/Next trips, with geometry and heap within 5%;
     - records CPU p95 per slide, budget 4 ms;
     - measures the first-visit shader hitch per slide;
     - builds `notes/wrapped-frames/build/sheet.png`;
     - does one read-only sanity pass in the real preview.
   - **Before it finished, it was told to:**
     - merge `followups` and redo every capture, because its first captures
       all had the grey-ground bug;
     - add an assertion that a night slide's corner pixel reads (11,12,16)
       within 3.
   - **It did not finish.** It died at 12/04 on an API connection error,
     mid-way through its 1900 pass. In its worktree, `scripts/wrapped-story-check.ts`
     and the changes to `scripts/shoot.ts` are **uncommitted**, and
     `notes/wrapped-frames/build/story/` holds partial captures. Read
     `task-17-report.md` if it exists, then either resume from those files with
     a fresh builder (same brief, plus "the previous attempt left these
     uncommitted files; continue from them") or start over. Merge `followups`
     first: it now has the lantern fix too.

## What is left after those

1. **Act on Task 17's findings.** These were parked for it in the ledger:
   - the first-visit shader-compile hitch, about 550-700 ms on bigday; the
     fix to consider is a host prewarm that compiles the next slide's scene
     during the current one;
   - GPU frame time, never measured;
   - CPU after the week ridges' occlusion fills;
   - fullscreen at 1900;
   - the closing intro being mostly hidden under the slide transition.
2. **The final whole-branch review**, on the most capable model, of
   `followups` against `main`. The skill's process is in
   `superpowers:subagent-driven-development` -> `references/final-review.md`.
3. **Unify text measurement.** Parked, not urgent. projects, month, week and
   closing each measure the slide's text lines themselves; `contrast.ts`
   already has `lineRects` / `placeRects`. Moving the others onto it is a
   cleanup that must not change any picture, so re-capture each slide.
4. **`notes/wrapped-frames/build/` is NOT gitignored** - checked 12/04 with
   `git check-ignore`, and 251 files under it are tracked. An earlier note
   here said it was, and a brief repeated that; both were wrong, so a
   deliverable written there *does* commit. The untracking is still worth
   doing and is still pending:
   the `.gitignore` line and `git rm --cached` wait until the builders live in
   those worktrees have reported, or the untracking shows in their diffs as
   phantom deletions. Anything
   meant to survive goes in `notes/wrapped-frames/` proper, beside the
   `NN-<id>.png` spec frames, `proto/` and `refs/`.

   This needs saying because `build/` is the documented output path for the
   shoot harness, so it is where a builder naturally puts a deliverable — and
   there it would silently never be committed. Task 17's contact sheet is the
   first case: it goes to `notes/wrapped-frames/sheet.png`, not
   `build/sheet.png` as the plan's step 326 says.

   It was not ignored until 12/04, by which point 95 throwaway captures
   (132 MB) were committed. PNGs do not delta-compress, so every re-committed
   capture is stored whole forever — that is most of `.git`'s 455 MB. A
   `filter-repo` would reclaim it and rewrite every hash on a repo with a
   pushed `main`; not worth it while `followups` is still moving, worth
   revisiting once it lands.

5. **Remove the worktrees** under `C:\Users\jamwa\Documents\dwt-wt\` once
   their branches are merged. Use
   `git worktree remove ../dwt-wt/<id>`. Each `node_modules` is a junction:
   remove it with `[System.IO.Directory]::Delete(path, $false)` first, never
   recursively, or it deletes the real `node_modules`.
6. ~~**Stop the static server.**~~ Done 12/04: no python process is running.
7. **Notify the user once, when it is ready to test** (see the rules below).
   Rebuild and refresh `npm run preview` for them. Do not install.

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
