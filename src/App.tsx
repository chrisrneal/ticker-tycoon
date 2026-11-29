import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GENERATORS,
  IPO_BONUS,
  IPO_THRESHOLD,
  DIVIDEND_INTERVAL,
  MAX_OFFLINE_SECONDS,
  TICKERS,
  buy,
  canIpo,
  dividendDue,
  generatorCost,
  generatorIncome,
  generatorOutput,
  hireGenerator,
  levelMultiplier,
  metricsOf,
  milestoneRewards,
  nextLevelBonus,
  ipo,
  maxBuyable,
  multiplier,
  netWorth,
  newGame,
  resume,
  sell,
  type ActionResult,
  type GameState,
  type WelcomeBack,
} from './game/engine'
import { confirmPrompt, type Pending } from './game/confirm'
import { floatLabel, prefersReducedMotion } from './game/effects'
import { MILESTONES, milestoneProgress, nextMilestone } from './game/milestones'
import { formatCompact, formatMoney, formatPrice, welcomeText } from './game/format'
import { clearSave, deserialize, loadSave, serialize, writeSave } from './game/save'
import { CountUp, FloatLayer, type Float } from './ui/Effects'
import { playCue, type Cue } from './ui/sound'
import { Sparkline } from './ui/Sparkline'

type Qty = 1 | 10 | 100 | 'max'
const QTYS: Qty[] = [1, 10, 100, 'max']

function init(): { state: GameState; welcome: WelcomeBack | null } {
  const now = Date.now()
  const saved = loadSave(now)
  return saved ? resume(saved, now) : { state: newGame(now), welcome: null }
}

export default function App() {
  const [boot] = useState(init)
  const [state, setState] = useState<GameState>(boot.state)
  const [welcome, setWelcome] = useState<WelcomeBack | null>(boot.welcome)
  const [qty, setQty] = useState<Qty>(1)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState<{ action: Pending; prompt: string } | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const [reduced, setReduced] = useState(prefersReducedMotion)
  const [floats, setFloats] = useState<Float[]>([])
  const [flashes, setFlashes] = useState<string[]>([])
  const floatId = useRef(0)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const reducedRef = useRef(reduced)
  reducedRef.current = reduced

  const addFloat = useCallback((gain: number) => {
    const text = floatLabel(gain, formatMoney, reducedRef.current)
    if (text) setFloats((f) => [...f.slice(-5), { id: ++floatId.current, text }])
  }, [])
  const dropFloat = useCallback((id: number) => setFloats((f) => f.filter((x) => x.id !== id)), [])

  const flash = useCallback((key: string) => {
    if (reducedRef.current) return
    setFlashes((f) => [...f.filter((k) => k !== key), key])
    setTimeout(() => setFlashes((f) => f.filter((k) => k !== key)), 700)
  }, [])

  const cue = useCallback((c: Cue) => playCue(c, stateRef.current.soundOn), [])

  // Catch up to the wall clock every second. Income comes from elapsed time, not tick count, so
  // a throttled timer loses nothing. While hidden we pause and settle the whole gap on return.
  useEffect(() => {
    const catchUp = () => {
      const before = stateRef.current
      const r = resume(before, Date.now())
      stateRef.current = r.state
      setState(r.state)
      if (r.welcome) setWelcome(r.welcome)
      else addFloat(r.state.cash - before.cash)
      if (r.stats.milestones.length) announce(r.stats.milestones)
    }
    const id = setInterval(() => {
      if (!document.hidden) catchUp()
    }, 1000)
    const onVisible = () => {
      if (!document.hidden) catchUp()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [addFloat])

  // Autosave.
  useEffect(() => {
    const save = () => writeSave(stateRef.current)
    const id = setInterval(save, 5000)
    window.addEventListener('beforeunload', save)
    const onHide = () => {
      if (document.hidden) save()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      clearInterval(id)
      window.removeEventListener('beforeunload', save)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [])

  const announce = (ids: string[]) => {
    const def = MILESTONES.find((m) => m.id === ids[ids.length - 1])
    if (!def) return
    setMessage(`Milestone: ${def.title}. +${formatMoney(milestoneRewards(ids))}`)
    flash('milestones')
    cue('milestone')
  }

  const act = (fn: (s: GameState) => ActionResult, ok = '', effect?: { flash: string; cue: Cue }) => {
    const before = stateRef.current
    const r = fn(before)
    if (r.ok) {
      stateRef.current = r.state
      setState(r.state)
      setMessage(ok)
      const earned = r.state.milestones.slice(before.milestones.length)
      const delta = r.state.cash - before.cash
      if (earned.length) {
        addFloat(milestoneRewards(earned))
        announce(earned)
      } else if (delta > 0) {
        addFloat(delta)
      }
      if (effect) {
        flash(effect.flash)
        if (!earned.length) cue(effect.cue)
      }
    } else {
      setMessage(r.error)
    }
  }

  const amount = (symbol: string, mode: 'buy' | 'sell') => {
    if (qty !== 'max') return qty
    return mode === 'buy' ? maxBuyable(state, symbol) : state.shares[symbol] ?? 0
  }

  const ask = (action: Pending, run: () => void) => {
    const prompt = confirmPrompt(stateRef.current, action)
    if (prompt) setPending({ action, prompt })
    else run()
  }

  const doBuy = (symbol: string) => {
    const n = amount(symbol, 'buy')
    ask({ kind: 'buy', symbol, qty: n }, () => buyNow(symbol, n))
  }

  const buyNow = (symbol: string, n: number) =>
    act((s) => buy(s, symbol, n), `Bought ${n} ${symbol}.`, { flash: `buy-${symbol}`, cue: 'buy' })

  const confirmPending = () => {
    const p = pending
    setPending(null)
    if (!p) return
    if (p.action.kind === 'buy') {
      buyNow(p.action.symbol, p.action.qty)
    } else {
      clearAll()
    }
  }

  const doIpo = () => {
    if (!canIpo(state)) return
    if (!window.confirm(`IPO your fund? Cash, shares and staff reset. You keep a permanent +${IPO_BONUS * 100}% Fund Reputation bonus.`)) return
    act(ipo, 'Your fund is now public.')
  }

  const toggleSound = () => {
    const next = { ...stateRef.current, soundOn: !stateRef.current.soundOn }
    stateRef.current = next
    setState(next)
    playCue('buy', next.soundOn)
  }

  const doExport = () => {
    const url = URL.createObjectURL(new Blob([serialize(state)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'ticker-tycoon-save.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const doImport = async (file: File | undefined) => {
    if (!file) return
    const loaded = deserialize(await file.text(), Date.now())
    if (!loaded) {
      setMessage('That file is not a valid Ticker Tycoon save.')
      return
    }
    const r = resume(loaded, Date.now())
    stateRef.current = r.state
    setState(r.state)
    setWelcome(r.welcome)
    writeSave(r.state)
    setMessage('Save imported.')
  }

  const doClear = () => ask({ kind: 'clear' }, clearAll)

  const clearAll = () => {
    clearSave()
    const fresh = newGame(Date.now())
    stateRef.current = fresh
    setState(fresh)
    setWelcome(null)
    setMessage('Save cleared.')
  }

  const worth = netWorth(state)
  const mult = multiplier(state.ipos)
  const metrics = metricsOf(state)
  const next = nextMilestone(state.milestones, metrics)
  const doneCount = state.milestones.length
  const flashing = (k: string) => (flashes.includes(k) ? ' flash' : '')

  return (
    <>
      <header className="bar">
        <div className="bar-inner">
          <div className="stat">
            <span className="label">Cash</span>
            <strong><CountUp value={state.cash} format={formatMoney} reduced={reduced} /></strong>
          </div>
          <div className="stat">
            <span className="label">Net worth</span>
            <strong><CountUp value={worth} format={formatMoney} reduced={reduced} /></strong>
          </div>
          <div className="stat">
            <span className="label">Income</span>
            <strong>{formatMoney(generatorIncome(state))}/s</strong>
          </div>
        </div>
        <FloatLayer floats={floats} onDone={dropFloat} />
      </header>

      <main>
        <div className="title">
          <h1>Ticker Tycoon</h1>
          <p className="live" role="status">{message}</p>
        </div>

        <section className={`card panel milestones${flashing('milestones')}`} aria-labelledby="goals">
          <div className="panel-head">
            <h2 id="goals">Next goal</h2>
            <span className="chip">{doneCount} of {MILESTONES.length} done</span>
          </div>
          {next ? (
            <div className="goal">
              <div className="goal-line">
                <strong>{next.def.title}</strong>
                <span className="reward">Reward {formatMoney(next.def.reward)}</span>
              </div>
              <p className="muted small">{next.def.goal}</p>
              <div
                className="bar-track"
                role="progressbar"
                aria-label={`Progress to ${next.def.title}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(next.fraction * 100)}
              >
                <div className="bar-fill" style={{ width: `${next.fraction * 100}%` }} />
              </div>
              <p className="muted small">{Math.round(next.fraction * 100)}% · {formatCompact(Math.min(next.current, next.def.target))} / {formatCompact(next.def.target)}</p>
            </div>
          ) : (
            <p>Every milestone is done. Keep climbing.</p>
          )}
          <details className="ladder">
            <summary>All milestones</summary>
            <ol>
              {milestoneProgress(state.milestones, metrics).map((p) => (
                <li key={p.def.id} className={p.done ? 'done' : p.def.id === next?.def.id ? 'next' : ''}>
                  <span className="tick" aria-hidden="true">{p.done ? '✓' : p.def.id === next?.def.id ? '▸' : '·'}</span>
                  <span>
                    {p.def.goal}
                    <span className="muted small"> · {formatMoney(p.def.reward)}{p.done ? ' earned' : ''}</span>
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </section>

        <section className="card panel market" aria-labelledby="board">
          <div className="panel-head">
            <h2 id="board">Market</h2>
            <div className="qty" role="group" aria-label="Trade size">
              {QTYS.map((q) => (
                <button key={q} className={q === qty ? 'on' : ''} aria-pressed={q === qty} onClick={() => setQty(q)}>
                  {q === 'max' ? 'Max' : q}
                </button>
              ))}
            </div>
          </div>
          <ul className="tickers">
            {TICKERS.map((t) => {
              const h = state.history[t.symbol]
              const price = state.prices[t.symbol]
              const held = state.shares[t.symbol] ?? 0
              const change = h[0] > 0 ? price / h[0] - 1 : 0
              const ev = state.events.find((e) => e.symbol === t.symbol)
              const payout = held * price * t.yield * mult
              return (
                <li key={t.symbol} className={`tick-row${flashing(`buy-${t.symbol}`)}`}>
                  <div className="row">
                    <div className="who">
                      <div className="sym">
                        <strong>{t.symbol}</strong>
                        {ev && (
                          <span className={`chip ${ev.bias >= 0 ? 'up' : 'down'}`}>
                            {ev.bias >= 0 ? '▲' : '▼'} News
                          </span>
                        )}
                      </div>
                      <div className="muted small ellip">{t.name}</div>
                      <div className="muted small ellip">
                        {held > 0 ? `Held ${formatCompact(held)} · pays ${formatMoney(payout)}` : t.sector}
                      </div>
                    </div>
                    <Sparkline values={h} />
                    <div className="quote">
                      <div className={`price ${change >= 0 ? 'up' : 'down'}`}>{formatPrice(price)}</div>
                      <div className={`small ${change >= 0 ? 'up' : 'down'}`}>
                        {change >= 0 ? '+' : ''}
                        {(change * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                  <div className="actions">
                    <button onClick={() => doBuy(t.symbol)}>Buy</button>
                    <button
                      disabled={held <= 0}
                      onClick={() => act((s) => sell(s, t.symbol, amount(t.symbol, 'sell')), '', { flash: `sell-${t.symbol}`, cue: 'cash' })}
                    >
                      Sell
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="card panel news" aria-labelledby="news">
          <h2 id="news">News</h2>
          <ul>
            {state.headlines.map((h, i) => (
              <li key={`${i}-${h}`} className={i === 0 ? 'fresh' : undefined}>{h}</li>
            ))}
          </ul>
        </section>

        <section className="card panel staff-panel" aria-labelledby="staff">
          <h2 id="staff">Staff</h2>
          <p className="muted small">
            Dividends: about {formatMoney(dividendDue(state))} every {DIVIDEND_INTERVAL} s, in proportion to what you hold.
            Fund Reputation ×{mult.toFixed(1)}. Output doubles at levels 10, 25 and 50.
          </p>
          <ul className="staff">
            {GENERATORS.map((g) => {
              const level = state.generators[g.id]
              const cost = generatorCost(g.id, level)
              const nb = nextLevelBonus(level)
              return (
                <li key={g.id} className={flashing(`lvl-${g.id}`)}>
                  <div>
                    <strong>{g.name}</strong> <span className="muted">level {level}</span>
                    {levelMultiplier(level) > 1 && <span className="chip">×{levelMultiplier(level)}</span>}
                    <div className="muted small">
                      {g.blurb} {formatMoney(g.perSecond * levelMultiplier(level) * mult)}/s each
                      {level > 0 && ` · ${formatMoney(generatorOutput(g.id, level) * mult)}/s total`}
                    </div>
                    {nb !== null && <div className="muted small">Next ×2 at level {nb}</div>}
                  </div>
                  <button
                    disabled={cost > state.cash}
                    onClick={() => act((s) => hireGenerator(s, g.id), '', { flash: `lvl-${g.id}`, cue: 'levelup' })}
                  >
                    {level === 0 ? 'Hire' : 'Upgrade'} · {formatMoney(cost)}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="card panel" aria-labelledby="ipo">
          <h2 id="ipo">IPO your fund</h2>
          <p>
            IPOs so far: <strong>{state.ipos}</strong> · Fund Reputation <strong>×{mult.toFixed(1)}</strong>
          </p>
          <p className="muted small">
            Unlocks at {formatMoney(IPO_THRESHOLD)} net worth. Resets cash, shares and staff for +{IPO_BONUS * 100}% income and
            dividends, permanently.
          </p>
          <button className="primary" disabled={!canIpo(state)} onClick={doIpo}>
            IPO your fund
          </button>
        </section>

        <section className="card panel" aria-labelledby="save">
          <h2 id="save">Settings and save</h2>
          <label className="toggle">
            <input type="checkbox" checked={state.soundOn} onChange={toggleSound} />
            <span>Sound effects</span>
          </label>
          <p className="muted small">Your game saves automatically in this browser.</p>
          <div className="actions">
            <button onClick={doExport}>Export</button>
            <label className="button">
              Import
              <input type="file" accept="application/json,.json" hidden onChange={(e) => { void doImport(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <button className="danger" onClick={doClear}>Clear save</button>
          </div>
        </section>
      </main>

      {welcome && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="wb">
          <div className="card">
            <h2 id="wb">Welcome back</h2>
            {welcomeText(welcome, MAX_OFFLINE_SECONDS / 3600).map((line, i) => (
              <p key={line} className={i > 0 ? 'muted small' : undefined}>
                {line}
              </p>
            ))}
            <dl>
              <dt>Cash earned</dt>
              <dd>{formatMoney(welcome.cashEarned)}</dd>
              <dt>Dividends</dt>
              <dd>{formatMoney(welcome.dividends)}</dd>
              <dt>Staff income</dt>
              <dd>{formatMoney(welcome.generatorIncome)}</dd>
            </dl>
            <h3>Biggest moves</h3>
            <ul>
              {welcome.moves.map((m) => (
                <li key={m.symbol} className={m.change >= 0 ? 'up' : 'down'}>
                  {m.symbol} {m.change >= 0 ? '+' : ''}
                  {(m.change * 100).toFixed(1)}%
                </li>
              ))}
            </ul>
            <button className="primary" onClick={() => setWelcome(null)}>
              Back to the board
            </button>
          </div>
        </div>
      )}

      {pending && (
        <div className="overlay" role="alertdialog" aria-modal="true" aria-labelledby="cf">
          <div className="card">
            <h2 id="cf">Are you sure?</h2>
            <p>{pending.prompt}</p>
            <div className="actions">
              <button onClick={() => setPending(null)} autoFocus>
                Cancel
              </button>
              <button className={pending.action.kind === 'clear' ? 'danger' : 'primary'} onClick={confirmPending}>
                {pending.action.kind === 'clear' ? 'Clear save' : 'Buy'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
