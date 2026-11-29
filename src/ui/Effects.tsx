import { useEffect, useRef, useState } from 'react'
import { countUpValue } from '../game/effects'

/** A number that counts up (or down) to its new value instead of jumping. */
export function CountUp({ value, format, reduced }: { value: number; format: (n: number) => string; reduced: boolean }) {
  const [shown, setShown] = useState(value)
  const shownRef = useRef(value)
  shownRef.current = shown

  useEffect(() => {
    const from = shownRef.current
    if (from === value) return
    if (reduced) {
      setShown(value)
      return
    }
    const t0 = performance.now()
    let raf = 0
    const frame = (now: number) => {
      setShown(countUpValue(from, value, now - t0, reduced))
      if (now - t0 < 450) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [value, reduced])

  return <>{format(shown)}</>
}

export interface Float {
  id: number
  text: string
}

/** Floating "+$" labels. Each removes itself once its animation ends. */
export function FloatLayer({ floats, onDone }: { floats: Float[]; onDone: (id: number) => void }) {
  return (
    <div className="floats" aria-hidden="true">
      {floats.map((f) => (
        <span key={f.id} className="float" onAnimationEnd={() => onDone(f.id)}>
          {f.text}
        </span>
      ))}
    </div>
  )
}
