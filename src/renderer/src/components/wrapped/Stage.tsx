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
 * finish is a property of the story rather than of a scene: grain, vignette and
 * a soft glow, from `FINISH`. Mid-transition it is scene -> A, scene -> B,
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
import { FINISH, HAZE, HERO_GLOW } from './look'
import { loadScene, loadTransition } from './scene'
import type { ScenePalette, WrappedScene, WrappedTransition } from './scene'

/** Chromium's own cap on this machine would be 2; soft art shows no stair-steps. */
const MAX_PIXEL_RATIO = 1.5

export interface StageHandle {
  /** Jump to the end of the current scene's intro. */
  skipIntro(): void
  /** True while an intro is running, so a click can skip rather than advance. */
  introRunning(): boolean
}

export interface StageProps {
  slide: Slide
  /**
   * True when the move was Back, which plays the transition in reverse.
   *
   * There is no `previous` prop: the scene stepped away from is still alive in
   * the stage, so the transition's `from` is that scene's own next frame
   * rather than a rebuild of it from the slide it belonged to. Arriving with no
   * live scene behind you - the first slide of a run - is then simply the case
   * with nothing to transition from.
   */
  back: boolean
  rows: readonly SessionRow[]
  allRows: readonly SessionRow[]
  year: number
  palette: ScenePalette
  textBox: { left: number; top: number; right: number; bottom: number }
  /** The output slide's unit, which picks `output-<unitKey>` before `output`. */
  unitKey?: string
  reduced: boolean
  /** Called when the slide's text may appear: after the intro, or at once. */
  onTextShow: () => void
  ref?: React.Ref<StageHandle>
}

/**
 * The finish, as one fullscreen pass: bloom, chromatic aberration, motion blur,
 * haze, vignette and grain, in that order.
 *
 * All six are here rather than in the scenes, which is the house rule the look
 * rests on - a dozen art styles read as one piece because the last thing that
 * happens to every frame is the same thing. A scene that bloomed its own stars
 * would be brighter than the next one for no reason anybody could name.
 *
 * **It is still one pass.** A real bloom chain is two more targets and four
 * more passes; two octaves of taps in one shader (nine tight, eight wide) gets
 * the same light-in-air at a fifth of the cost, and over grain the difference
 * is not visible. Everything reads the same texture, so there is no copy.
 *
 * **Motion blur is the previous two frames, not a velocity buffer.** The host
 * draws into a ring of three targets, so the two it is not drawing into hold
 * the last two frames and are free to sample. Taken as a maximum so a trail
 * only adds light.
 *
 * shortcut: two frames of history is about 33 ms of smear at 60 fps - enough
 * for the fast camera moves this look is built on, not enough for a long
 * streak. A longer trail wants feedback on the finished image, which costs a
 * second fullscreen pass to blit it to the screen.
 *
 * `uGrainT` is frozen under reduced motion rather than the grain being dropped,
 * because grain is the texture every scene shares - a still frame without it
 * looks like a different piece.
 */
const FINISH_FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform sampler2D uPrev;
uniform sampler2D uPrev2;
uniform vec2 uTexel;
uniform float uGrain;
uniform float uGrainT;
uniform float uVignette;
uniform float uThreshold;
uniform float uGlow;
uniform float uWide;
uniform float uWideR;
uniform float uAberration;
uniform float uHaze;
uniform float uTrail;
uniform vec3 uHazeColour;

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 d = vUv - 0.5;
  float r2 = dot(d, d);

  /* Chromatic aberration: radial and quadratic, so the middle of the frame -
     where the type and the hero live - stays clean and only the edges fringe. */
  /* r2 is at most 0.5 at a corner, so the constant is what sets the split
     there: at this one a corner fringes by about three texels. Twelve read as
     rainbow speckle on every lit window rather than as a lens. */
  vec2 shift = d * r2 * uAberration * uTexel * 2.5;
  vec3 base = vec3(
    texture2D(uTex, vUv + shift).r,
    texture2D(uTex, vUv).g,
    texture2D(uTex, vUv - shift).b
  );

  // Motion blur: light left behind, never an average.
  if (uTrail > 0.0) {
    base = max(base, texture2D(uPrev, vUv).rgb * uTrail);
    base = max(base, texture2D(uPrev2, vUv).rgb * uTrail * 0.45);
  }

  // Bloom, two octaves off the same texture: a tight halo and a wide bed.
  vec3 near = vec3(0.0);
  for (int x = -1; x <= 1; x += 1) {
    for (int y = -1; y <= 1; y += 1) {
      vec3 s = texture2D(uTex, vUv + vec2(float(x), float(y)) * uTexel * 3.0).rgb;
      near += max(s - uThreshold, 0.0);
    }
  }
  vec3 wide = vec3(0.0);
  for (int i = 0; i < 8; i += 1) {
    float a = float(i) * 0.7853982;
    vec3 s = texture2D(uTex, vUv + vec2(cos(a), sin(a)) * uTexel * uWideR).rgb;
    wide += max(s - uThreshold, 0.0);
  }
  vec3 colour = base + near * (uGlow / 9.0) + wide * ((uGlow * uWide) / 8.0);

  /* Atmosphere: the blacks lift toward the gold thread, thickest in the middle
     of the frame and where the picture is already lit, so the hot light reads
     as lighting the air around it. Clamped, or the corners would lose light. */
  float lit = clamp(dot(colour, vec3(0.3, 0.6, 0.1)), 0.0, 1.0);
  colour += uHazeColour * uHaze * max(0.0, 1.0 - r2 * 1.6) * (0.3 + lit);

  // Vignette, measured from the centre on a square-corrected radius.
  colour *= 1.0 - uVignette * smoothstep(0.25, 0.78, r2 * 2.0);

  // Grain last, so it is not bloomed or darkened.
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

export default function Stage({
  slide,
  back,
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
    /**
     * The composited frame, as a ring of three.
     *
     * One would do for drawing; the finish pass needs the two frames before
     * this one for its motion blur, and a ring is the way to have them without
     * a copy - the two the host is not drawing into this frame still hold what
     * they were drawn with. Three rather than two so the older of the pair is a
     * real second frame back rather than this frame half-overwritten.
     */
    mains: WebGLRenderTarget[]
    mainAt: number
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
    /** When the transition began, or null outside one. */
    movingAt: number | null
    reverse: boolean
    introMs: number
    introDone: boolean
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
    reduced: boolean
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
    renderer.setClearColor(new Color(HAZE), 1)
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
      uGrain: { value: FINISH.grain },
      uGrainT: { value: 0 },
      uVignette: { value: FINISH.vignette },
      uThreshold: { value: FINISH.glow.threshold },
      uGlow: { value: FINISH.glow.strength },
      uWide: { value: FINISH.bloom.wide },
      uWideR: { value: FINISH.bloom.radius },
      uAberration: { value: FINISH.aberration },
      uHaze: { value: FINISH.haze },
      uHazeColour: { value: new Color(HERO_GLOW) },
      uPrev: { value: null },
      uPrev2: { value: null },
      uTrail: { value: 0 }
    })
    const fill = makePass(FILL_FRAG, { uColour: { value: new Color(HAZE) } })

    gl.current = {
      renderer,
      targetA: target(),
      targetB: target(),
      mains: [target(), target(), target()],
      mainAt: 0,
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
      movingAt: null,
      reverse: false,
      introMs: 0,
      introDone: true,
      frame: -1,
      visible: true,
      token: 0,
      still: null,
      reduced: false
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
      for (const t of [state.targetA, state.targetB, ...state.mains]) {
        t.setSize(Math.round(w * ratio), Math.round(h * ratio))
      }
      state.finish.material.uniforms.uTexel.value = [1 / w, 1 / h]
      state.current?.resize(w, h)
      state.outgoing?.resize(w, h)
      state.transition?.resize(w, h)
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
      state.current?.dispose()
      state.outgoing?.dispose()
      state.transition?.dispose()
      state.targetA.dispose()
      state.targetB.dispose()
      for (const t of state.mains) t.dispose()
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
      state.current = null
      state.transition?.dispose()
      state.transition = null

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
            textBox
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
      state.startedAt = performance.now()
      state.wake?.()
      state.introMs = reduced ? 0 : (state.current?.introMs ?? 0)
      state.introDone = state.introMs <= 0
      if (state.introDone) onTextShow()
      // Reduced motion draws its one frame here, the moment there is something
      // to draw, rather than hoping a timer lands after the chunk.
      if (reduced && state.current !== null) state.still?.()

      if (state.outgoing !== null && !reduced) {
        const factory = await loadTransition(module?.transitionIn)
        if (cancelled || gl.current !== state || state.token !== token) return
        if (factory !== null) {
          state.transition = factory({
            renderer: state.renderer,
            width: state.width,
            height: state.height,
            palette
          })
          state.movingAt = performance.now()
          state.reverse = back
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
          state.renderer.setRenderTarget(null)
          state.renderer.clear()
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
      state.mainAt = (state.mainAt + 1) % state.mains.length
      const main = state.mains[state.mainAt]
      const prev = state.mains[(state.mainAt + 2) % state.mains.length]
      const prev2 = state.mains[(state.mainAt + 1) % state.mains.length]
      let source: Texture

      if (state.transition !== null && state.movingAt !== null && state.outgoing !== null) {
        const progress = Math.min(1, (now - state.movingAt) / state.transition.durationMs)
        /* Reversed for Back: the same move, read the other way, so stepping
           back does not look like another step forward. */
        const [fromScene, toScene] = state.reverse
          ? [state.current, state.outgoing]
          : [state.outgoing, state.current]
        const [fromTarget, toTarget] = [state.targetA, state.targetB]
        renderer.setRenderTarget(fromTarget)
        renderer.clear()
        fromScene?.frame(now - state.startedAt)
        renderer.setRenderTarget(toTarget)
        renderer.clear()
        toScene?.frame(now - state.startedAt)
        renderer.setRenderTarget(main)
        renderer.clear()
        state.transition.frame(
          state.reverse ? 1 - progress : progress,
          fromTarget.texture,
          toTarget.texture
        )
        source = main.texture
        if (progress >= 1) {
          state.transition.dispose()
          state.transition = null
          state.outgoing?.dispose()
          state.outgoing = null
          state.movingAt = null
          if (state.current === null) {
            hostRef.current?.classList.remove('has-scene')
            return
          }
        }
      } else {
        renderer.setRenderTarget(main)
        renderer.clear()
        if (state.current !== null) state.current.frame(now - state.startedAt)
        else renderer.render(state.fill.scene, state.fill.camera)
        source = main.texture
      }

      if (!state.introDone && now - state.startedAt >= state.introMs) {
        state.introDone = true
        onTextShow()
      }

      finish.material.uniforms.uTex.value = source
      finish.material.uniforms.uPrev.value = prev.texture
      finish.material.uniforms.uPrev2.value = prev2.texture
      finish.material.uniforms.uTrail.value = FINISH.trail
      finish.material.uniforms.uGrainT.value = (now % 1000) / 1000
      renderer.setRenderTarget(null)
      renderer.render(finish.scene, finish.camera)
      state.frame = requestAnimationFrame(draw)
    }

    const still = (): void => {
      const state = gl.current
      if (state === null) return
      const { renderer, finish } = state
      const main = state.mains[state.mainAt]
      renderer.setRenderTarget(main)
      renderer.clear()
      if (state.current !== null) state.current.still()
      else renderer.render(state.fill.scene, state.fill.camera)
      finish.material.uniforms.uTex.value = main.texture
      /* No trail on a still: there is no previous frame, and the history
         targets hold whichever slide was drawn last. */
      finish.material.uniforms.uPrev.value = main.texture
      finish.material.uniforms.uPrev2.value = main.texture
      finish.material.uniforms.uTrail.value = 0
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
    const live = gl.current
    if (live !== null) {
      live.still = still
      live.reduced = reduced
    }
    if (reduced) {
      // A scene already loaded (stepping back onto a slide) has nothing to
      // wait for; one that is still arriving draws from the loader above.
      if (live?.current != null) still()
      return () => {
        if (gl.current !== null) gl.current.still = null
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
        state.current?.skipIntro()
        state.introDone = true
        state.introMs = 0
        onTextShow()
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
