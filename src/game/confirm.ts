import { buyNeedsConfirm, type GameState } from './engine'
import { formatMoney } from './format'

export type Pending =
  | { kind: 'buy'; symbol: string; qty: number }
  | { kind: 'clear' }

/** The prompt to show before an action, or null when it can go ahead without asking. */
export function confirmPrompt(state: GameState, action: Pending): string | null {
  if (action.kind === 'clear') return 'Clear your save and start over? This cannot be undone.'
  if (!buyNeedsConfirm(state, action.symbol, action.qty)) return null
  const cost = state.prices[action.symbol] * action.qty
  return `Buy ${action.qty} ${action.symbol} for ${formatMoney(cost)}? That is more than half of your cash.`
}
