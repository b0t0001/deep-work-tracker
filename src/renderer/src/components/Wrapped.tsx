/**
 * The year in review, as a stack of full-bleed slides.
 *
 * *"add a 'spotify wrapped' thing that gives a fun breakdown of my working
 * stats for this year ... it should look super cool too, kinda like how
 * spotify wrapped looks like"*.
 *
 * Every figure comes from `shared/wrapped.ts`; this file only draws them. It
 * is an overlay inside the dashboard rather than a window of its own - a
 * second window would need a route, a size, an accent of its own and a way
 * back, and none of that is what was asked for.
 *
 * **Every slide is near-black carrying a vivid colour field**, which is the
 * grammar of the thing the user pointed at (ohnepixel's Wrapped walk-through,
 * frame-stepped at 1:02, 2:15, 3:45 and 5:00). Spotify does not tint its type
 * against a coloured page: it goes loud with colour at the edges, carves a
 * dark plate out of the middle, and puts bright accent type on that. Three
 * things follow, and the third is why this replaced a rotation of three solid
 * fills:
 *
 * - **The field can be as loud as it likes**, because no text sits on it.
 * - **The headline takes the slide's own hue**, alternating accent and its
 *   complement, which at display size clears the 3:1 large text needs on all
 *   seven accents (`accents-check`); the caption and detail stay the app's
 *   white at 16:1, since the accent at caption size does not.
 * - **The red-on-red case cannot arise.** A solid-accent slide had to compute
 *   its text colour with `onAccent` and keep every decorative shape faint
 *   enough to read through. On one dark plate that whole class is gone.
 *
 * **The motion is all transform and opacity**, so it composites rather than
 * repainting: the drifting shapes are translated, the row bars are scaled, and
 * nothing animates a gradient's position or a filter. `prefers-reduced-motion`
 * turns off every piece of it, the counting headline included.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionRow } from '@shared/analytics'
import { GROUND, slideColours, SPECTRUM } from '@shared/wrappedPalette'
import type { Slide } from '@shared/wrapped'
import { SlideChartView } from './WrappedCharts'
import type { StageHandle } from './wrapped/Stage'

/*
 * The 3D stage: one WebGL renderer for the whole story, with the scene behind
 * each slide loaded by file name (`components/wrapped/scene.ts`). Lazy, and in
 * the same chunk as the constellation, so three.js stays out of every window
 * but this tab.
 *
 * **A slide with no scene module draws nothing** and keeps the flat fill
 * below, which is what makes the stage safe to add before the scenes exist.
 */
const Stage = lazy(() => import('./wrapped/Stage'))

/**
 * Where the slide's text sits, as fractions of the window, so a scene can keep
 * its busiest part out from under it. Measured off the CSS: the type block is
 * left-aligned inside the advance button's padding and vertically centred, and
 * the widest headline runs to a little past half the width.
 *
 * It is a constant rather than a measurement of the live elements: a scene asks
 * for it once, at build time, and a box that moved as the headline's length
 * changed would have scenes rearranging between slides.
 */
const TEXT_BOX = { left: 0.04, top: 0.28, right: 0.66, bottom: 0.76 } as const

/*
 * The opening slide's sky is the **real** Constellation, not a second scene.
 *
 * Same lazy chunk the Analytics panel loads, so Wrapped adds no bundle of its
 * own, and the geometry, colours and projection cannot drift from the panel's
 * - which they would the moment there were two scenes to keep in step.
 *
 * Every piece of chrome it carries is hidden in CSS and the whole wrapper is
 * `pointer-events: none`, rather than a `backdrop` flag threaded through
 * 2,300 lines: with no pointer events there is no hover, no wheel, no drag and
 * no legend to click, so the behaviour follows from one declaration instead of
 * ten conditionals in the file this project has lost three builds to.
 */
const Constellation = lazy(() => import('./Constellation'))

/** The banner at the top of Analytics. December only - see `wrappedYear`. */
export function WrappedCard({
  year,
  onOpen
}: {
  year: number
  onOpen: () => void
}): React.JSX.Element {
  return (
    <button type="button" className="wrapped-card" onClick={onOpen}>
      <span className="wrapped-card__kicker">Your {year}</span>
      <span className="wrapped-card__title">Wrapped</span>
      <span className="wrapped-card__go">See your year &rarr;</span>
    </button>
  )
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The headline counting up to its figure - the one Wrapped move everybody
 * recognises.
 *
 * Only a headline that **starts with a number and holds no slash** counts:
 * `1,007 h` and `125.9` do, `MATH 1410`, `+34%` and `12/25` do not. A
 * percentage counting up reads as a figure still being computed, and a date
 * counting up reads as a different date every frame.
 *
 * The decimals and the suffix are taken from the text itself, so the last
 * frame is exactly the string the builder produced rather than a
 * re-formatting of it that could round differently.
 *
 * **The tween is keyed on the headline and only ever written from inside the
 * frame callback.** Resetting to zero in the effect body is the obvious way to
 * write this and it is a synchronous `setState` in an effect, which cascades a
 * render - so instead a tween belonging to another headline simply does not
 * apply, and the value falls back to the figure itself. That also makes
 * `prefers-reduced-motion` the case where this hook does nothing at all.
 *
 * The one frame between the slide mounting and the first tick therefore shows
 * the final figure, which is invisible: `wrapped-rise` starts the headline at
 * zero opacity, so the count has begun before there is anything to see.
 */
function useCountUp(headline: string, duration = 850): string {
  const match = headline.includes('/') ? null : /^(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(headline)
  const target = match === null ? null : Number(match[1].replace(/,/g, ''))
  const decimals = match === null ? 0 : (match[1].split('.')[1] ?? '').length
  const [tween, setTween] = useState<{ key: string; value: number } | null>(null)
  const shown = tween !== null && tween.key === headline ? tween.value : target

  useEffect(() => {
    if (target === null || reducedMotion()) return
    let frame = 0
    const started = performance.now()
    const tick = (now: number): void => {
      const t = Math.min(1, (now - started) / duration)
      // Ease out cubic, so the number lands rather than stopping dead.
      setTween({ key: headline, value: target * (1 - Math.pow(1 - t, 3)) })
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [headline, target, duration])

  if (match === null || shown === null) return headline
  const figure = shown.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })
  return `${figure}${match[2]}`
}

export function WrappedStory({
  slides,
  accent,
  year,
  sessionRows,
  clock,
  hiddenProjects,
  onClose
}: {
  slides: Slide[]
  accent: string
  /** The year the story is about, for the scenes that say so. */
  year: number
  /** The payload arrays the sky is built from - see `Constellation` above. */
  sessionRows: SessionRow[]
  clock: number[]
  hiddenProjects: string | null
  onClose: () => void
}): React.JSX.Element {
  const [at, setAt] = useState(0)
  /* Focus moves into the story when it opens and back to whatever opened it
     when it closes, as any full-screen view does. Left on the card behind,
     the arrow keys turned on that card's focus ring. */
  const stage = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    stage.current?.focus({ preventScroll: true })
    return () => opener?.focus({ preventScroll: true })
  }, [])
  /* Which way the last move went, so a slide arrives from the side it came
     from. Without it, stepping back still slid upward and read as forward. */
  const [back, setBack] = useState(false)

  /*
   * Moving happens here, not inside a `setAt` updater.
   *
   * `setAt((n) => (n + 1 >= slides.length ? (onClose(), n) : n + 1))` reads as
   * the tidy way to put the decision beside the state, and it is a side effect
   * in a function React may call during the render phase - the fault recorded
   * against the panel drag in CLAUDE.md, where it cost a silently wrong write.
   */
  /*
   * The scene's intro, and the text waiting for it.
   *
   * A scene may open with a shot of its own - the fireworks' drone flight is
   * the case this exists for - and the headline has to wait for it, or the
   * figure is on screen before the picture it belongs to. The stage owns the
   * clock, because it is the thing drawing the frames, and says when the text
   * may appear; a slide with no scene, or reduced motion, says so at once.
   *
   * `showText` is written only from the stage's callback, which is why that
   * callback has to be stable: it is a dependency of the frame loop, and a new
   * identity each render would tear the loop down and start it again.
   */
  const [showText, setShowText] = useState(true)
  const onTextShow = useCallback(() => setShowText(true), [])
  const view = useRef<StageHandle>(null)

  const advance = useCallback(() => {
    /* During an intro, Next skips it rather than stepping past the slide:
       nobody means "I have read that" about a headline not yet on screen. */
    if (view.current?.introRunning() === true) {
      view.current.skipIntro()
      return
    }
    if (at + 1 >= slides.length) onClose()
    else {
      setBack(false)
      setShowText(false)
      setAt(at + 1)
    }
  }, [at, slides.length, onClose])

  const retreat = useCallback(() => {
    if (view.current?.introRunning() === true) {
      view.current.skipIntro()
      return
    }
    if (at === 0) return
    setBack(true)
    setShowText(false)
    setAt(at - 1)
  }, [at])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const keys = ['ArrowRight', 'ArrowLeft', 'Escape', ' ']
      if (!keys.includes(event.key)) return
      event.preventDefault()
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowLeft') retreat()
      else advance()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [advance, retreat, onClose])

  const slide = slides[Math.min(at, slides.length - 1)]
  /* The slide's own colour out of the spectrum, and the next one behind it -
     see `shared/wrappedPalette.ts` for why the ground stays dark. */
  const { lead, trail, text } = slideColours(at)
  const reduced = reducedMotion()
  /* The year's own sessions, for a scene that draws them. The whole history
     goes through as `allRows` for anything that needs what came before. */
  const yearRows = useMemo(
    () => sessionRows.filter((row) => row.date.startsWith(`${year}-`)),
    [sessionRows, year]
  )
  const figure = useCountUp(slide.headline)
  const last = at + 1 >= slides.length

  return (
    <div
      className={`wrapped${at === 0 ? ' has-sky' : ''}`}
      style={{ '--w-lead': lead, '--w-trail': trail, color: text } as React.CSSProperties}
      role="dialog"
      aria-label="Your year in review"
    >
      <div className="wrapped__bars">
        {slides.map((one, i) => (
          <span key={one.id} className={`wrapped__bar${i <= at ? ' is-done' : ''}`} />
        ))}
      </div>

      {/* Declared before the slide so a click anywhere advances, with the
          footer and close button after it to stay clickable. */}
      <button
        ref={stage}
        type="button"
        className="wrapped__advance"
        onClick={advance}
        aria-label="Next"
      >
        {/*
         * The colour field: arcs radiating outward from beyond the top edge,
         * which is the motion measured in the reference - rings emitted from
         * a source and expanding, not shapes drifting about. Three of them on
         * one cycle at a third-phase each, so one is always arriving as
         * another leaves.
         *
         * Then the plate the type sits on, then the grain over everything.
         * Declared in that order and before the content, which has to be
         * last for the drag-region rule.
         */}
        {/*
         * The sky, on the opening slide only. Mounting it per slide is also
         * how the context is released: leaving slide one unmounts the panel,
         * whose own cleanup calls `forceContextLoss`.
         */}
        {at === 0 && (
          <span className="wrapped__sky">
            <Suspense fallback={null}>
              <Constellation
                sessionRows={sessionRows}
                clock={clock}
                from={null}
                to={null}
                accent={accent}
                control={null}
                hiddenProjects={hiddenProjects}
                backdrop
              />
            </Suspense>
          </span>
        )}
        {/*
         * The 3D stage, first so every other layer sits over it. It fills the
         * slide and takes no pointer events, so the click-to-advance surface
         * above is unaffected.
         */}
        <Suspense fallback={null}>
          <Stage
            ref={view}
            slide={slide}
            back={back}
            rows={yearRows}
            allRows={sessionRows}
            year={year}
            unitKey={slide.unitKey}
            palette={{ background: GROUND, headline: lead, text, spectrum: SPECTRUM }}
            textBox={TEXT_BOX}
            reduced={reduced}
            onTextShow={onTextShow}
          />
        </Suspense>
        <span className="wrapped__arc wrapped__arc--a" />
        <span className="wrapped__arc wrapped__arc--b" />
        <span className="wrapped__arc wrapped__arc--c" />
        <span className="wrapped__wash" />
        <span className="wrapped__plate" />
        <span className="wrapped__grain" />

        {/*
         * The text, held back while a scene's intro runs. It is *not rendered*
         * rather than hidden, so its entrance animations play when it arrives
         * - hiding it would spend the whole rise behind an opacity of zero and
         * the figure would appear already settled.
         */}
        {showText && (
          <div key={slide.id} className={`wrapped__slide${back ? ' is-back' : ''}`}>
            <p
              className={`wrapped__headline${slide.headline.length > 12 ? ' is-long' : ''}`}
              style={{ color: lead }}
            >
              {figure}
            </p>
            <p className="wrapped__caption">{slide.caption}</p>
            {slide.rows && (
              <ul className="wrapped__rows">
                {slide.rows.map((row, i) => (
                  <li key={row.label} style={{ animationDelay: `${260 + i * 70}ms` }}>
                    <span
                      className="wrapped__rowbar"
                      style={{ width: `${row.share * 100}%`, animationDelay: `${300 + i * 70}ms` }}
                    />
                    <span className="wrapped__rowlabel">{row.label}</span>
                    <span className="wrapped__rowvalue">{row.value}</span>
                  </li>
                ))}
              </ul>
            )}
            {slide.chart && (
              <div className="wrapped__chart">
                <SlideChartView chart={slide.chart} lead={lead} />
              </div>
            )}
            {slide.detail && <p className="wrapped__detail">{slide.detail}</p>}
          </div>
        )}
      </button>

      <div className="wrapped__foot">
        <button
          type="button"
          className="wrapped__step"
          onClick={retreat}
          disabled={at === 0}
          aria-label="Previous"
        >
          &lsaquo; Back
        </button>
        <span className="wrapped__count">
          {at + 1} / {slides.length}
        </span>
        <button type="button" className="wrapped__step" onClick={advance}>
          {last ? 'Finish' : 'Next'} &rsaquo;
        </button>
      </div>

      <button type="button" className="wrapped__close" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
