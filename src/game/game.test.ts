import { describe, expect, it } from 'vitest'
import {
  GENERATORS,
  IPO_THRESHOLD,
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
  type GameState,
} from './engine'
import { formatCompact, formatMoney } from './format'
import { deserialize, serialize } from './save'

const T0 = 1_700_000_000_000
const fresh = (): GameState => newGame(T0, 42)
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
    const s = must(buy(fresh(), 'NGP', 100))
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
    const s = fresh()
    s.cash = 1000
    const hired = must(hireGenerator(s, 'runner'))
    expect(hired.generators.runner).toBe(1)
    expect(hired.cash).toBe(900)
    expect(hireGenerator(fresh(), 'trader').ok).toBe(false)
  })
})

describe('offline progress', () => {
  it('caps simulated time at 8 hours', () => {
    const s = fresh()
    s.generators.runner = 1
    const { welcome, state } = resume(s, T0 + 24 * 3600 * 1000)
    expect(welcome?.capped).toBe(true)
    expect(welcome?.simulatedSeconds).toBe(MAX_OFFLINE_SECONDS)
    expect(welcome?.generatorIncome).toBeCloseTo(MAX_OFFLINE_SECONDS)
    expect(state.clock).toBe(T0 + 24 * 3600 * 1000)
  })

  it('skips the summary for short gaps', () => {
    expect(resume(fresh(), T0 + 5000).welcome).toBeNull()
  })
})

describe('prestige', () => {
  it('refuses to IPO below the threshold', () => {
    expect(ipo(fresh()).ok).toBe(false)
  })

  it('resets progress and stacks the multiplier', () => {
    let s = fresh()
    s.cash = IPO_THRESHOLD
    s.shares.MRT = 5
    s.generators.analyst = 4
    s = must(ipo(s))
    expect(s.cash).toBe(START_CASH)
    expect(s.shares.MRT).toBe(0)
    expect(s.generators).toEqual({ runner: 0, analyst: 0, trader: 0 })
    expect(s.ipos).toBe(1)
    expect(multiplier(s.ipos)).toBeCloseTo(1.1)
    s.generators.runner = 1
    expect(generatorIncome(s)).toBeCloseTo(1.1)
    s.cash = IPO_THRESHOLD
    expect(multiplier(must(ipo(s)).ipos)).toBeCloseTo(1.2)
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
