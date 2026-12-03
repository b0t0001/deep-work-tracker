/**
 * Wrapped's house style: what every scene shares so a dozen art styles read as
 * one piece rather than a collage. The user: *"even though it is different art
 * styles it shouldn't look like an amalgamation of random shit"*.
 *
 * The styles vary; the frame does not.
 *
 * 1. **One thread of gold.** The thing a slide's headline is about - January's
 *    segment, the biggest week's groove, the tallest tower, the winning pillar
 *    - is lit in `HERO_GOLD`, and nothing else in a scene uses it. Every other
 *    element stays in the scene's own style, quieter. Gold already runs through
 *    the nods (Whistler, the Sun Stone, the Voyager record, Metropolis, Hopper's
 *    windows), so this states a rule the designs were already following.
 * 2. **One camera.** Every scene uses `LENS` and drifts at most `DRIFT`, into the
 *    same `HAZE`, so they feel shot by the same drone; the warp flight is that
 *    camera flying on.
 * 3. **One finish**, applied by the host over every scene and transition:
 *    `FINISH`'s grain, vignette and glow. Scenes add none of their own.
 * 4. **The spectrum is accent, never ground.** Inside a scene, spectrum colours
 *    only touch details; the ground is `HAZE` and the hero is gold.
 * 5. **One text frame**, owned by the host: same place, size and motion on
 *    every slide.
 */

/** The answer, in every scene: the one element the headline is about. */
export const HERO_GOLD = '#f2c14e'
/** Gold's light, for a hero that emits rather than reflects (a window, a groove). */
export const HERO_GLOW = '#ffd98a'

/** The near-black every scene's depth fades into. */
export const HAZE = '#07080b'

/** Shared lens: one field of view and clipping range for every scene. */
export const LENS = { fov: 38, near: 0.1, far: 400 } as const

/**
 * The camera's idle drift, so a still scene still breathes: a slow orbit of at
 * most this many radians a second, and a vertical bob of this fraction of the
 * frame. Intros (the drone shots) may move freely, then settle to this.
 */
export const DRIFT = { orbit: 0.035, bob: 0.004 } as const

/** Fog from the camera into `HAZE`, as a fraction of the scene's depth. */
export const FOG = { near: 0.35, far: 1.0 } as const

/** The finishing pass the host lays over every frame. */
export const FINISH = {
  /** Film grain strength, 0-1, animated per frame (static under reduced motion). */
  grain: 0.06,
  /** Vignette darkening at the corners, 0-1. */
  vignette: 0.35,
  /** Soft glow: brightness above `threshold` bleeds by `strength`. */
  glow: { threshold: 0.72, strength: 0.45 },
  /**
   * The bloom's second, wide octave: its radius in texels and how much of it
   * shows beside the tight one. Two radii rather than one is what turns a halo
   * into light sitting in air, which is the whole of the Rui Huang reference -
   * one hot source and everything near it hazed by it.
   */
  bloom: { radius: 11, wide: 0.7 },
  /**
   * Chromatic aberration, in texels at the very corner. Radial and quadratic,
   * so the centre of the frame - where the type and the hero sit - is clean and
   * only the edges fringe, which is how a fast lens behaves.
   */
  aberration: 2.6,
  /**
   * Atmosphere: how far the blacks lift toward `HERO_GLOW`, strongest in the
   * middle of the frame and where the picture is already lit. It is the gold
   * thread again rather than a fourth colour, so a scene's one hot light reads
   * as lighting the air rather than as a sticker on black.
   */
  haze: 0.085,
  /**
   * Motion blur: how much of the previous two frames is left behind. Taken as a
   * maximum rather than an average, so a trail only ever adds light - an
   * average would dim every frame by a third and undo the levels each scene
   * was tuned at.
   */
  trail: 0.45
} as const
