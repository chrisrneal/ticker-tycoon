import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GENERATORS,
  IPO_THRESHOLD,
  MAX_OFFLINE_SECONDS,
  TICKERS,
  buy,
  canIpo,
  dividendDue,
  generatorCost,
  generatorIncome,
  hireGenerator,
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
import { formatCompact, formatDuration, formatMoney, formatPrice } from './game/format'
import { clearSave, deserialize, loadSave, serialize, writeSave } from './game/save'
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
  const stateRef = useRef(state)
  stateRef.current = state

  // Catch up to the wall clock every second; long gaps (a backgrounded tab) get a summary too.
  useEffect(() => {
    const id = setInterval(() => {
      const r = resume(stateRef.current, Date.now())
      setState(r.state)
      if (r.welcome) setWelcome(r.welcome)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  // Autosave.
  useEffect(() => {
    const save = () => writeSave(stateRef.current)
    const id = setInterval(save, 5000)
    window.addEventListener('beforeunload', save)
    document.addEventListener('visibilitychange', save)
    return () => {
      clearInterval(id)
      window.removeEventListener('beforeunload', save)
      document.removeEventListener('visibilitychange', save)
    }
  }, [])

  const act = useCallback((fn: (s: GameState) => ActionResult, ok = '') => {
    const r = fn(stateRef.current)
    if (r.ok) {
      stateRef.current = r.state
      setState(r.state)
      setMessage(ok)
    } else {
      setMessage(r.error)
    }
  }, [])

  const amount = (symbol: string, mode: 'buy' | 'sell') => {
    if (qty !== 'max') return qty
    return mode === 'buy' ? maxBuyable(state, symbol) : state.shares[symbol] ?? 0
  }

  const doIpo = () => {
    if (!canIpo(state)) return
    if (!window.confirm('IPO your fund? Cash, shares and staff reset. You keep a permanent +10% Fund Reputation bonus.')) return
    act(ipo, 'Your fund is now public.')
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

  const doClear = () => {
    if (!window.confirm('Clear your save and start over? This cannot be undone.')) return
    clearSave()
    const fresh = newGame(Date.now())
    stateRef.current = fresh
    setState(fresh)
    setWelcome(null)
    setMessage('Save cleared.')
  }

  const worth = netWorth(state)
  const mult = multiplier(state.ipos)

  return (
    <>
      <header className="bar">
        <div>
          <span className="label">Cash</span>
          <strong>{formatMoney(state.cash)}</strong>
        </div>
        <div>
          <span className="label">Net worth</span>
          <strong>{formatMoney(worth)}</strong>
        </div>
        <div>
          <span className="label">Income</span>
          <strong>{formatMoney(generatorIncome(state))}/s</strong>
        </div>
      </header>

      <main>
        <h1>Ticker Tycoon</h1>
        <p className="live" role="status">{message}</p>

        <section aria-labelledby="board">
          <h2 id="board">Market</h2>
          <div className="qty" role="group" aria-label="Trade size">
            {QTYS.map((q) => (
              <button key={q} className={q === qty ? 'on' : ''} onClick={() => setQty(q)}>
                {q === 'max' ? 'Max' : q}
              </button>
            ))}
          </div>
          <ul className="tickers">
            {TICKERS.map((t) => {
              const h = state.history[t.symbol]
              const prev = h.length > 1 ? h[h.length - 2] : h[0]
              const price = state.prices[t.symbol]
              const held = state.shares[t.symbol] ?? 0
              return (
                <li key={t.symbol}>
                  <div className="row">
                    <div>
                      <strong>{t.symbol}</strong> <span className="muted">{t.name}</span>
                      <div className="muted small">{t.sector} · held {formatCompact(held)}</div>
                    </div>
                    <Sparkline values={h} />
                    <div className={`price ${price >= prev ? 'up' : 'down'}`}>{formatPrice(price)}</div>
                  </div>
                  <div className="actions">
                    <button onClick={() => act((s) => buy(s, t.symbol, amount(t.symbol, 'buy')))}>Buy</button>
                    <button onClick={() => act((s) => sell(s, t.symbol, amount(t.symbol, 'sell')))}>Sell</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="news">
          <h2 id="news">News</h2>
          <ul className="news">
            {state.headlines.map((h, i) => (
              <li key={`${i}-${h}`}>{h}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="staff">
          <h2 id="staff">Staff</h2>
          <p className="muted small">
            Dividends: about {formatMoney(dividendDue(state))} per payout. Fund Reputation ×{mult.toFixed(1)}.
          </p>
          <ul className="staff">
            {GENERATORS.map((g) => {
              const level = state.generators[g.id]
              const cost = generatorCost(g.id, level)
              return (
                <li key={g.id}>
                  <div>
                    <strong>{g.name}</strong> <span className="muted">level {level}</span>
                    <div className="muted small">
                      {g.blurb} {formatMoney(g.perSecond * mult)}/s each
                    </div>
                  </div>
                  <button disabled={cost > state.cash} onClick={() => act((s) => hireGenerator(s, g.id))}>
                    {level === 0 ? 'Hire' : 'Upgrade'} · {formatMoney(cost)}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section aria-labelledby="ipo">
          <h2 id="ipo">IPO your fund</h2>
          <p>
            IPOs so far: <strong>{state.ipos}</strong> · Fund Reputation <strong>×{mult.toFixed(1)}</strong>
          </p>
          <p className="muted small">
            Unlocks at {formatMoney(IPO_THRESHOLD)} net worth. Resets cash, shares and staff for +10% income and dividends,
            permanently.
          </p>
          <button className="primary" disabled={!canIpo(state)} onClick={doIpo}>
            IPO your fund
          </button>
        </section>

        <section aria-labelledby="save">
          <h2 id="save">Save</h2>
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
            <p>You were away for {formatDuration(welcome.awaySeconds)}.</p>
            {welcome.capped && (
              <p className="muted small">Only the first {MAX_OFFLINE_SECONDS / 3600} hours were counted.</p>
            )}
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
    </>
  )
}
