/**
 * The office tower behind the `equivalent` slide: one window per eight-hour
 * workday. The slide's headline is `num1(hours / 8)`, so the tower lights
 * every whole workday and the last, unfinished one only as far as it got -
 * the windows add up to the headline rather than to a rounded copy of it.
 */
import { hoursOf } from '../insightKit'
import type { SessionRow } from '../analytics'

/** The working day the slide names in its detail ("at 8 h a day"). */
export const WORKDAY_HOURS = 8

export interface Windows {
  /** The headline's figure, unrounded. */
  workdays: number
  /** Windows fully lit; the last of them is the hero. */
  full: number
  /** How far the next window got, 0-1. */
  partial: number
}

export function workdayWindows(rows: readonly SessionRow[]): Windows {
  const workdays = hoursOf(rows) / WORKDAY_HOURS
  const full = Math.floor(workdays)
  return { workdays, full, partial: workdays - full }
}

/**
 * Floors and bays for a tower that holds `full + 1` windows with dark floors
 * above, so the lit block reads as a gauge filling rather than a full house.
 */
export function towerGrid(full: number, bays = 10): { bays: number; floors: number } {
  const litFloors = Math.ceil((full + 1) / bays)
  return { bays, floors: litFloors + Math.max(3, Math.ceil(litFloors * 0.35)) }
}
