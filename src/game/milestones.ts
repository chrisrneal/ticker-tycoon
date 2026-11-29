import type { GeneratorId } from './engine'

/** What a milestone can measure. Built by the engine so this file stays free of game logic. */
export interface Metrics {
  netWorth: number
  generators: Record<GeneratorId, number>
  ipos: number
  /** How many different tickers the player holds shares in. */
  tickersHeld: number
}

export interface MilestoneDef {
  id: string
  title: string
  /** Short, player-facing description of the goal. */
  goal: string
  /** Cash paid out once, when the milestone completes. */
  reward: number
  target: number
  measure: (m: Metrics) => number
}

const worth = (id: string, title: string, target: number, reward: number): MilestoneDef => ({
  id,
  title,
  goal: `Reach ${money(target)} net worth`,
  reward,
  target,
  measure: (m) => m.netWorth,
})

const staff = (id: string, title: string, gen: GeneratorId, level: number, reward: number, goal: string): MilestoneDef => ({
  id,
  title,
  goal,
  reward,
  target: level,
  measure: (m) => m.generators[gen],
})

function money(n: number): string {
  return n >= 1000 ? `$${(n / 1000).toLocaleString('en-CA')}k` : `$${n}`
}

/** The ladder, in the order the player is expected to climb it. The first unfinished rung is "next". */
export const MILESTONES: MilestoneDef[] = [
  staff('runner-1', 'First hire', 'runner', 1, 100, 'Hire your first Runner'),
  worth('worth-2k', 'Off the ground', 2_000, 150),
  staff('analyst-1', 'Eyes on the tape', 'analyst', 1, 400, 'Hire your first Analyst'),
  {
    id: 'diversify',
    title: 'Spread the risk',
    goal: 'Hold shares in 4 different tickers',
    reward: 300,
    target: 4,
    measure: (m) => m.tickersHeld,
  },
  staff('runner-10', 'Double time', 'runner', 10, 600, 'Take Runners to level 10 for ×2 output'),
  worth('worth-5k', 'Getting warm', 5_000, 400),
  staff('analyst-10', 'Sharper pencils', 'analyst', 10, 1_000, 'Take Analysts to level 10 for ×2 output'),
  worth('worth-10k', 'Five figures', 10_000, 800),
  staff('trader-1', 'Hands-free', 'trader', 1, 1_500, 'Hire your first Auto-trader'),
  worth('worth-25k', 'Quarter of fifty', 25_000, 2_500),
  staff('trader-10', 'Autopilot', 'trader', 10, 4_000, 'Take Auto-traders to level 10 for ×2 output'),
  worth('worth-50k', 'Fifty grand', 50_000, 5_000),
  staff('quant-1', 'Quantitative easing', 'quant', 1, 4_000, 'Hire your first Quant Desk'),
  staff('manager-1', 'Under management', 'manager', 1, 12_000, 'Hire your first Portfolio Manager'),
  worth('worth-75k', 'Closing in', 75_000, 8_000),
  worth('worth-100k', 'Six figures', 100_000, 15_000),
  {
    id: 'ipo-1',
    title: 'Ring the bell',
    goal: 'Take your fund public (IPO)',
    reward: 5_000,
    target: 1,
    measure: (m) => m.ipos,
  },
  staff('desk-1', 'Full floor', 'desk', 1, 40_000, 'Hire your first Trading Desk'),
  staff('syndicate-1', 'Heavy hitters', 'syndicate', 1, 120_000, 'Hire your first Syndicate'),
  worth('worth-1m', 'Seven figures', 1_000_000, 100_000),
  {
    id: 'ipo-3',
    title: 'Serial listing',
    goal: 'Take your fund public 3 times',
    reward: 50_000,
    target: 3,
    measure: (m) => m.ipos,
  },
]

export interface MilestoneProgress {
  def: MilestoneDef
  done: boolean
  /** 0 to 1. */
  fraction: number
  current: number
}

export function milestoneProgress(done: string[], m: Metrics): MilestoneProgress[] {
  return MILESTONES.map((def) => {
    const current = def.measure(m)
    const isDone = done.includes(def.id)
    return { def, done: isDone, current, fraction: isDone ? 1 : Math.max(0, Math.min(1, current / def.target)) }
  })
}

/** The first rung that is not yet complete, or null once the ladder is finished. */
export function nextMilestone(done: string[], m: Metrics): MilestoneProgress | null {
  return milestoneProgress(done, m).find((p) => !p.done) ?? null
}
