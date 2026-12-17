/**
 * Wrapped's stage: one WebGL renderer, the scene behind the current slide, the
 * transition between two of them, and the finish laid over both.
 *
 * Every scene is its own module, loaded by file name through `scene.ts`, so a
 * dozen of them can be built at once without anything shared to edit. This file
 * is the only thing that owns a renderer, and the reasons are the ones the
 * constellation panel already paid for:
 *
 * - **One context for the whole story.** Chromium keeps at most sixteen and
 *   drops the oldest, so a context per slide would start losing the ones
 *   behind you; and a context is tens of milliseconds to create, which is a
 *   stutter on every Next.
 * - **One canvas, sized once.** A scene is handed a size and a render target,
 *   never the DOM.
 * - **Drawn on demand and never while hidden.** With the window minimised or
 *   another tab in front there is nothing to draw for.
 *
 * **The pipeline is always scene -> target -> finish -> screen**, because the
 * finish is a property of the story rather than of a scene (now a plain copy:
 * grain, vignette and glow are zeroed). Mid-transition it is scene -> A, scene -> B,
 * transition -> target, finish -> screen. Nothing draws straight to the screen,
 * so a scene cannot accidentally skip the finish or apply its own.
 */
import { useEffect, useImperativeHandle, useRef } from 'react'
import {
  Color,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  WebGLRenderer,
  WebGLRenderTarget
} from 'three'
import type { Texture } from 'three'
import type { SessionRow } from '@shared/analytics'
import type { Slide } from '@shared/wrapped'
import { PALETTE, slideLook } from '@shared/wrappedPalette'
import { textLines } from '@shared/wrappedScenes/week'
import { loadScene, loadTransition } from './scene'
import type { ScenePalette, WrappedScene, WrappedTransition } from './scene'
import { createTextMask } from './textMask'
import type { TextMask } from './textMask'

/** Chromium's own cap on this machine would be 2; soft art shows no stair-steps. */
const MAX_PIXEL_RATIO = 1.5

export interface StageHandle {
  /** Jump to the end of the current scene's intro. */
  skipIntro(): void
  /** True while an intro is running, so a click can skip rather than advance. */
  introRunning(): boolean
}

/** A rectangle in fractions of the drawing size. */
export type TextBox = { left: number; top: number; right: number; bottom: number }

export interface StageProps {
  slide: Slide
  /*
   * There is no `back` and no `previous`. **Back plays the move forward, the
   * same as Next**, at the user's request: *"clicking 'back' should also
   * replay the same transition, because what if i want to see it more than
   * once??"* It used to run the transition in reverse, on the argument that
   * stepping back should not look like stepping forward - which is true of
   * the text, where the slide still slides in from the other side, and wrong
   * of the move itself, which is a thing worth watching twice.
   *
   * The scene stepped away from is still alive in the stage, so the
   * transition's `from` is that scene's own next frame rather than a rebuild
   * from the slide it belonged to. Arriving with no live scene behind you -
   * the first slide of a run - is simply the case with nothing to transition
   * from.
   */
  rows: readonly SessionRow[]
  allRows: readonly SessionRow[]
  year: number
  palette: ScenePalette
  textBox: TextBox
  /** The output slide's unit, which picks `output-<unitKey>` before `output`. */
  unitKey?: string
  reduced: boolean
  /** Called when the slide's text may appear: after the intro, or at once. */
  onTextShow: () => void
  ref?: React.Ref<StageHandle>
}

/**
 * The finish, as one fullscreen pass.
 *
 * The glow is nine taps rather than a separate blur chain: a real bloom is two
 * more targets and four more passes for a soft halo round the brightest tenth
 * of the picture, and at this radius the difference is not visible over grain.
 * `uGrainT` is frozen under reduced motion rather than the grain being dropped,
 * because grain is the texture every scene shares - a still frame without it
 * looks like a different piece.
 */
const FINISH_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uGrain;
uniform float uGrainT;
uniform float uVignette;
uniform float uThreshold;
uniform float uGlow;

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec3 base = texture2D(uTex, vUv).rgb;

  // Soft glow: what is already bright, spread.
  vec3 halo = vec3(0.0);
  for (int x = -1; x <= 1; x += 1) {
    for (int y = -1; y <= 1; y += 1) {
      vec3 s = texture2D(uTex, vUv + vec2(float(x), float(y)) * uTexel * 3.0).rgb;
      halo += max(s - uThreshold, 0.0);
    }
  }
  vec3 colour = base + halo * (uGlow / 9.0);

  // Vignette, measured from the centre on a square-corrected radius.
  vec2 d = vUv - 0.5;
  colour *= 1.0 - uVignette * smoothstep(0.25, 0.78, dot(d, d) * 2.0);

  // Grain last, so it is not glowed or darkened.
  colour += (noise(vUv * 900.0 + uGrainT) - 0.5) * uGrain;

  gl_FragColor = vec4(colour, 1.0);
}
`

const QUAD_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

/**
 * The scene-less fill.
 *
 * A slide with no scene draws **nothing**: the canvas is hidden and the CSS
 * fill behind it is the picture, which is what every Wrapped slide was before
 * scenes existed. This pass exists for the other case - a transition where one
 * side has no scene yet - which still needs a colour in that side's target.
 */
const FILL_FRAG = `
precision highp float;
uniform vec3 uColour;
void main() { gl_FragColor = vec4(uColour, 1.0); }
`

interface Pass {
  scene: Scene
  camera: OrthographicCamera
  material: ShaderMaterial
  mesh: Mesh
}

function makePass(fragmentShader: string, uniforms: Record<string, { value: unknown }>): Pass {
  const material = new ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)
  return { scene, camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1), material, mesh }
}

function disposePass(pass: Pass): void {
  pass.mesh.geometry.dispose()
  pass.material.dispose()
}

/**
 * The box the slide's own words occupy, as fractions of the drawing size.
 *
 * The `textBox` prop is one constant sized for the longest headline any slide
 * can have, so a short one like "34" reserved most of the frame: scenes kept
 * their art out of it, which showed as clipped fireworks and a dark plate.
 * `textLines` reproduces main.css's type, so the box fits the words that are
 * really there. It falls back to the prop when measuring fails.
 *
 * shortcut: `textLines` lives in wrappedScenes/week.ts because four scenes
 * already import it from there; move it to its own module once the scene
 * builders are merged.
 */
let measurer: CanvasRenderingContext2D | null = null
function fitBox(slide: Slide, w: number, h: number, fallback: TextBox): TextBox {
  if (!(w > 0) || !(h > 0)) return fallback
  measurer ??= document.createElement('canvas').getContext('2d')
  const m = measurer
  if (m === null) return fallback
  const lines = textLines(slide, w, h, (text, font) => {
    m.font = font
    return m.measureText(text).width
  })
  if (lines === null || lines.length === 0) return fallback
  const box = {
    left: Math.min(...lines.map((l) => l.l)) / w,
    top: Math.min(...lines.map((l) => l.t)) / h,
    right: Math.max(...lines.map((l) => l.r)) / w,
    bottom: Math.max(...lines.map((l) => l.b)) / h
  }
  return Object.values(box).every(Number.isFinite) ? box : fallback
}

export default function Stage({
  slide,
  rows,
  allRows,
  year,
  palette,
  textBox,
  unitKey,
  reduced,
  onTextShow,
  ref
}: StageProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  /*
   * Everything three.js owns, in one ref.
   *
   * State rather than React state on purpose: none of it should ever cause a
   * render, and a scene swap mid-frame would be a torn picture. The slide
   * effect writes it and the frame loop reads it.
   */
  const gl = useRef<{
    renderer: WebGLRenderer
    targetA: WebGLRenderTarget
    targetB: WebGLRenderTarget
    targetMain: WebGLRenderTarget
    finish: Pass
    fill: Pass
    width: number
    height: number
    current: WrappedScene | null
    /** True while the canvas has been cleared and nothing is being drawn. */
    blank: boolean
    /**
     * Restarts the frame loop.
     *
     * **The loop stops itself whenever there is nothing to draw, and a scene
     * arrives asynchronously.** A slide change re-runs the loop's effect, which
     * asks for a frame; that frame finds the new scene still loading, draws
     * nothing and stops - and the scene, when it lands a hundred milliseconds
     * later, has no one left to draw it. The slide then sits on whatever was in
     * the canvas, which is the frozen frame behind both *"animations are
     * overlapping"* and a skipped intro showing a still burst.
     */
    wake: (() => void) | null
    outgoing: WrappedScene | null
    transition: WrappedTransition | null
    /** When the current slide appeared, for the scene's own `t`. */
    startedAt: number
    /** When the outgoing slide appeared: it keeps its own clock through the move rather than restarting at 0. */
    outgoingAt: number
    /** When the transition began, or null outside one. */
    movingAt: number | null
    introMs: number
    introDone: boolean
    /**
     * Set by `skipIntro` while the slide's scene is still being imported.
     *
     * A scene arrives asynchronously, and the loader used to set `introMs` and
     * `introDone` from it on arrival - which **undid** a skip asked for during
     * the load, because the newly built scene reported its full intro again.
     * The press that skipped then looked like a press that did nothing, and
     * the user needed three to get past a slide instead of two.
     */
    skipAsked: boolean
    frame: number
    visible: boolean
    /** Rejects a scene that finished loading after the slide moved on. */
    token: number
    /**
     * Draws the single reduced-motion frame.
     *
     * It lives here rather than in the effect that defines it because the thing
     * that has to call it is the scene loader: a timer cannot, since the first
     * slide's scene arrives with its chunk and that is slower than any delay
     * worth waiting. Drawing on a timer left the slide black whenever the
     * import took longer than the timer, which is every first open.
     */
    still: (() => void) | null
    /**
     * The same frame, drawn after the slide's text has reached the DOM.
     *
     * The text mask is drawn from the text on screen, and the text is *not
     * rendered* until `onTextShow` - so a still drawn in the same tick as that
     * call finds no lines, draws an empty mask and shows the one
     * reduced-motion frame with the art unfaded under the words. Found with
     * the per-line caps the mask replaced, on the first visit to each slide:
     * `streak`'s headline read 4.26:1, `projects`' caption 1.23 and
     * `newprojects`' headline 1.19, against 4.5 required. The animated path
     * never showed it because its next frame is 16 ms later and re-measures.
     *
     * It waits two animation frames; one is not enough, for the reason given
     * at the scheduling itself.
     */
    stillSoon: (() => void) | null
    stillFrame: number
    reduced: boolean
    /**
     * The text mask every scene samples (`textMask.ts`). Redrawn when the
     * text is shown, on resize, and every frame while the text's entrance
     * runs; emptied on slide change, so no halo of the slide before reaches
     * the next scene or the move between them.
     */
    mask: TextMask
    /** Draws the mask from the text on screen now. */
    measureMask: () => void
    /** Measures the mask two frames after the text is shown; see `maskSoon` below. */
    maskSoon: () => void
    maskFrame: number
    /** True if the last frame found the text mid-entrance, so its settled frame is measured too. */
    maskWas: boolean
    /**
     * Until when the frame loop asks whether the text is still entering. The
     * entrance and count-up are over well inside 3 s of the text showing, so
     * past this the loop stops querying the DOM every frame.
     */
    maskPollUntil: number
  } | null>(null)

  /* The renderer, made once and released on close. */
  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power' })
    } catch {
      // No WebGL: the slide keeps the flat fill the DOM already shows.
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    renderer.toneMapping = NoToneMapping
    renderer.setClearColor(new Color(PALETTE.night), 1)
    const width = host.clientWidth || 1
    const height = host.clientHeight || 1
    renderer.setSize(width, height, false)
    renderer.domElement.className = 'wrapped__canvas'
    host.appendChild(renderer.domElement)

    const target = (): WebGLRenderTarget =>
      new WebGLRenderTarget(
        Math.round(width * renderer.getPixelRatio()),
        Math.round(height * renderer.getPixelRatio())
      )
    const finish = makePass(FINISH_FRAG, {
      uTex: { value: null },
      uTexel: { value: [1 / width, 1 / height] },
      // The finish adds nothing now: no grain, vignette or glow over the art.
      // A vignette is a darkening layer, which palette C's rules forbid, and the
      // approved prototypes were judged without any of the three.
      uGrain: { value: 0 },
      uGrainT: { value: 0 },
      uVignette: { value: 0 },
      uThreshold: { value: 1 },
      uGlow: { value: 0 }
    })
    const fill = makePass(FILL_FRAG, { uColour: { value: new Color(PALETTE.night) } })
    const mask = createTextMask()

    gl.current = {
      renderer,
      targetA: target(),
      targetB: target(),
      targetMain: target(),
      finish,
      fill,
      width,
      height,
      current: null,
      blank: false,
      wake: null,
      outgoing: null,
      transition: null,
      startedAt: performance.now(),
      outgoingAt: 0,
      movingAt: null,
      introMs: 0,
      introDone: true,
      skipAsked: false,
      frame: -1,
      visible: true,
      token: 0,
      still: null,
      stillSoon: null,
      stillFrame: -1,
      reduced: false,
      mask,
      measureMask: () => {
        const state = gl.current
        if (state === null) return
        const root = hostRef.current?.closest<HTMLElement>('.wrapped') ?? null
        state.mask.update(root, state.width, state.height, state.renderer.getPixelRatio())
      },
      /*
       * Two frames after the text is shown, for the reason `stillFrame` gives:
       * React commits the text through a macrotask that can land after one
       * animation frame. It measures on the second frame whatever is there,
       * and if the headline is still missing keeps measuring a frame at a time
       * (up to 30) - a follow chain, so a late commit is still caught.
       */
      maskSoon: () => {
        const state = gl.current
        if (state === null) return
        if (state.maskFrame >= 0) cancelAnimationFrame(state.maskFrame)
        let n = 0
        state.maskPollUntil = performance.now() + 3000
        const tick = (): void => {
          const live = gl.current
          if (live === null) return
          live.maskFrame = -1
          n += 1
          if (n >= 2) {
            live.measureMask()
            const found = hostRef.current?.closest('.wrapped')?.querySelector('.wrapped__headline')
            if (found != null || n > 30) {
              // Reduced motion has no loop to show the mask: draw the still again.
              if (live.reduced) live.still?.()
              return
            }
          }
          live.maskFrame = requestAnimationFrame(tick)
        }
        state.maskFrame = requestAnimationFrame(tick)
      },
      maskFrame: -1,
      maskWas: false,
      maskPollUntil: 0
    }

    const resize = (): void => {
      const state = gl.current
      if (state === null || hostRef.current === null) return
      const w = hostRef.current.clientWidth || 1
      const h = hostRef.current.clientHeight || 1
      if (w === state.width && h === state.height) return
      state.width = w
      state.height = h
      state.renderer.setSize(w, h, false)
      const ratio = state.renderer.getPixelRatio()
      for (const t of [state.targetA, state.targetB, state.targetMain]) {
        t.setSize(Math.round(w * ratio), Math.round(h * ratio))
      }
      state.finish.material.uniforms.uTexel.value = [1 / w, 1 / h]
      state.current?.resize(w, h)
      state.outgoing?.resize(w, h)
      state.transition?.resize(w, h)
      state.measureMask()
      // With no loop running there is nobody to redraw at the new size.
      if (state.reduced) state.still?.()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    return () => {
      observer.disconnect()
      const state = gl.current
      gl.current = null
      if (state === null) return
      if (state.frame >= 0) cancelAnimationFrame(state.frame)
      if (state.maskFrame >= 0) cancelAnimationFrame(state.maskFrame)
      state.mask.dispose()
      state.current?.dispose()
      state.outgoing?.dispose()
      state.transition?.dispose()
      state.targetA.dispose()
      state.targetB.dispose()
      state.targetMain.dispose()
      disposePass(state.finish)
      disposePass(state.fill)
      // Chromium keeps at most sixteen contexts, so this one is handed back
      // rather than waited on - the same reason the panel does it.
      state.renderer.forceContextLoss()
      state.renderer.dispose()
      state.renderer.domElement.remove()
    }
  }, [])

  /* The scene for this slide, and the transition that brings you to it. */
  useEffect(() => {
    const state = gl.current
    if (state === null) {
      // No renderer: the text must still appear.
      onTextShow()
      return
    }
    const token = state.token + 1
    state.token = token
    let cancelled = false

    /*
     * **The stage goes dark the instant the slide changes, not when the next
     * scene is ready.** Loading a scene is a dynamic import, so there are
     * always some frames between the slide changing and its scene existing -
     * and while `has-scene` stayed true from the slide before, the previous
     * scene's last frame sat on the canvas under the new slide's text. With a
     * scene that fails to build it sat there for good, which is the user's
     * *"animations are overlapping each other"*.
     */
    hostRef.current?.classList.remove('has-scene')
    // On the root, not the stage: the bars, footer and Close are not its siblings.
    hostRef.current?.closest('.wrapped')?.classList.remove('has-paper')
    /*
     * The intro is marked as running **before** the import, not after it. Held
     * over from the slide before, `introDone` was whatever that slide ended
     * on, so a press in the load window acted on the wrong slide - usually by
     * stepping straight past a slide whose picture had not been drawn yet.
     */
    /*
     * Infinity, not 0: `state.current` still holds the OUTGOING scene here -
     * it is only cleared after the import below - so a guard on it alone lets
     * the frame loop fire `onTextShow()` against a stale `startedAt` while the
     * chunk loads. Measured at 3-7 ms after the slide change. An unreachable
     * deadline holds the text until the build site sets the real one.
     */
    state.introMs = Number.POSITIVE_INFINITY
    state.introDone = false
    // The text has gone; so has its halo, before the next scene is built.
    if (state.maskFrame >= 0) cancelAnimationFrame(state.maskFrame)
    state.maskFrame = -1
    state.mask.clear()
    state.skipAsked = false

    void (async () => {
      /* A chunk that fails to load (a rebuild under a running app renames them)
         must fall back to the slide's fill like a scene that throws, not leave
         the loop waiting on a promise that rejected. */
      const module = await loadScene(slide, unitKey).catch((error: unknown) => {
        console.error(`wrapped: scene "${slide.id}" failed to load`, error)
        return null
      })
      if (cancelled || gl.current !== state || state.token !== token) {
        return
      }
      /*
       * The scene stepped away from becomes the transition's `from`. It is
       * kept alive for the move and disposed when the move ends, which is why
       * a scene's `dispose` must be cheap enough to run on a Next.
       */
      state.outgoing?.dispose()
      state.outgoing = state.current
      state.outgoingAt = state.startedAt
      state.current = null
      state.transition?.dispose()
      state.transition = null

      // Clear to the slide's own ground, so a paper slide is never a dark canvas.
      const ground = slideLook(slide.id).background
      state.renderer.setClearColor(new Color(ground), 1)
      ;(state.fill.material.uniforms.uColour.value as Color).set(ground)

      if (module !== null) {
        /*
         * A scene that throws while building must not take the story with it,
         * and must not leave the stage showing the slide before. The slide
         * falls back to its own CSS fill, which is what a slide nobody has
         * built a scene for already looks like.
         */
        try {
          state.current = module.default({
            renderer: state.renderer,
            width: state.width,
            height: state.height,
            slide,
            rows,
            allRows,
            year,
            palette,
            textBox: fitBox(slide, state.width, state.height, textBox),
            textMask: state.mask.uniforms,
            redraw: () => {
              if (gl.current?.reduced) gl.current.stillSoon?.()
            }
          })
        } catch (error) {
          console.error(`wrapped: scene "${slide.id}" failed to build`, error)
          state.current = null
        }
      }
      /* `has-scene` is what shows the canvas. Without it the stage is hidden
         and the slide's CSS fill is the picture, so a slide nobody has built a
         scene for yet looks exactly as it did before scenes existed. */
      hostRef.current?.classList.toggle('has-scene', state.current !== null)
      hostRef.current
        ?.closest('.wrapped')
        ?.classList.toggle(
          'has-paper',
          state.current !== null && slideLook(slide.id).ground !== 'night'
        )
      state.startedAt = performance.now()
      state.wake?.()
      const wanted = reduced || state.skipAsked ? 0 : (state.current?.introMs ?? 0)
      if (state.skipAsked) state.current?.skipIntro()
      state.introMs = wanted
      state.introDone = wanted <= 0
      if (state.introDone) {
        onTextShow()
        state.maskSoon()
      }
      // Reduced motion draws its one frame here, the moment there is something
      // to draw, rather than hoping a timer lands after the chunk - but a frame
      // later, so the text it dims under is on screen. See `stillSoon`.
      if (reduced && state.current !== null) state.stillSoon?.()

      if (state.outgoing !== null && !reduced) {
        const factory = await loadTransition(module?.transitionIn)
        if (cancelled || gl.current !== state || state.token !== token) return
        if (factory !== null) {
          state.transition = factory({
            renderer: state.renderer,
            width: state.width,
            height: state.height,
            palette,
            textBox: fitBox(slide, state.width, state.height, textBox)
          })
          state.movingAt = performance.now()
          state.wake?.()
        }
      }
      if (state.transition === null) {
        state.outgoing?.dispose()
        state.outgoing = null
        state.movingAt = null
      }
    })()

    return () => {
      cancelled = true
    }
    // The slide is the only input that should reload a scene; the rest are
    // stable for the life of the story (the payload, the year, the palette).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide, unitKey, reduced])

  /*
   * The frame loop.
   *
   * It runs while there is motion and stops dead under reduced motion, where
   * the picture is one `still()` per slide. Visibility is the window's, not an
   * IntersectionObserver's: the stage fills the window whenever it exists.
   */
  useEffect(() => {
    const draw = (now: number): void => {
      const state = gl.current
      if (state === null) return
      state.frame = -1
      if (!state.visible) return
      /*
       * Nothing to draw: the slide's CSS fill is the picture. The loop stops
       * rather than clearing a hidden canvas sixty times a second - but it
       * clears once on the way out, because returning straight away leaves the
       * last scene's final frame sitting in the canvas's buffer, which is what
       * the next slide was seeing through.
       */
      if (state.current === null && state.transition === null) {
        if (!state.blank) {
          /*
           * Through the target and the finish, never straight to the screen.
           * A clear written to the default framebuffer skips the output
           * conversion - three.js converts a clear colour into the working
           * space and the sRGB encode happens in a material - so night went
           * down as its own linear value, (1,1,1) instead of (11,12,16).
           * Barely visible, and it was read as a fault of whichever slide was
           * being photographed rather than of the one path that bypasses the
           * pipeline this file's header promises.
           */
          const { renderer, finish } = state
          renderer.setRenderTarget(state.targetMain)
          renderer.clear()
          finish.material.uniforms.uTex.value = state.targetMain.texture
          finish.material.uniforms.uGrainT.value = 0
          renderer.setRenderTarget(null)
          renderer.render(finish.scene, finish.camera)
          state.blank = true
        }
        return
      }
      state.blank = false

      const { renderer, finish } = state
      /*
       * The renderer belongs to the host, and a scene may have left it set up
       * for itself - `closing` turns `autoClear` off to layer two passes. One
       * scene's leak would otherwise stop every later frame from clearing,
       * which looks exactly like two slides drawn on top of each other.
       */
      renderer.autoClear = true
      /* Through the text's entrance the mask follows it every frame, before
         the scenes draw with it, and once more on the frame it settles. */
      const entering =
        (now < state.maskPollUntil || state.maskWas) &&
        state.mask.animating(hostRef.current?.closest<HTMLElement>('.wrapped') ?? null)
      if (entering || state.maskWas) state.measureMask()
      state.maskWas = entering

      let source: Texture

      if (state.transition !== null && state.movingAt !== null && state.outgoing !== null) {
        const progress = Math.min(1, (now - state.movingAt) / state.transition.durationMs)
        const [fromScene, toScene] = [state.outgoing, state.current]
        const [fromTarget, toTarget] = [state.targetA, state.targetB]
        renderer.setRenderTarget(fromTarget)
        renderer.clear()
        fromScene?.frame(now - state.outgoingAt)
        renderer.setRenderTarget(toTarget)
        renderer.clear()
        toScene?.frame(now - state.startedAt)
        renderer.setRenderTarget(state.targetMain)
        renderer.clear()
        state.transition.frame(progress, fromTarget.texture, toTarget.texture)
        source = state.targetMain.texture
        if (progress >= 1) {
          state.transition.dispose()
          state.transition = null
          state.outgoing?.dispose()
          state.outgoing = null
          state.movingAt = null
          if (state.current === null) {
            hostRef.current?.classList.remove('has-scene')
            hostRef.current?.closest('.wrapped')?.classList.remove('has-paper')
            return
          }
        }
      } else {
        renderer.setRenderTarget(state.targetMain)
        renderer.clear()
        if (state.current !== null) state.current.frame(now - state.startedAt)
        else renderer.render(state.fill.scene, state.fill.camera)
        source = state.targetMain.texture
      }

      /*
       * `state.current !== null` is load-bearing, not a null guard. The slide
       * effect marks the intro as running before the scene's chunk is
       * imported, and `startedAt` is only refreshed once the scene is built -
       * so between those two moments `introMs` is 0 against a stale start and
       * this fired on the very first frame of every slide. The text was up
       * through every intro the story has. A slide whose scene is null, or
       * whose scene failed to build, still shows its text: the build site
       * calls `onTextShow()` itself.
       */
      if (state.current !== null && !state.introDone && now - state.startedAt >= state.introMs) {
        state.introDone = true
        onTextShow()
        state.maskSoon()
      }

      finish.material.uniforms.uTex.value = source
      finish.material.uniforms.uGrainT.value = (now % 1000) / 1000
      renderer.setRenderTarget(null)
      renderer.render(finish.scene, finish.camera)
      state.frame = requestAnimationFrame(draw)
    }

    const still = (): void => {
      const state = gl.current
      if (state === null) return
      const { renderer, finish } = state
      renderer.setRenderTarget(state.targetMain)
      renderer.clear()
      if (state.current !== null) state.current.still()
      else renderer.render(state.fill.scene, state.fill.camera)
      finish.material.uniforms.uTex.value = state.targetMain.texture
      finish.material.uniforms.uGrainT.value = 0
      renderer.setRenderTarget(null)
      renderer.render(finish.scene, finish.camera)
    }

    /*
     * Under reduced motion the loop never starts. One still frame is drawn per
     * slide, a beat after the scene has had a chance to load - a scene that
     * arrives later redraws through the same path on the next slide change,
     * and `still()` costing one frame is the whole point of the mode.
     */
    const stillSoon = (): void => {
      const state = gl.current
      if (state === null) return
      if (state.stillFrame >= 0) cancelAnimationFrame(state.stillFrame)
      /*
       * Two frames, not one. React commits `showText` through its scheduler,
       * which posts a MessageChannel message - a macrotask that can land after
       * an animation frame, not before it. Measured: with a single frame the
       * reduced-motion figures did not move at all (projects' caption 1.23,
       * newprojects' headline 1.19, streak's 1.24, the same to two decimals as
       * with no wait), because the still still beat the commit. The gap between
       * two frames is where that macrotask runs.
       */
      state.stillFrame = requestAnimationFrame(() => {
        const live = gl.current
        if (live === null) return
        live.stillFrame = requestAnimationFrame(() => {
          const now = gl.current
          if (now === null) return
          now.stillFrame = -1
          still()
        })
      })
    }

    const live = gl.current
    if (live !== null) {
      live.still = still
      live.stillSoon = stillSoon
      live.reduced = reduced
    }
    if (reduced) {
      // A scene already loaded (stepping back onto a slide) has nothing to
      // wait for; one that is still arriving draws from the loader above.
      if (live?.current != null) stillSoon()
      return () => {
        const state = gl.current
        if (state !== null) {
          state.still = null
          state.stillSoon = null
          if (state.stillFrame >= 0) {
            cancelAnimationFrame(state.stillFrame)
            state.stillFrame = -1
          }
        }
      }
    }

    const onVisibility = (): void => {
      const state = gl.current
      if (state === null) return
      state.visible = !document.hidden
      if (state.visible && state.frame < 0) state.frame = requestAnimationFrame(draw)
    }
    document.addEventListener('visibilitychange', onVisibility)
    if (live !== null) {
      live.wake = () => {
        const state = gl.current
        if (state !== null && state.visible && state.frame < 0) {
          state.frame = requestAnimationFrame(draw)
        }
      }
      if (live.frame < 0) live.frame = requestAnimationFrame(draw)
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      const live = gl.current
      if (live !== null) {
        live.wake = null
        if (live.frame >= 0) {
          cancelAnimationFrame(live.frame)
          live.frame = -1
        }
      }
    }
  }, [reduced, slide, onTextShow])

  useImperativeHandle(
    ref,
    () => ({
      skipIntro: () => {
        const state = gl.current
        if (state === null || state.introDone) return
        state.skipAsked = true
        state.current?.skipIntro()
        state.introDone = true
        state.introMs = 0
        onTextShow()
        state.maskSoon()
      },
      introRunning: () => {
        const state = gl.current
        return state !== null && !state.introDone
      }
    }),
    [onTextShow]
  )

  // Declared with no children: the canvas is appended by the effect above, so
  // anything written here would be a sibling React does not know about.
  return <div className="wrapped__stage" ref={hostRef} aria-hidden="true" />
}

/** Re-exported so `Wrapped.tsx` can type its ref without importing three. */
export type { WrappedScene } from './scene'
