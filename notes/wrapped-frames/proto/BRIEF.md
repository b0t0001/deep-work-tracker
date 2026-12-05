# Motion prototypes: shared brief

Throwaway spikes. The user approved six slide revisions and wants to see each one **running**
before anything is built into the app. Your prototype is judged by eye, by a user who has
rejected a lot this week for looking dim, colourless, blurry or "slop". Aim for awe.

Read first:
- `docs/superpowers/specs/2026-12-03-wrapped-style-frames-design.md`: the whole spec, and
  especially "Rules every frame must meet" and the "Revisions after the first sheet" row for
  your slide. That row is your brief; follow it exactly.
- `notes/wrapped-frames/frames.md` and `notes/wrapped-frames/sheet.png`: the set your slide
  must sit in.
- `notes/wrapped-frames/source/template.html`: the real type and chrome (Archivo, the real
  `main.css` sizes, the text-box position, Back/Next/Close). Copy its markup and CSS overrides
  so the text sits exactly where it will in the app. Drop its contrast-measuring script.
- `notes/wrapped-frames/source/slides-data.json`: the real headline, caption, detail and chart
  data for your slide. Use them verbatim.

Rules:
- **One file**: `notes/wrapped-frames/proto/NN-<slideid>.html`, 1600x900, opened over
  `http://localhost` (serve the repo root with `python -m http.server`). three.js is available
  as an ES module at `notes/wrapped-frames/source/three.module.js` (with `three.core.js`
  beside it). No CDN, no new npm packages.
- **Palette C only** (the spec's table): night `#0b0c10`, paper `#f3efe6`, ink `#16181c`, light
  `#f2f4f7`, pink `#ff3d8b`, orange `#ff8a1f`, yellow `#ffd23f`, cyan `#2ec5ff`, cobalt
  `#1f4fd1`. Tints, shades, mixes and additive white-hot cores are fine.
- **No darkening behind the text**: no plate, scrim, veil or shadow. Keep the art off the text
  box (left side) by composition instead.
- **Motion**: an intro of a few seconds, then a calm living hold. Press `R` to replay the intro.
  Smooth at 60 fps on an integrated GPU; aim for about 4 ms of CPU a frame. Never lower the
  resolution to fit. devicePixelRatio up to 1.5.
- **Research the real thing first.** You cannot watch video, so use web search and image
  results (and frames, if you can find stills from footage) for what your subject really looks
  like. Save one or two reference images to `notes/wrapped-frames/refs/` and name what you
  matched in a comment at the top of your file.
- **Do not touch `src/`**, the app, the preview, or any other agent's file. Do not use the
  built-in browser pane (other agents share it). Verify with headless Chrome instead, as
  `notes/wrapped-frames/source/build.mjs` does (`--headless=new --screenshot
  --virtual-time-budget=...`, enabling GPU or SwiftShader for WebGL as needed). Capture
  three moments, e.g. early intro, end of intro, the hold, to
  `notes/wrapped-frames/proto/NN-<slideid>-t1.png` / `-t2.png` / `-t3.png`. **Look at your own
  captures** and iterate until they genuinely look great; a capture that is black, dim or blurry
  is a failure even if the code is right.
- Do not commit. The manager reviews and commits.

Report back in under 200 words: the file, the three captures, what reference you matched, the
measured or estimated cost per frame, and what you would still improve.
