import { soundAllowed } from '../game/effects'

export type Cue = 'cash' | 'buy' | 'levelup' | 'milestone'

const NOTES: Record<Cue, number[]> = {
  cash: [880],
  buy: [520, 660],
  levelup: [523, 659, 784],
  milestone: [659, 784, 988, 1319],
}

let ctx: AudioContext | null = null

/** Plays a short synthesised cue. Does nothing unless sound has been switched on. */
export function playCue(cue: Cue, soundOn: boolean): void {
  if (!soundAllowed(soundOn)) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const start = ctx.currentTime
    NOTES[cue].forEach((freq, i) => {
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t0 = start + i * 0.07
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(t0)
      osc.stop(t0 + 0.18)
    })
  } catch {
    // Audio can be blocked or unavailable; the game stays silent.
  }
}
