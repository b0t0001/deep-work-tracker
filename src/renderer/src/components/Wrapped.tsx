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
 */
import { useCallback, useEffect, useState } from 'react'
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

  /*
   * Closing happens here, not inside a `setAt` updater.
   *
   * `setAt((n) => (n + 1 >= slides.length ? (onClose(), n) : n + 1))` reads as
   * the tidy way to put the decision beside the state, and it is a side effect
   * in a function React may call during the render phase - the fault recorded
   * against the panel drag in CLAUDE.md, where it cost a silently wrong write.
   */
  const advance = useCallback(() => {
    if (at + 1 >= slides.length) onClose()
    else setAt(at + 1)
  }, [at, slides.length, onClose])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const keys = ['ArrowRight', 'ArrowLeft', 'Escape', ' ']
      if (!keys.includes(event.key)) return
      event.preventDefault()
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowLeft') setAt((n) => Math.max(0, n - 1))
      else advance()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [advance, onClose])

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
          close button after it to stay clickable. */}
      <button type="button" className="wrapped__advance" onClick={advance} aria-label="Next">
        {/* Two shapes per slide, keyed so they are re-made and re-animated
            on each one. */}
        <span key={`${slide.id}-a`} className="wrapped__blob wrapped__blob--a" />
        <span key={`${slide.id}-b`} className="wrapped__blob wrapped__blob--b" />

        <div key={slide.id} className="wrapped__slide">
          <p className="wrapped__headline" style={{ color: tone.headline }}>
            {slide.headline}
          </p>
          <p className="wrapped__caption">{slide.caption}</p>
          {slide.rows && (
            <ul className="wrapped__rows">
              {slide.rows.map((row) => (
                <li key={row.label}>
                  <span className="wrapped__rowbar" style={{ width: `${row.share * 100}%` }} />
                  <span className="wrapped__rowlabel">{row.label}</span>
                  <span className="wrapped__rowvalue">{row.value}</span>
                </li>
              ))}
            </ul>
          )}
          {slide.detail && <p className="wrapped__detail">{slide.detail}</p>}
        </div>
      </button>

      <button type="button" className="wrapped__close" onClick={onClose}>
        Close
      </button>
      <span className="wrapped__count">
        {at + 1} / {slides.length}
      </span>
    </div>
  )
}
