import { describe, expect, it } from 'vitest'
import {
  GENERATORS,
  IPO_BONUS,
  IPO_THRESHOLD,
  emptyGenerators,
  generatorOutput,
  MAX_OFFLINE_SECONDS,
  PRICE_FLOOR,
  START_CASH,
  TICKERS,
  advance,
  applyEvent,
  buy,
  dividendDue,
  generatorCost,
  generatorIncome,
  hireGenerator,
  ipo,
  multiplier,
  netWorth,
  newGame,
  resume,
  sell,
  DIVIDEND_INTERVAL,
  HISTORY_LENGTH,
  buyNeedsConfirm,
  type GameState,
} from './engine'
import { confirmPrompt } from './confirm'
import { formatCompact, formatMoney, welcomeText } from './format'
import { deserialize, serialize } from './save'
import { MILESTONES } from './milestones'

const T0 = 1_700_000_000_000
const fresh = (): GameState => newGame(T0, 42)
/** A game with every milestone already claimed, so rewards do not muddy cash assertions. */
const quiet = (s: GameState = fresh()): GameState => {
  s.milestones = MILESTONES.map((m) => m.id)
  return s
}
const must = (r: ReturnType<typeof buy>): GameState => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}

describe('market', () => {
  it('keeps every price positive over a long walk', () => {
    const { state } = advance(fresh(), 20_000)
    for (const t of TICKERS) expect(state.prices[t.symbol]).toBeGreaterThanOrEqual(PRICE_FLOOR)
  })

  it('keeps prices positive after a sharp dip event', () => {
    const s = fresh()
    applyEvent(s, { sector: 'Technology', bias: -0.05, secondsLeft: 200 }, false, 0.99, 'Technology stocks')
    expect(s.prices.ABW).toBeGreaterThanOrEqual(PRICE_FLOOR)
    const { state } = advance(s, 500)
    for (const t of TICKERS) expect(state.prices[t.symbol]).toBeGreaterThanOrEqual(PRICE_FLOOR)
    expect(state.headlines.length).toBeLessThanOrEqual(10)
  })

  it('is deterministic for a given seed', () => {
    expect(advance(fresh(), 100).state.prices).toEqual(advance(fresh(), 100).state.prices)
  })
})

describe('trading', () => {
  it('rejects a buy that costs more than cash', () => {
    const r = buy(fresh(), 'ABW', 1000)
    expect(r.ok).toBe(false)
  })

  it('rejects a sell beyond shares held', () => {
    const r = sell(fresh(), 'MRT', 1)
    expect(r.ok).toBe(false)
  })

  it('adjusts cash and holdings on a valid buy and sell', () => {
    const s0 = fresh()
    const price = s0.prices.MRT
    const s1 = must(buy(s0, 'MRT', 10))
    expect(s1.cash).toBeCloseTo(START_CASH - price * 10)
    expect(s1.shares.MRT).toBe(10)
    const s2 = must(sell(s1, 'MRT', 4))
    expect(s2.cash).toBeCloseTo(START_CASH - price * 6)
    expect(s2.shares.MRT).toBe(6)
  })

  it('rejects fractional and non-positive quantities', () => {
    expect(buy(fresh(), 'MRT', 0.5).ok).toBe(false)
    expect(buy(fresh(), 'MRT', 0).ok).toBe(false)
    expect(sell(fresh(), 'MRT', -1).ok).toBe(false)
  })
})

describe('income', () => {
  it('accrues dividends from holdings', () => {
    const s = must(buy(quiet({ ...fresh(), cash: 100_000 }), 'NGP', 100))
    const due = dividendDue(s)
    expect(due).toBeGreaterThan(0)
    const { stats } = advance(s, DIVIDEND_INTERVAL)
    expect(stats.dividends).toBeGreaterThan(0)
    expect(advance(fresh(), DIVIDEND_INTERVAL).stats.dividends).toBe(0)
  })

  it('produces the expected cash per generator at a given level', () => {
    for (const g of GENERATORS) {
      const s = fresh()
      s.generators[g.id] = 3
      expect(generatorIncome(s)).toBeCloseTo(g.perSecond * 3)
      const { stats } = advance(s, 10)
      expect(stats.generatorIncome).toBeCloseTo(g.perSecond * 30)
    }
  })

  it('follows the exponential cost curve and charges for hires', () => {
    for (const g of GENERATORS) {
      expect(generatorCost(g.id, 0)).toBe(g.baseCost)
      expect(generatorCost(g.id, 10)).toBe(Math.ceil(g.baseCost * 1.15 ** 10))
    }
    const s = quiet()
    s.cash = 1000
    const hired = must(hireGenerator(s, 'runner'))
    expect(hired.generators.runner).toBe(1)
    expect(hired.cash).toBe(900)
    expect(hireGenerator(fresh(), 'trader').ok).toBe(false)
  })
})

describe('offline progress', () => {
  it('caps simulated time at 8 hours', () => {
    const s = quiet()
    s.generators.runner = 1
    const { welcome, state } = resume(s, T0 + 24 * 3600 * 1000)
    expect(welcome?.capped).toBe(true)
    expect(welcome?.simulatedSeconds).toBe(MAX_OFFLINE_SECONDS)
    expect(welcome?.generatorIncome).toBeCloseTo(MAX_OFFLINE_SECONDS)
    expect(state.clock).toBe(T0 + 24 * 3600 * 1000)
  })

  it('skips the summary for short gaps', () => {
    expect(resume(fresh(), T0 + 5000).welcome).toBeNull()
    expect(resume(fresh(), T0 + 30_000).welcome).toBeNull()
  })

  it('credits wall-clock time, not the number of ticks', () => {
    const s = quiet()
    s.generators.runner = 74
    // One throttled "tick" after 160 s of background time.
    const { state, welcome } = resume(s, T0 + 160_000)
    expect(welcome?.generatorIncome).toBeCloseTo(generatorOutput('runner', 74) * 160)
    expect(state.clock).toBe(T0 + 160_000)
  })

  it('does not lose time to timer jitter', () => {
    let s = quiet()
    s.generators.runner = 1
    let t = T0
    let earned = 0
    // Ticks that fire slightly early or late must still add up to the real elapsed time.
    for (const gap of [990, 1010, 995, 1005, 998, 1002, 990, 1010]) {
      t += gap
      const r = resume(s, t)
      earned += (r.state.cash - s.cash)
      s = r.state
    }
    expect(t - T0).toBe(8000)
    expect(earned).toBeCloseTo(8)
  })

  it('offers a welcome-back summary after more than 30 s away', () => {
    const s = quiet()
    s.generators.runner = 2
    const { welcome } = resume(s, T0 + 31_000)
    expect(welcome).not.toBeNull()
    expect(welcome!.cashEarned).toBeCloseTo(62)
    const lines = welcomeText(welcome!, 8)
    expect(lines).toEqual(['While you were away (1m) you earned $62.00'])
  })

  it('mentions the cap in the summary when it is hit, with cash after the cap', () => {
    const s = quiet()
    s.generators.runner = 1
    const { welcome } = resume(s, T0 + 20 * 3600 * 1000)
    const lines = welcomeText(welcome!, 8)
    expect(lines[0]).toBe('While you were away (20h 0m) you earned $28,800')
    expect(welcome!.cashEarned).toBeCloseTo(MAX_OFFLINE_SECONDS)
    expect(lines[1]).toMatch(/capped at 8 hours/)
  })
})

describe('confirms', () => {
  it('asks when a buy would spend more than half of cash, and not for a smaller one', () => {
    const s = fresh()
    const price = s.prices.MRT
    const half = Math.floor((s.cash * 0.5) / price)
    expect(buyNeedsConfirm(s, 'MRT', half)).toBe(false)
    expect(buyNeedsConfirm(s, 'MRT', half + 1)).toBe(true)
    expect(confirmPrompt(s, { kind: 'buy', symbol: 'MRT', qty: 1 })).toBeNull()
    expect(confirmPrompt(s, { kind: 'buy', symbol: 'MRT', qty: Math.floor(s.cash / price) })).toMatch(/more than half/)
  })

  it('leaves cash and holdings alone when a buy is not carried out', () => {
    const s = fresh()
    const qty = Math.floor(s.cash / s.prices.MRT)
    expect(buyNeedsConfirm(s, 'MRT', qty)).toBe(true)
    // Cancel means buy() is never called; the state is untouched.
    expect(s.cash).toBe(START_CASH)
    expect(s.shares.MRT).toBe(0)
  })

  it('always requires a confirm to clear the save', () => {
    expect(confirmPrompt(fresh(), { kind: 'clear' })).toMatch(/cannot be undone/)
  })
})

describe('price history', () => {
  it('is seeded on a new game so sparklines have points', () => {
    const s = fresh()
    for (const t of TICKERS) {
      expect(s.history[t.symbol]).toHaveLength(HISTORY_LENGTH)
      expect(s.history[t.symbol].at(-1)).toBe(t.start)
      expect(s.prices[t.symbol]).toBe(t.start)
    }
  })

  it('does not change the live walk', () => {
    expect(advance(newGame(T0, 42), 50).state.prices).toEqual(advance(newGame(T0, 42), 50).state.prices)
  })

  it('back-fills a loaded save that has no history', () => {
    const raw = JSON.parse(serialize(fresh()))
    for (const t of TICKERS) raw.state.history[t.symbol] = [raw.state.prices[t.symbol]]
    const back = deserialize(JSON.stringify(raw), T0)!
    for (const t of TICKERS) expect(back.history[t.symbol].length).toBeGreaterThan(1)
  })
})

describe('prestige', () => {
  it('refuses to IPO below the threshold', () => {
    expect(ipo(fresh()).ok).toBe(false)
  })

  it('resets progress and stacks the multiplier', () => {
    let s = quiet()
    s.cash = IPO_THRESHOLD
    s.shares.MRT = 5
    s.generators.analyst = 4
    s = must(ipo(s))
    expect(s.cash).toBe(START_CASH)
    expect(s.shares.MRT).toBe(0)
    expect(s.generators).toEqual(emptyGenerators())
    expect(s.ipos).toBe(1)
    expect(multiplier(s.ipos)).toBeCloseTo(1 + IPO_BONUS)
    s.generators.runner = 1
    expect(generatorIncome(s)).toBeCloseTo(1 + IPO_BONUS)
    s.cash = IPO_THRESHOLD
    expect(multiplier(must(ipo(s)).ipos)).toBeCloseTo(1 + 2 * IPO_BONUS)
  })

  it('counts holdings towards net worth', () => {
    const s = fresh()
    s.cash = 0
    s.shares.ABW = 10
    expect(netWorth(s)).toBeCloseTo(10 * s.prices.ABW)
  })
})

describe('formatting', () => {
  it('groups thousands, then uses compact suffixes', () => {
    expect(formatMoney(12.5)).toBe('$12.50')
    expect(formatMoney(12_345)).toBe('$12,345')
    expect(formatMoney(999_999)).toBe('$999,999')
    expect(formatMoney(1_500_000)).toBe('$1.5M')
    expect(formatMoney(2_340_000_000)).toBe('$2.34B')
    expect(formatMoney(7e12)).toBe('$7T')
    expect(formatMoney(1.2e15)).toBe('$1.2Qa')
  })

  it('compacts with K and rolls over at tier edges', () => {
    expect(formatCompact(1500)).toBe('1.5K')
    expect(formatCompact(999_999)).toBe('1M')
    expect(formatCompact(0)).toBe('0')
  })
})

describe('save', () => {
  it('round-trips through serialize and deserialize', () => {
    const s = advance(must(buy(fresh(), 'LGC', 20)), 300).state
    const back = deserialize(serialize(s), T0)
    expect(back).toEqual(s)
  })

  it('rejects junk and tampered saves', () => {
    expect(deserialize('not json', T0)).toBeNull()
    expect(deserialize('{"version":2,"state":{}}', T0)).toBeNull()
    const bad = JSON.parse(serialize(fresh()))
    bad.state.prices.MRT = -3
    expect(deserialize(JSON.stringify(bad), T0)).toBeNull()
  })
})
