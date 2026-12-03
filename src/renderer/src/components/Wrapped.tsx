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
 * **Colour is three tones taken from the accent**, and the text colour of each
 * is computed rather than chosen: `onAccent` picks whichever of the app's
 * white and near-black reads on that fill, which is the rule in CLAUDE.md -
 * accent text on an accent tint is the red-on-red the user rejected. The
 * decorative shapes use `currentColor`, so they can never need a contrast
 * decision of their own.
 *
 * **The motion is all transform and opacity**, so it composites rather than
 * repainting: the drifting shapes are translated, the row bars are scaled, and
 * nothing animates a gradient's position or a filter. `prefers-reduced-motion`
 * turns off every piece of it, the counting headline included.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { complementAccent, onAccent } from '@shared/accents'
import type { Slide } from '@shared/wrapped'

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
  onClose
}: {
  slides: Slide[]
  accent: string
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
  const advance = useCallback(() => {
    if (at + 1 >= slides.length) onClose()
    else {
      setBack(false)
      setAt(at + 1)
    }
  }, [at, slides.length, onClose])

  const retreat = useCallback(() => {
    if (at === 0) return
    setBack(true)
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

  const complement = complementAccent(accent)
  /*
   * Three fills in rotation, each with the text colour that reads on it.
   *
   * The dark tone carries the accent on the **headline only**. Accent text at
   * caption and detail size on near-black is the case that fails: Ruby on
   * `--surface` is about 4:1, under the 4.5 small text needs, while the same
   * red at 184px is large text and clears its 3:1 easily. So the small type
   * there is the app's own white and the giant figure keeps the colour.
   */
  const tones: Array<{ background: string; color: string; headline?: string }> = [
    { background: accent, color: onAccent(accent) },
    { background: complement, color: onAccent(complement) },
    { background: '#14161a', color: '#f2f4f7', headline: accent }
  ]
  const slide = slides[Math.min(at, slides.length - 1)]
  const tone = tones[at % tones.length]
  const figure = useCountUp(slide.headline)
  const last = at + 1 >= slides.length

  return (
    <div
      className="wrapped"
      style={{ background: tone.background, color: tone.color }}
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
        {/* Three drifting shapes per slide, keyed so they are re-made and
            re-animated on each one. Radial gradients rather than solid
            circles, so the edge is soft without a blur filter to repaint. */}
        <span key={`${slide.id}-a`} className="wrapped__blob wrapped__blob--a" />
        <span key={`${slide.id}-b`} className="wrapped__blob wrapped__blob--b" />
        <span key={`${slide.id}-c`} className="wrapped__blob wrapped__blob--c" />
        <span className="wrapped__grain" />

        <div key={slide.id} className={`wrapped__slide${back ? ' is-back' : ''}`}>
          <p
            className={`wrapped__headline${slide.headline.length > 12 ? ' is-long' : ''}`}
            style={{ color: tone.headline }}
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
          {slide.detail && <p className="wrapped__detail">{slide.detail}</p>}
        </div>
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
