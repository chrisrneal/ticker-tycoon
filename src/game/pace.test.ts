import { describe, expect, it } from 'vitest'
import {
  GENERATORS,
  IPO_THRESHOLD,
  advance,
  canIpo,
  generatorCost,
  generatorIncome,
  hireGenerator,
  newGame,
  type GameState,
} from './engine'

/**
 * A staff-only player: never trades, always saves for whichever hire pays back fastest.
 * Real players trade and read the news, so this is a slow-side estimate of the first IPO.
 */
function secondsToIpo(seed: number): { seconds: number; rungs: Record<string, number> } {
  let s: GameState = newGame(0, seed)
  const rungs: Record<string, number> = {}
  for (let t = 1; t <= 6 * 3600; t++) {
    s = advance(s, 1).state
    for (const id of s.milestones) rungs[id] ??= t
    // Pick the best payback target; buy it if affordable, otherwise keep saving.
    let best: { id: (typeof GENERATORS)[number]['id']; score: number } | null = null
    const base = generatorIncome(s)
    for (const g of GENERATORS) {
      const cost = generatorCost(g.id, s.generators[g.id])
      const test = { ...s, generators: { ...s.generators, [g.id]: s.generators[g.id] + 1 } }
      const gain = generatorIncome(test) - base
      const score = cost / gain
      if (!best || score < best.score) best = { id: g.id, score }
    }
    if (best) {
      const r = hireGenerator(s, best.id)
      if (r.ok) s = r.state
    }
    if (canIpo(s)) return { seconds: t, rungs }
  }
  return { seconds: Infinity, rungs }
}

describe('pacing', () => {
  it('lets a staff-only player reach the first IPO in about 20 to 30 minutes', () => {
    for (const seed of [1, 2, 3]) {
      const { seconds } = secondsToIpo(seed)
      expect(seconds).toBeGreaterThan(20 * 60)
      expect(seconds).toBeLessThan(30 * 60)
    }
    expect(IPO_THRESHOLD).toBe(150_000)
  })

  it('offers a milestone every few minutes along the way', () => {
    const { rungs } = secondsToIpo(1)
    const times = [0, ...Object.values(rungs)].sort((a, b) => a - b)
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeLessThanOrEqual(5 * 60)
  })
})
