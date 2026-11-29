const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc']

const grouped = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })

/** Compact number: 1.23K, 4.5M, 7.89B, ... Values under 1,000 keep up to two decimals. */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs < 1000) return sign + trim(abs.toFixed(2))
  let tier = Math.min(Math.floor(Math.log10(abs) / 3), SUFFIXES.length - 1)
  let scaled = abs / 10 ** (tier * 3)
  // Rounding can push 999.99K to 1000K; bump to the next tier instead.
  if (Number(scaled.toFixed(2)) >= 1000 && tier < SUFFIXES.length - 1) {
    tier += 1
    scaled = abs / 10 ** (tier * 3)
  }
  return sign + trim(scaled.toFixed(2)) + SUFFIXES[tier]
}

function trim(s: string): string {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** Money: whole dollars with grouped thousands up to 999,999, then compact suffixes. */
export function formatMoney(n: number): string {
  if (!Number.isFinite(n)) return '$0'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs < 1000) return `${sign}$${abs.toFixed(2)}`
  if (abs < 1_000_000) return `${sign}$${grouped.format(Math.floor(abs))}`
  return `${sign}$${formatCompact(abs)}`
}

/** Share price: always two decimals. */
export function formatPrice(n: number): string {
  return `$${n.toFixed(2)}`
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} h ${m} min`
  if (m > 0) return `${m} min ${sec} s`
  return `${sec} s`
}

/** Time away for the welcome-back line: "5m", or "2h 5m" once it passes an hour. */
export function formatAway(seconds: number): string {
  const totalMin = Math.max(1, Math.round(seconds / 60))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

/** The welcome-back headline, plus a cap note when the offline limit was hit. */
export function welcomeText(w: { awaySeconds: number; cashEarned: number; capped: boolean }, capHours: number): string[] {
  const lines = [`While you were away (${formatAway(w.awaySeconds)}) you earned ${formatMoney(w.cashEarned)}`]
  if (w.capped) lines.push(`Offline earnings are capped at ${capHours} hours.`)
  return lines
}
