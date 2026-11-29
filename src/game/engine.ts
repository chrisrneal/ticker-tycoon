import { formatMoney } from './format'
import { milestoneProgress, MILESTONES, type Metrics } from './milestones'

export type Sector =
  | 'Forestry'
  | 'Mining'
  | 'Utilities'
  | 'Consumer'
  | 'Technology'
  | 'Agriculture'
  | 'Transport'
  | 'Health'

export interface TickerDef {
  symbol: string
  name: string
  sector: Sector
  start: number
  /** Per-second log drift. */
  drift: number
  /** Per-second log volatility. */
  vol: number
  /** Fraction of holding value paid per dividend. */
  yield: number
}

// All names are fictional.
export const TICKERS: TickerDef[] = [
  { symbol: 'MRT', name: 'Maple Ridge Timber', sector: 'Forestry', start: 42, drift: 0.00005, vol: 0.011, yield: 0.0012 },
  { symbol: 'CCM', name: 'Cobalt Crown Mining', sector: 'Mining', start: 88, drift: 0.00008, vol: 0.018, yield: 0.0008 },
  { symbol: 'NGP', name: 'Northern Grid Power', sector: 'Utilities', start: 65, drift: 0.00003, vol: 0.007, yield: 0.002 },
  { symbol: 'LGC', name: 'Lakeview Grocer', sector: 'Consumer', start: 30, drift: 0.00004, vol: 0.009, yield: 0.0016 },
  { symbol: 'ABW', name: 'Aurora Bitworks', sector: 'Technology', start: 150, drift: 0.0001, vol: 0.024, yield: 0.0003 },
  { symbol: 'PGC', name: 'Prairie Grain Co-op', sector: 'Agriculture', start: 24, drift: 0.00004, vol: 0.012, yield: 0.0014 },
  { symbol: 'HLT', name: 'Harbourline Transit', sector: 'Transport', start: 55, drift: 0.00005, vol: 0.015, yield: 0.001 },
  { symbol: 'BHL', name: 'Beacon Health Labs', sector: 'Health', start: 110, drift: 0.00007, vol: 0.017, yield: 0.0006 },
]

export const START_CASH = 1_000
export const PRICE_FLOOR = 0.5
export const HISTORY_LENGTH = 40
export const DIVIDEND_INTERVAL = 15
export const MAX_OFFLINE_SECONDS = 8 * 3600
export const IPO_THRESHOLD = 150_000
/** Each IPO adds this much to the Fund Reputation multiplier. */
export const IPO_BONUS = 0.5
/** Staff output doubles at each of these levels. */
export const LEVEL_BONUS_AT = [10, 25, 50]
export const MAX_HEADLINES = 10
/** Chance per second that a news event hits a ticker. */
export const EVENT_CHANCE = 0.02
/** Gaps shorter than this are just caught up silently, with no welcome-back summary. */
export const WELCOME_BACK_MIN_SECONDS = 30

export type GeneratorId = 'runner' | 'analyst' | 'trader' | 'quant' | 'manager' | 'desk' | 'syndicate'

export interface GeneratorDef {
  id: GeneratorId
  name: string
  blurb: string
  baseCost: number
  /** Cash per second per level, before the Fund Reputation multiplier. */
  perSecond: number
}

export const GENERATORS: GeneratorDef[] = [
  { id: 'runner', name: 'Runner', blurb: 'Fetches coffee and tips.', baseCost: 100, perSecond: 1 },
  { id: 'analyst', name: 'Analyst', blurb: 'Spots small edges.', baseCost: 1_000, perSecond: 8 },
  { id: 'trader', name: 'Auto-trader', blurb: 'Trades while you sleep.', baseCost: 8_000, perSecond: 50 },
  { id: 'quant', name: 'Quant Desk', blurb: 'Models everything twice.', baseCost: 50_000, perSecond: 280 },
  { id: 'manager', name: 'Portfolio Manager', blurb: 'Rebalances before lunch.', baseCost: 300_000, perSecond: 1_500 },
  { id: 'desk', name: 'Trading Desk', blurb: 'A full floor of screens.', baseCost: 1_800_000, perSecond: 8_000 },
  { id: 'syndicate', name: 'Syndicate', blurb: 'Moves markets, politely.', baseCost: 10_000_000, perSecond: 42_000 },
]

export const COST_GROWTH = 1.15

/** Output multiplier for a staff level: ×2 at each level in LEVEL_BONUS_AT. */
export function levelMultiplier(level: number): number {
  return 2 ** LEVEL_BONUS_AT.filter((l) => level >= l).length
}

/** The next level at which this staff tier doubles, or null once all bonuses are earned. */
export function nextLevelBonus(level: number): number | null {
  return LEVEL_BONUS_AT.find((l) => l > level) ?? null
}

export function emptyGenerators(): Record<GeneratorId, number> {
  return Object.fromEntries(GENERATORS.map((g) => [g.id, 0])) as Record<GeneratorId, number>
}

export interface MarketEvent {
  sector?: Sector
  symbol?: string
  /** Extra per-second log drift while active. */
  bias: number
  secondsLeft: number
}

export interface GameState {
  cash: number
  shares: Record<string, number>
  prices: Record<string, number>
  history: Record<string, number[]>
  generators: Record<GeneratorId, number>
  ipos: number
  /** Ids of completed milestones, in the order they were earned. */
  milestones: string[]
  /** Optional sound effects. Off until the player turns them on. */
  soundOn: boolean
  events: MarketEvent[]
  headlines: string[]
  seed: number
  /** Seconds simulated since the game began; drives the dividend cadence. */
  elapsed: number
  /** Wall-clock ms up to which the simulation has been advanced. */
  clock: number
}

export interface TickStats {
  dividends: number
  generatorIncome: number
  /** Milestones completed during this advance. */
  milestones: string[]
}

export interface WelcomeBack {
  awaySeconds: number
  simulatedSeconds: number
  capped: boolean
  cashEarned: number
  dividends: number
  generatorIncome: number
  moves: { symbol: string; change: number }[]
}

export function newGame(now: number, seed = Math.floor(Math.random() * 2 ** 32)): GameState {
  const prices: Record<string, number> = {}
  const history: Record<string, number[]> = {}
  const shares: Record<string, number> = {}
  TICKERS.forEach((t, i) => {
    prices[t.symbol] = t.start
    history[t.symbol] = seedHistory(t, t.start, seed + i)
    shares[t.symbol] = 0
  })
  return {
    cash: START_CASH,
    shares,
    prices,
    history,
    generators: emptyGenerators(),
    ipos: 0,
    milestones: [],
    soundOn: false,
    events: [],
    headlines: ['Markets open. Good luck out there.'],
    seed: seed >>> 0,
    elapsed: 0,
    clock: now,
  }
}

/**
 * Pre-fills a price history that ends exactly at `price`, so sparklines have points straight
 * away. Uses its own generator; the live random walk is untouched.
 */
export function seedHistory(def: TickerDef, price: number, seed: number): number[] {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  // Walk backwards from the current price.
  const out = [price]
  for (let i = 1; i < HISTORY_LENGTH; i++) {
    const prev = out[0]
    const back = prev * Math.exp(-(def.drift + def.vol * gauss(rng)))
    out.unshift(Math.max(PRICE_FLOOR, Number.isFinite(back) ? back : prev))
  }
  return out
}

// --- randomness -----------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gauss(rng: () => number): number {
  const u = Math.max(rng(), 1e-12)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng())
}

// --- derived values -------------------------------------------------------

export function multiplier(ipos: number): number {
  return 1 + IPO_BONUS * ipos
}

export function netWorth(s: GameState): number {
  let total = s.cash
  for (const t of TICKERS) total += (s.shares[t.symbol] ?? 0) * s.prices[t.symbol]
  return total
}

export function generatorCost(id: GeneratorId, level: number): number {
  const def = GENERATORS.find((g) => g.id === id)!
  return Math.ceil(def.baseCost * COST_GROWTH ** level)
}

/** Cash per second from one staff tier before the Fund Reputation multiplier. */
export function generatorOutput(id: GeneratorId, level: number): number {
  const def = GENERATORS.find((g) => g.id === id)!
  return def.perSecond * level * levelMultiplier(level)
}

export function generatorIncome(s: Pick<GameState, 'generators' | 'ipos'>): number {
  let perSecond = 0
  for (const g of GENERATORS) perSecond += generatorOutput(g.id, s.generators[g.id])
  return perSecond * multiplier(s.ipos)
}

export function dividendDue(s: GameState): number {
  let total = 0
  for (const t of TICKERS) total += (s.shares[t.symbol] ?? 0) * s.prices[t.symbol] * t.yield
  return total * multiplier(s.ipos)
}

// --- events ---------------------------------------------------------------

const BOOM = [
  'surges on a surprise supply deal',
  'rallies after a strong quarter',
  'jumps on an analyst upgrade',
  'climbs as demand outpaces forecasts',
]
const DIP = [
  'slides on a weak outlook',
  'dips after a delayed shipment',
  'falls on an analyst downgrade',
  'drops as costs weigh on margins',
]

function pick<T>(rng: () => number, xs: T[]): T {
  return xs[Math.floor(rng() * xs.length)]
}

function addHeadline(s: GameState, text: string): void {
  s.headlines = [text, ...s.headlines].slice(0, MAX_HEADLINES)
}

/**
 * Starts an event now: a one-off price jump plus a temporary drift bias, with a headline that
 * names the ticker and the size of the move. Events with a `symbol` hit that ticker alone;
 * events with a `sector` hit every ticker in it.
 */
export function applyEvent(s: GameState, ev: MarketEvent, boom: boolean, jump: number, label: string): void {
  s.events.push(ev)
  let tagged = ''
  for (const t of TICKERS) {
    if (ev.symbol ? t.symbol === ev.symbol : t.sector === ev.sector) {
      s.prices[t.symbol] = Math.max(PRICE_FLOOR, s.prices[t.symbol] * (boom ? 1 + jump : 1 - jump))
      if (ev.symbol) tagged = `${t.symbol}: `
    }
  }
  const pool = boom ? BOOM : DIP
  const verb = pool[Math.abs(Math.round(jump * 1000) + label.length) % pool.length]
  const pct = `${boom ? '+' : '-'}${(jump * 100).toFixed(0)}%`
  addHeadline(s, `${tagged}${label} ${verb} (${pct})`)
}

function maybeSpawnEvent(s: GameState, rng: () => number): void {
  if (rng() > EVENT_CHANCE) return
  const boom = rng() < 0.5
  const jump = 0.06 + rng() * 0.1
  const bias = (boom ? 1 : -1) * (0.0008 + rng() * 0.0015)
  const secondsLeft = 20 + Math.floor(rng() * 40)
  const t = pick(rng, TICKERS)
  applyEvent(s, { symbol: t.symbol, bias, secondsLeft }, boom, jump, t.name)
}

// --- milestones -----------------------------------------------------------

export function metricsOf(s: GameState): Metrics {
  return {
    netWorth: netWorth(s),
    generators: s.generators,
    ipos: s.ipos,
    tickersHeld: TICKERS.filter((t) => (s.shares[t.symbol] ?? 0) > 0).length,
  }
}

/** Completes every milestone whose goal is met and pays the reward. Mutates `s`. */
export function settleMilestones(s: GameState): string[] {
  const earned: string[] = []
  // A reward can lift net worth past the next rung, so keep going until nothing new lands.
  for (let again = true; again; ) {
    again = false
    for (const p of milestoneProgress(s.milestones, metricsOf(s))) {
      if (p.done || p.current < p.def.target) continue
      s.milestones.push(p.def.id)
      s.cash += p.def.reward
      addHeadline(s, `Milestone: ${p.def.title}. +${formatMoney(p.def.reward)}`)
      earned.push(p.def.id)
      again = true
    }
  }
  return earned
}

/** Cash paid out by the milestones in `ids`. */
export function milestoneRewards(ids: string[]): number {
  return MILESTONES.filter((m) => ids.includes(m.id)).reduce((sum, m) => sum + m.reward, 0)
}

// --- simulation -----------------------------------------------------------

function step(s: GameState, rng: () => number, stats: TickStats): void {
  maybeSpawnEvent(s, rng)

  for (const t of TICKERS) {
    let bias = 0
    for (const ev of s.events) {
      if (ev.symbol ? ev.symbol === t.symbol : ev.sector === t.sector) bias += ev.bias
    }
    const p = s.prices[t.symbol]
    // Mild pull back towards the starting price keeps long idle runs from drifting to extremes.
    const pull = -0.002 * Math.log(p / t.start)
    const next = p * Math.exp(t.drift + pull + bias + t.vol * gauss(rng))
    const price = Math.max(PRICE_FLOOR, Number.isFinite(next) ? next : p)
    s.prices[t.symbol] = price
    const h = s.history[t.symbol]
    h.push(price)
    if (h.length > HISTORY_LENGTH) h.shift()
  }
  s.events = s.events.map((e) => ({ ...e, secondsLeft: e.secondsLeft - 1 })).filter((e) => e.secondsLeft > 0)

  const income = generatorIncome(s)
  s.cash += income
  stats.generatorIncome += income

  s.elapsed += 1
  if (s.elapsed % DIVIDEND_INTERVAL === 0) {
    const d = dividendDue(s)
    s.cash += d
    stats.dividends += d
  }
}

/** Advances the simulation by whole seconds. Returns a new state; the input is untouched. */
export function advance(state: GameState, seconds: number): { state: GameState; stats: TickStats } {
  const s = structuredClone(state)
  const stats: TickStats = { dividends: 0, generatorIncome: 0, milestones: [] }
  const rng = mulberry32(s.seed)
  const n = Math.max(0, Math.floor(seconds))
  for (let i = 0; i < n; i++) step(s, rng, stats)
  s.seed = Math.floor(rng() * 2 ** 32) >>> 0
  s.clock += n * 1000
  stats.milestones = settleMilestones(s)
  return { state: s, stats }
}

/**
 * Catches the game up to `now`. Time beyond eight hours is ignored. Gaps long enough to
 * deserve one come back with a welcome-back summary.
 */
export function resume(
  state: GameState,
  now: number,
): { state: GameState; welcome: WelcomeBack | null; stats: TickStats } {
  const awaySeconds = Math.max(0, (now - state.clock) / 1000)
  const simulatedSeconds = Math.min(Math.floor(awaySeconds), MAX_OFFLINE_SECONDS)
  const capped = awaySeconds > MAX_OFFLINE_SECONDS
  const { state: next, stats } = advance(state, simulatedSeconds)
  // Keep the sub-second remainder so timer jitter never loses time. Only time past the cap,
  // or a clock that ran backwards, is dropped.
  next.clock = capped || now < state.clock ? now : state.clock + simulatedSeconds * 1000

  if (awaySeconds <= WELCOME_BACK_MIN_SECONDS) return { state: next, welcome: null, stats }

  const moves = TICKERS.map((t) => ({
    symbol: t.symbol,
    change: next.prices[t.symbol] / state.prices[t.symbol] - 1,
  }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 3)

  return {
    state: next,
    stats,
    welcome: {
      awaySeconds,
      simulatedSeconds,
      capped,
      cashEarned: stats.dividends + stats.generatorIncome + milestoneRewards(stats.milestones),
      dividends: stats.dividends,
      generatorIncome: stats.generatorIncome,
      moves,
    },
  }
}

// --- player actions -------------------------------------------------------

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: string }

function validQty(qty: number): boolean {
  return Number.isInteger(qty) && qty > 0
}

export function buy(state: GameState, symbol: string, qty: number): ActionResult {
  if (!(symbol in state.prices)) return { ok: false, error: 'Unknown ticker.' }
  if (!validQty(qty)) return { ok: false, error: 'Enter a whole number of shares.' }
  const cost = state.prices[symbol] * qty
  if (cost > state.cash) return { ok: false, error: 'Not enough cash for that purchase.' }
  const s = structuredClone(state)
  s.cash -= cost
  s.shares[symbol] = (s.shares[symbol] ?? 0) + qty
  settleMilestones(s)
  return { ok: true, state: s }
}

export function sell(state: GameState, symbol: string, qty: number): ActionResult {
  if (!(symbol in state.prices)) return { ok: false, error: 'Unknown ticker.' }
  if (!validQty(qty)) return { ok: false, error: 'Enter a whole number of shares.' }
  if (qty > (state.shares[symbol] ?? 0)) return { ok: false, error: 'You do not hold that many shares.' }
  const s = structuredClone(state)
  s.cash += state.prices[symbol] * qty
  s.shares[symbol] -= qty
  return { ok: true, state: s }
}

export function maxBuyable(state: GameState, symbol: string): number {
  return Math.floor(state.cash / state.prices[symbol])
}

export function hireGenerator(state: GameState, id: GeneratorId): ActionResult {
  const cost = generatorCost(id, state.generators[id])
  if (cost > state.cash) return { ok: false, error: 'Not enough cash to hire.' }
  const s = structuredClone(state)
  s.cash -= cost
  s.generators[id] += 1
  settleMilestones(s)
  return { ok: true, state: s }
}

/** Spending more than this share of current cash needs a confirm. */
export const BUY_CONFIRM_SHARE = 0.5

/** True when buying `qty` shares would spend more than half of current cash. */
export function buyNeedsConfirm(state: GameState, symbol: string, qty: number): boolean {
  if (!(symbol in state.prices) || !validQty(qty)) return false
  return state.prices[symbol] * qty > state.cash * BUY_CONFIRM_SHARE
}

export function canIpo(state: GameState): boolean {
  return netWorth(state) >= IPO_THRESHOLD
}

/** Resets cash, shares and staff; keeps the market and adds one permanent IPO. */
export function ipo(state: GameState): ActionResult {
  if (!canIpo(state)) return { ok: false, error: `Reach ${formatMoney(IPO_THRESHOLD)} net worth to IPO your fund.` }
  const s = structuredClone(state)
  s.cash = START_CASH
  for (const t of TICKERS) s.shares[t.symbol] = 0
  s.generators = emptyGenerators()
  s.ipos += 1
  addHeadline(s, `Your fund goes public. Fund Reputation is now ×${multiplier(s.ipos).toFixed(1)}.`)
  settleMilestones(s)
  return { ok: true, state: s }
}
