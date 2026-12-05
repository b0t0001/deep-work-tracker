/**
 * The contract between Wrapped and the 3D scene behind each slide.
 *
 * Wrapped owns one WebGL renderer for the whole story. Each slide's scene and
 * each transition is its own module, found by file name, so several people can
 * build scenes at once without touching a shared registry:
 *
 * - `scenes/<slide id>.ts` - the scene behind that slide (`hours`, `first`,
 *   `projects`, `bigday`, ...). The output slide looks for
 *   `scenes/output-<unitKey>.ts` first (`output-word`, `output-question`) and
 *   falls back to `scenes/output.ts`.
 * - `transitions/<name>.ts` - how the camera gets from one slide to the next.
 *   A scene names the transition that brings you *to* it with `transitionIn`;
 *   absent, it is `match`.
 *
 * Every module default-exports a factory. They are loaded lazily, so three.js
 * and the scenes stay out of every window but the dashboard's Analytics tab.
 *
 * A scene computes its own figures from `rows`, through pure helpers in
 * `src/shared/` with a check script, so no two scenes need to edit the same
 * file to get their data.
 */
import type { Texture, WebGLRenderer } from 'three'
import type { SessionRow } from '@shared/analytics'
import type { Slide } from '@shared/wrapped'
import type { Ground, PALETTE } from '@shared/wrappedPalette'

export interface ScenePalette {
  ground: Ground
  /** The ground's hex. */
  background: string
  /** The headline colour on that ground. */
  headline: string
  /** Body text colour on that ground. */
  text: string
  /** The fixed palette, for anything the scene colours. */
  hues: typeof PALETTE
}

export interface SceneContext {
  renderer: WebGLRenderer
  /** Drawing size in CSS pixels; the renderer's pixel ratio is already set. */
  width: number
  height: number
  slide: Slide
  /** The Wrapped year's sessions. */
  rows: readonly SessionRow[]
  /** Every session, for anything that needs the history before the year. */
  allRows: readonly SessionRow[]
  year: number
  palette: ScenePalette
  /**
   * Where the slide's text sits, as fractions of the drawing size, so a scene
   * can keep its busiest part away from it. Text must hold 4.5:1 over it.
   */
  textBox: { left: number; top: number; right: number; bottom: number }
  /**
   * Ask for one still frame: for a scene whose picture lands after `still()`
   * under reduced motion, where no loop is running to draw it.
   */
  redraw?: () => void
}

export interface WrappedScene {
  /**
   * Draw one frame, `t` milliseconds after the slide appeared, to whatever
   * render target the host has bound (the screen, or a texture mid-transition).
   */
  frame(t: number): void
  /** Draw the picture shown under prefers-reduced-motion: one still frame. */
  still(): void
  resize(width: number, height: number): void
  /**
   * How long the slide's text waits for this scene's intro, in ms; 0 for none.
   * The fireworks' drone shot is the case this exists for.
   */
  readonly introMs: number
  /** Jump to the end of the intro: a click during it skips rather than advancing. */
  skipIntro(): void
  /** Free every geometry, material and texture this scene made. */
  dispose(): void
}

export type SceneFactory = (context: SceneContext) => WrappedScene

export interface WrappedTransition {
  /**
   * Draw the move from one slide to the next. `progress` runs 0 to 1 over
   * `durationMs`; `from` and `to` are both scenes rendered to textures this
   * frame, so a transition may also ask for their live frames each tick.
   */
  frame(progress: number, from: Texture, to: Texture): void
  readonly durationMs: number
  resize(width: number, height: number): void
  dispose(): void
}

export type TransitionFactory = (context: {
  renderer: WebGLRenderer
  width: number
  height: number
  palette: ScenePalette
  /** The same box the scenes get, so a move can keep clear of the type too. */
  textBox: SceneContext['textBox']
}) => WrappedTransition

/** A scene module: its factory, and optionally the transition that brings you to it. */
export interface SceneModule {
  default: SceneFactory
  transitionIn?: string
  /** Start expensive work at the stage's device size before the slide is reached. */
  prepare?: (width: number, height: number) => void
}

const sceneModules = import.meta.glob<SceneModule>('./scenes/*.ts')
const transitionModules = import.meta.glob<{ default: TransitionFactory }>('./transitions/*.ts')

/** The scene for a slide, or null when it has none (the slide keeps its plain fill). */
export async function loadScene(slide: Slide, unitKey?: string): Promise<SceneModule | null> {
  const names =
    slide.id === 'output' && unitKey !== undefined ? [`output-${unitKey}`, 'output'] : [slide.id]
  for (const name of names) {
    const load = sceneModules[`./scenes/${name}.ts`]
    if (load) return load()
  }
  return null
}

/** Scenes slow enough to build that they start when Wrapped opens: course's scroll. */
const PREPARED = ['course']
export function prepareScenes(width: number, height: number): void {
  for (const name of PREPARED)
    void sceneModules[`./scenes/${name}.ts`]?.().then((m) => m.prepare?.(width, height))
}

/** A transition by name, falling back to `match`, then to none (a cut). */
export async function loadTransition(name = 'match'): Promise<TransitionFactory | null> {
  const load =
    transitionModules[`./transitions/${name}.ts`] ?? transitionModules['./transitions/match.ts']
  return load ? (await load()).default : null
}
