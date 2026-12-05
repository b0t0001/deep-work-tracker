/**
 * Wrapped's palette: nine fixed colours, "palette C", and nothing else.
 *
 * *"Yes, fixed palette"* (12/03/2026). It is not the app's accent, so every
 * year's Wrapped is the same story and a scene's colours cannot move when the
 * user changes theme. Each slide picks a ground (night or paper) and one hue
 * for its headline; body text is `light` on night and `ink` on paper. Every
 * pairing is held to 4.5:1 by `scripts/wrapped-palette-check.ts`.
 *
 * Scenes read colours from here, never redeclare them. Tints, shades, mixes
 * and additive white-hot cores are fine; other hues are not.
 */
export const PALETTE = {
  night: '#0b0c10',
  paper: '#f3efe6',
  ink: '#16181c',
  light: '#f2f4f7',
  pink: '#ff3d8b',
  orange: '#ff8a1f',
  yellow: '#ffd23f',
  cyan: '#2ec5ff',
  cobalt: '#1f4fd1'
} as const

export type Ground = 'night' | 'paper'

export const SLIDE_LOOK: Record<string, { ground: Ground; headline: keyof typeof PALETTE }> = {
  hours: { ground: 'night', headline: 'yellow' },
  first: { ground: 'night', headline: 'pink' },
  projects: { ground: 'night', headline: 'cyan' },
  newprojects: { ground: 'night', headline: 'orange' },
  years: { ground: 'night', headline: 'cyan' },
  // night: a storm on paper is an ink storm and course owns that; cobalt on night is 2.88:1
  month: { ground: 'night', headline: 'yellow' },
  week: { ground: 'night', headline: 'cyan' },
  bigday: { ground: 'paper', headline: 'cobalt' },
  streak: { ground: 'night', headline: 'orange' },
  peak: { ground: 'night', headline: 'yellow' },
  output: { ground: 'night', headline: 'cyan' },
  course: { ground: 'paper', headline: 'ink' },
  timer: { ground: 'night', headline: 'yellow' },
  equivalent: { ground: 'night', headline: 'orange' },
  closing: { ground: 'night', headline: 'pink' }
}

/** The ground, headline and body-text hexes for a slide; unknown ids get night with yellow. */
export function slideLook(id: string): {
  ground: Ground
  background: string
  headline: string
  text: string
} {
  const look = SLIDE_LOOK[id] ?? { ground: 'night', headline: 'yellow' }
  return {
    ground: look.ground,
    background: PALETTE[look.ground],
    headline: PALETTE[look.headline],
    text: look.ground === 'night' ? PALETTE.light : PALETTE.ink
  }
}
