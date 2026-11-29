import { describe, expect, it } from 'vitest'
import {
  DIVIDEND_INTERVAL,
  GENERATORS,
  IPO_BONUS,
  IPO_THRESHOLD,
  LEVEL_BONUS_AT,
  MAX_OFFLINE_SECONDS,
  PRICE_FLOOR,
  START_CASH,
  TICKERS,
  advance,
  applyEvent,
  buy,
  canIpo,
  dividendDue,
  generatorIncome,
  generatorOutput,
  hireGenerator,
  levelMultiplier,
  metricsOf,
  multiplier,
  newGame,
  resume,
  sell,
  settleMilestones,
  type GameState,
} from './engine'
import { COUNT_UP_MS, countUpValue, floatLabel, motionAllowed, soundAllowed } from './effects'
import { MILESTONES, milestoneProgress, nextMilestone } from './milestones'
import { deserialize, serialize } from './save'

const T0 = 1_700_000_000_000
const fresh = (): GameState => newGame(T0, 7)
const must = (r: ReturnType<typeof buy>): GameState => {
  if (!r.ok) throw new Error(r.error)
  return r.state
}
const rich = (cash = 1_000_000): GameState => ({ ...fresh(), cash, milestones: MILESTONES.map((m) => m.id) })

describe('stocks that matter', () => {
  it('scales dividends with holdings', () => {
    const small = must(buy(rich(), 'NGP', 100))
    const big = must(buy(rich(), 'NGP', 300))
    expect(dividendDue(big)).toBeCloseTo(3 * dividendDue(small))
    const payout = advance(big, DIVIDEND_INTERVAL).stats.dividends
    const base = advance(small, DIVIDEND_INTERVAL).stats.dividends
    expect(payout).toBeGreaterThan(base * 2)
    expect(advance(rich(), DIVIDEND_INTERVAL).stats.dividends).toBe(0)
  })

  it('moves only the ticker a news event names, and says so in the headline', () => {
    const s = rich()
    const before = { ...s.prices }
    applyEvent(s, { symbol: 'CCM', bias: 0.002, secondsLeft: 30 }, true, 0.1, 'Cobalt Crown Mining')
    expect(s.prices.CCM).toBeCloseTo(before.CCM * 1.1)
    for (const t of TICKERS) if (t.symbol !== 'CCM') expect(s.prices[t.symbol]).toBe(before[t.symbol])
    expect(s.headlines[0]).toContain('CCM')
    expect(s.headlines[0]).toContain('+10%')
  })

  it('only spawns events aimed at a single ticker', () => {
    let s = rich()
    let seen = 0
    for (let i = 0; i < 40; i++) {
      s = advance(s, 60).state
      for (const e of s.events) {
        seen += 1
        expect(typeof e.symbol).toBe('string')
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('pays off when you buy before good news and sell after', () => {
    let s = must(buy(rich(10_000), 'ABW', 10))
    const spent = 10_000 - s.cash
    applyEvent(s, { symbol: 'ABW', bias: 0, secondsLeft: 1 }, true, 0.12, 'Aurora Bitworks')
    s = must(sell(s, 'ABW', 10))
    expect(s.cash - 10_000 + spent).toBeGreaterThan(spent * 1.1)
  })

  it('moves prices enough to notice, and still keeps them positive', () => {
    const moves: number[] = []
    let s = rich()
    for (let i = 0; i < 20; i++) {
      const prev = { ...s.prices }
      s = advance(s, 30).state
      for (const t of TICKERS) moves.push(Math.abs(s.prices[t.symbol] / prev[t.symbol] - 1))
    }
    const typical = moves.sort((a, b) => a - b)[Math.floor(moves.length / 2)]
    expect(typical).toBeGreaterThan(0.02)
    for (const t of TICKERS) expect(s.prices[t.symbol]).toBeGreaterThanOrEqual(PRICE_FLOOR)
    const wild = advance({ ...rich(), events: [{ symbol: 'ABW', bias: -0.08, secondsLeft: 5000 }] }, 3000).state
    for (const t of TICKERS) expect(wild.prices[t.symbol]).toBeGreaterThanOrEqual(PRICE_FLOOR)
  })
})

describe('milestones', () => {
  it('completes a rung, pays its reward once, and logs a headline', () => {
    const s = fresh()
    const cash = s.cash
    const hired = must(hireGenerator(s, 'runner'))
    expect(hired.milestones).toContain('runner-1')
    const reward = MILESTONES.find((m) => m.id === 'runner-1')!.reward
    expect(hired.cash).toBe(cash - 100 + reward)
    expect(hired.headlines[0]).toMatch(/Milestone/)
    const again = settleMilestones(hired)
    expect(again).toEqual([])
  })

  it('reports progress towards the next goal and moves on once it lands', () => {
    const s = fresh()
    expect(nextMilestone(s.milestones, metricsOf(s))!.def.id).toBe('runner-1')
    s.milestones = ['runner-1']
    s.cash = 1000
    const next = nextMilestone(s.milestones, metricsOf(s))!
    expect(next.def.id).toBe('worth-2k')
    expect(next.fraction).toBeCloseTo(0.5)
    s.cash = 5000
    settleMilestones(s)
    expect(s.milestones).toContain('worth-2k')
    expect(nextMilestone(s.milestones, metricsOf(s))!.def.id).not.toBe('worth-2k')
  })

  it('includes the required rungs and keeps completed ones in the list', () => {
    const ids = MILESTONES.map((m) => m.id)
    for (const id of ['analyst-1', 'worth-50k', 'trader-1', 'ipo-1']) expect(ids).toContain(id)
    const s = fresh()
    s.generators.analyst = 1
    settleMilestones(s)
    const all = milestoneProgress(s.milestones, metricsOf(s))
    expect(all).toHaveLength(MILESTONES.length)
    expect(all.find((p) => p.def.id === 'analyst-1')!.done).toBe(true)
  })

  it('completes rungs during offline catch-up too', () => {
    const s = fresh()
    s.generators.runner = 5
    const { state } = resume(s, T0 + 600_000)
    expect(state.milestones).toContain('runner-1')
  })
})

describe('retuned pacing', () => {
  it('doubles output at levels 10, 25 and 50', () => {
    expect(LEVEL_BONUS_AT).toEqual([10, 25, 50])
    expect(levelMultiplier(9)).toBe(1)
    expect(levelMultiplier(10)).toBe(2)
    expect(levelMultiplier(24)).toBe(2)
    expect(levelMultiplier(25)).toBe(4)
    expect(levelMultiplier(49)).toBe(4)
    expect(levelMultiplier(50)).toBe(8)
    const runner = GENERATORS.find((g) => g.id === 'runner')!
    expect(generatorOutput('runner', 9)).toBe(9 * runner.perSecond)
    expect(generatorOutput('runner', 10)).toBe(20 * runner.perSecond)
    const s = fresh()
    s.generators.runner = 25
    expect(generatorIncome(s)).toBe(25 * runner.perSecond * 4)
  })

  it('has at least three more staff tiers than the original three', () => {
    expect(GENERATORS.length).toBeGreaterThanOrEqual(6)
    expect(GENERATORS.length).toBeLessThanOrEqual(8)
  })

  it('starts new games on $1,000 and unlocks the first IPO at $150k with a bigger bonus', () => {
    expect(START_CASH).toBe(1_000)
    expect(fresh().cash).toBe(1_000)
    expect(IPO_THRESHOLD).toBe(150_000)
    expect(IPO_BONUS).toBeGreaterThan(0.1)
    expect(multiplier(1)).toBeGreaterThan(1.1)
    const s = fresh()
    s.cash = 149_999
    expect(canIpo(s)).toBe(false)
    s.cash = 150_000
    expect(canIpo(s)).toBe(true)
  })
})

describe('save migration', () => {
  const v1 = () => {
    const base = newGame(T0, 99)
    const { milestones, soundOn, ...rest } = base
    void milestones
    void soundOn
    const generators = { runner: 12, analyst: 3, trader: 1 }
    return JSON.stringify({
      version: 1,
      state: {
        ...rest,
        cash: 54_321,
        ipos: 2,
        generators,
        shares: { ...rest.shares, MRT: 40, ABW: 5 },
      },
    })
  }

  it('opens a pre-rework save with cash, holdings, staff and prestige intact', () => {
    const s = deserialize(v1(), T0)!
    expect(s).not.toBeNull()
    expect(s.cash).toBe(54_321)
    expect(s.shares.MRT).toBe(40)
    expect(s.shares.ABW).toBe(5)
    expect(s.ipos).toBe(2)
    expect(s.generators.runner).toBe(12)
    expect(s.generators.analyst).toBe(3)
    expect(s.generators.trader).toBe(1)
    for (const g of GENERATORS) expect(Number.isFinite(s.generators[g.id])).toBe(true)
    expect(s.generators.quant).toBe(0)
    expect(s.soundOn).toBe(false)
    // Rungs the player had already reached are marked done, with no reward paid.
    expect(s.milestones).toEqual(expect.arrayContaining(['runner-1', 'analyst-1', 'trader-1', 'worth-50k']))
    expect(s.cash).toBe(54_321)
    // And the migrated save plays on and survives a round trip.
    const played = advance(s, 60).state
    expect(played.cash).toBeGreaterThan(s.cash)
    expect(deserialize(serialize(played), T0)).toEqual(played)
  })

  it('still rejects broken saves and unknown versions', () => {
    expect(deserialize('{"version":3,"state":{}}', T0)).toBeNull()
    const bad = JSON.parse(v1())
    bad.state.generators.runner = 'lots'
    expect(deserialize(JSON.stringify(bad), T0)).toBeNull()
  })

  it('keeps the 8 hour offline cap on a migrated save', () => {
    const s = deserialize(v1(), T0)!
    const { welcome } = resume(s, T0 + 30 * 3600 * 1000)
    expect(welcome?.capped).toBe(true)
    expect(welcome?.simulatedSeconds).toBe(MAX_OFFLINE_SECONDS)
  })
})

describe('feedback effects', () => {
  it('skips every motion effect under reduced motion', () => {
    expect(motionAllowed(true)).toBe(false)
    expect(motionAllowed(false)).toBe(true)
    expect(floatLabel(25, (n) => `$${n}`, true)).toBeNull()
    expect(countUpValue(100, 500, 100, true)).toBe(500)
  })

  it('floats a +$ for cash coming in, and not for nothing', () => {
    expect(floatLabel(25, (n) => `$${n}`, false)).toBe('+$25')
    expect(floatLabel(0, (n) => `$${n}`, false)).toBeNull()
    expect(floatLabel(-5, (n) => `$${n}`, false)).toBeNull()
  })

  it('counts up towards the new total instead of jumping', () => {
    const mid = countUpValue(100, 500, COUNT_UP_MS / 3, false)
    expect(mid).toBeGreaterThan(100)
    expect(mid).toBeLessThan(500)
    expect(countUpValue(100, 500, COUNT_UP_MS, false)).toBe(500)
  })

  it('keeps sound off by default and until the toggle is on', () => {
    expect(fresh().soundOn).toBe(false)
    expect(soundAllowed(fresh().soundOn)).toBe(false)
    expect(soundAllowed(true)).toBe(true)
  })
})
