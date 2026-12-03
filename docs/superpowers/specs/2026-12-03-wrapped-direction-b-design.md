# Wrapped, direction B: a few cinematic hero scenes, three style breaks, moving type for the rest

Picked by the user on 12/03/2026 ("let's try B for now, and refine"). It replaces the
one-art-style-per-slide plan in `2026-12-03-wrapped-every-slide-design.md` wherever the two
disagree.

## Why

The first full preview read as "boring ai slop". The user's verdicts:

- The only scene that worked was the Matrix words.
- The town "looks empty".
- The references (Hopper's tower, the golden dial, Powers of Ten, "days of focus") needed
  explaining, so they didn't land.
- The colour warp was "corny".
- The domino camera was jerky.

The diagnosis: sixteen half-finished 3D dioramas, lit flat and shot slowly, with no single
moment built to a real bar. The Matrix scene worked because it isn't a diagram of the data. It
*is* the data, moving, in an effect people already know.

The reference the user gave is **Rui Huang** (instagram.com/ruihuang_art), a space artist. The
hallmarks of the work:

- enormous scale;
- dense detail (thousands of panels, pipes and lights);
- one hot light cutting through haze, with everything else near-monochrome;
- a fast camera with motion blur, streaks, prism flare and scan-line glitch;
- photoreal lighting rather than cartoon shapes.

## The plan

### Hero scenes: the Rui Huang look

Built to a high bar, roughly six of them.

| Slide | Scene |
| --- | --- |
| opening (new) | **Unwrap.** The Wrapped card doesn't fade in: its surface splits and peels open, and the camera flies through the gap into the first scene. *"there should be some sort of animation to 'unwrap' my stats breakdown"* |
| `hours` | The constellation in Sphere mode, **turning from the first frame** (no idle wait). Last year's stars dim, this year's pop in fast, with motion blur. Denser and brighter than now, with haze and one hot core light. |
| `first` | Real fireworks:<br>- spherical bursts, not disks;<br>- a sparking comet tail the drone follows up;<br>- gravity-drooping trails, crackle, glitter, strobe and lit smoke.<br>Skipping the intro lands on a climbing rocket, never a frozen frame. |
| `projects` | A megastructure district, not an empty town: one dense tower complex per project, as tall as its hours, covered in lights and detail. The camera tears down the avenue to the tallest. |
| `bigday` / `newprojects` | **The heatmap flyby** the user asked for. The year's calendar becomes a city grid of lit blocks seen from a fast, low drone. The biggest day burns hot. It replaces the flat chart that was stuck on screen. |
| `week` | The **Voyager Golden Record** (*"that's fucking awesome"*), shot in this look. |
| `closing` | Pull back out of the whole world to show the year as one object, ending on the sphere. Replaces Powers of Ten. |

### Three deliberate style breaks

These are the references the user named themselves.

| Slide | Scene |
| --- | --- |
| `output` | The Matrix words, kept as they are. |
| `course` | Animated Chinese **山水** (shan shui) ink landscape: mountains, mist and water painted in and moving. Not a book or a scroll. |
| `streak` | **Bad Apple** shadow art: pure black and white, silhouettes morphing fluidly from one into the next, one per streak day. No dominoes. |

### Every other slide: moving type, no 3D world

This covers month, timer, equivalent, vslast, weekday, longest and any slide not named above.
Big numbers assemble, words slide and mask in, figures count. It is the Spotify Wrapped feel,
done in the DOM.

`peak` keeps its finished sun/moon scene.

### Transitions

The colour warp is replaced by **the camera accelerating**:
- monochrome speed streaks, motion blur and one hot light, with a scan-line glitch at peak
  speed;
- between type slides, type-driven moves (wipes and masks).

The ink wave stays for arriving at 山水.

## Kept from before

- The house rules in `look.ts`: one camera and the shared finish, with gold for the subject of
  the headline. The spectrum stays as accent.
- The scene contract in `scene.ts`.
- The text box.
- Reduced motion shows stills.
- Nothing draws while hidden.
- Each scene costs under ~2 ms CPU a frame.
- No new dependencies.

What gets this look into real time in three.js:
- post-processing in the host's finish pass (bloom, chromatic aberration, motion blur, haze);
- instancing for density;
- camera speed.

## Cut

These come out of the story. Their files are deleted, and git keeps them:
- the Hopper tower (`equivalent`);
- the ridgelines (`vslast`);
- the chrome timer ring;
- the melting dial (`bigday`);
- the hourglass (`longest`);
- Stonehenge (`weekday`);
- the Sun Stone (`month`);
- the dominoes;
- the colour warp.

## Who builds what

| Agent | Builds |
| --- | --- |
| Artist | the host's new finish pass, the unwrap opening, the moving-type system, `hours`, `week` |
| Scenes A | `first` (the fireworks); keeps the Matrix words |
| Scenes B | `projects` (the megastructure), `streak` (Bad Apple) |
| Scenes C | `course` (山水); `peak` is done |
| Scenes D | the speed transition, the heatmap flyby, `closing` |

## Open, to refine after the first look

- Exactly which slides get type versus a scene.
- How far the photoreal lighting can go before it costs the timer frames.
