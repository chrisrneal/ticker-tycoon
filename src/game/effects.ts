/**
 * Decisions about feedback effects, kept apart from React so they can be tested. Every motion
 * effect goes through `motionAllowed`; sound goes through `soundAllowed`.
 */

export const COUNT_UP_MS = 450

/** True when the player has asked the system for reduced motion. Safe where matchMedia is missing. */
export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** Floating numbers, flashes and count-ups only run when reduced motion is not requested. */
export function motionAllowed(reducedMotion: boolean): boolean {
  return !reducedMotion
}

/** Sound is opt-in: it plays only once the player has switched it on. */
export function soundAllowed(soundOn: boolean): boolean {
  return soundOn === true
}

/** The value to show part-way through a count-up. Jumps straight to `to` under reduced motion. */
export function countUpValue(from: number, to: number, elapsedMs: number, reducedMotion: boolean): number {
  if (!motionAllowed(reducedMotion) || elapsedMs >= COUNT_UP_MS) return to
  const t = Math.max(0, elapsedMs / COUNT_UP_MS)
  const eased = 1 - (1 - t) ** 3
  return from + (to - from) * eased
}

/** Text for a floating "+$" when cash comes in, or null when nothing should float. */
export function floatLabel(gain: number, format: (n: number) => string, reducedMotion: boolean): string | null {
  if (!motionAllowed(reducedMotion) || !(gain >= 0.01)) return null
  return `+${format(gain)}`
}
