import { GENERATORS, MAX_HEADLINES, TICKERS, metricsOf, newGame, seedHistory, type GameState } from './engine'
import { MILESTONES } from './milestones'

export const SAVE_KEY = 'ticker-tycoon-save-v1'
/** v1 was the original release (and the #3 fixes). v2 adds staff tiers, milestones and the sound toggle. */
const VERSION = 2

export function serialize(state: GameState): string {
  return JSON.stringify({ version: VERSION, state })
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/**
 * Parses and validates a save, migrating v1 saves forward. Returns null for anything that is
 * not a usable save.
 */
export function deserialize(text: string, now: number): GameState | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const { version, state } = raw as { version?: unknown; state?: Record<string, unknown> }
  if ((version !== 1 && version !== VERSION) || typeof state !== 'object' || state === null) return null

  const base = newGame(now, 1)
  if (!isNum(state.cash) || state.cash < 0 || !isNum(state.ipos) || state.ipos < 0) return null
  if (!isNum(state.seed) || !isNum(state.elapsed) || !isNum(state.clock)) return null

  const prices = state.prices as Record<string, unknown> | undefined
  const shares = state.shares as Record<string, unknown> | undefined
  const history = state.history as Record<string, unknown> | undefined
  const gens = state.generators as Record<string, unknown> | undefined
  if (!prices || !shares || !history || !gens) return null

  for (const [i, t] of TICKERS.entries()) {
    const p = prices[t.symbol]
    const n = shares[t.symbol]
    const h = history[t.symbol]
    if (!isNum(p) || p <= 0 || !isNum(n) || n < 0 || !Array.isArray(h) || !h.every(isNum)) return null
    base.prices[t.symbol] = p
    base.shares[t.symbol] = n
    // Old or short histories are back-filled so sparklines draw straight away.
    base.history[t.symbol] = h.length >= 2 ? h : seedHistory(t, p, state.seed as number + i)
  }
  for (const g of GENERATORS) {
    const level = gens[g.id]
    // Staff tiers added after v1 are simply absent from old saves and start at level 0.
    if (level === undefined && version === 1) continue
    if (!isNum(level) || level < 0) return null
    base.generators[g.id] = level
  }

  base.cash = state.cash
  base.ipos = state.ipos
  base.seed = state.seed
  base.elapsed = state.elapsed
  base.clock = state.clock
  base.headlines = Array.isArray(state.headlines)
    ? state.headlines.filter((h): h is string => typeof h === 'string').slice(0, MAX_HEADLINES)
    : base.headlines
  base.events = Array.isArray(state.events)
    ? (state.events as GameState['events']).filter(
        (e) => e && isNum(e.bias) && isNum(e.secondsLeft) && (typeof e.symbol === 'string' || typeof e.sector === 'string'),
      )
    : []

  const known = new Set(MILESTONES.map((m) => m.id))
  if (Array.isArray(state.milestones)) {
    base.milestones = state.milestones.filter((id): id is string => typeof id === 'string' && known.has(id))
  } else {
    // Migrating: mark rungs the player has already reached as done, without paying them again.
    const m = metricsOf(base)
    base.milestones = MILESTONES.filter((d) => d.measure(m) >= d.target).map((d) => d.id)
  }
  base.soundOn = state.soundOn === true
  return base
}

export function loadSave(now: number): GameState | null {
  try {
    const text = localStorage.getItem(SAVE_KEY)
    return text ? deserialize(text, now) : null
  } catch {
    return null
  }
}

export function writeSave(state: GameState): void {
  try {
    localStorage.setItem(SAVE_KEY, serialize(state))
  } catch {
    // Storage may be full or blocked; the game keeps running.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY)
  } catch {
    // Nothing to clear.
  }
}
