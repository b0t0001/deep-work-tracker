/**
 * Wrapped's spectrum: a fixed run of vivid colours, one per slide.
 *
 * *"spotify wrapped is all sorts of colors... we SHOULD use a spectrum of
 * colors"*. The story used to take the app's accent and its complement and
 * alternate them, which made every year's Wrapped one of seven two-colour
 * schemes. A fixed spectrum is the same story for everybody, which is what
 * Spotify's is, and it is the only way a dozen scenes can each own a colour.
 *
 * **It is not the accent, deliberately.** The accent is the app; Wrapped is a
 * week in December. Tying the spectrum to the accent would also mean every
 * colour moving whenever the user changed theirs, so a scene's gold detail
 * could land on an orange ground.
 *
 * **The ground stays dark and the colour goes on the type and the field.**
 * Two approved designs disagreed here: the spectrum design calls for "a fixed
 * spectrum of vivid fills, one per slide", and the later every-slide design
 * puts a 3D scene behind every slide whose ground is `HAZE`, with the house
 * style's *"the spectrum is accent, never ground"*. A vivid fill is only ever
 * what shows before a scene loads, so building on it would mean every slide
 * changing character the moment its scene arrived - and a headline chosen to
 * read on hot pink is the wrong colour on near-black. So the slide's colour
 * lights the headline and the colour field behind it, and the ground is the
 * app's near-black, which every scene then deepens.
 *
 * `HERO_GOLD` in `look.ts` is reserved for the one element a slide's headline
 * is about, so nothing here sits in its hue: no colour below is between 40 and
 * 60 degrees.
 */
import { onAccent } from './accents'

/**
 * The run, in order. A slide takes the colour at its own index, so the story
 * walks the spectrum rather than cycling two hues; past the end it wraps,
 * which only happens if Wrapped ever grows past twelve slides.
 *
 * Chosen for hue spacing rather than for taste in isolation: consecutive
 * slides are at least 40 degrees apart, so no two in a row read as the same
 * colour, and none sits in gold's band.
 */
export const SPECTRUM = [
  '#ff2e88', // hot pink
  '#19d3ff', // cyan
  '#b5ff1f', // lime
  '#9b5cff', // violet
  '#ff7a1f', // orange
  '#00e5a0', // spring green
  '#ff4d6d', // coral
  '#5b8cff', // periwinkle
  '#d9ff3d', // acid yellow-green
  '#c026d3', // magenta
  '#2ee6c8', // turquoise
  '#ff9f1c' // amber
] as const

/** The app's own near-black, which a scene's `HAZE` deepens. */
export const GROUND = '#14161a'

export interface SlideColours {
  /** The slide's own colour: its headline, and the field behind it. */
  lead: string
  /** The next slide's colour, which the field carries behind the lead. */
  trail: string
  /** The ground. */
  background: string
  /** Body text on the ground. */
  text: string
  /** Text drawn **on** `lead` as a solid fill, for anything a scene fills. */
  onLead: string
}

/** The colours for the slide at `index`. */
export function slideColours(index: number): SlideColours {
  const lead = SPECTRUM[index % SPECTRUM.length]
  return {
    lead,
    trail: SPECTRUM[(index + 1) % SPECTRUM.length],
    background: GROUND,
    text: '#f2f4f7',
    onLead: onAccent(lead)
  }
}
