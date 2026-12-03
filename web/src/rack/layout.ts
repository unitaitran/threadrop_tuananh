export interface Rect { x: number; y: number; w: number; h: number }

/** cubic-bezier(x1,y1,x2,y2) như CSS — giải x→t bằng Newton + chia đôi */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const bx = (t: number) => ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t
  const by = (t: number) => ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t
  const dx = (t: number) => (3 * (1 - 3 * x2 + 3 * x1) * t + 2 * (3 * x2 - 6 * x1)) * t + 3 * x1
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 6; i++) {
      const e = bx(t) - x
      const d = dx(t)
      if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break
      t -= e / d
    }
    let lo = 0, hi = 1
    for (let i = 0; i < 20 && Math.abs(bx(t) - x) > 1e-5; i++) {
      if (bx(t) < x) lo = t; else hi = t
      t = (lo + hi) / 2
    }
    return by(t)
  }
}

export const EASE_SLIDE = [0.76, 0, 0.24, 1] as const
export const EASE_COPY = [0.22, 1, 0.36, 1] as const
