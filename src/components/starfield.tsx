import { useEffect, useRef } from "react"

const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

/** Twinkling, slowly rising stars behind brand heroes (landing, offer pages). Pauses off-screen. */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    const cx = cv?.getContext("2d")
    if (!cv || !cx) return
    const still = reduceMotion()
    let W = 0
    let H = 0
    let raf = 0
    let visible = true
    let stars: { x: number; y: number; r: number; p: number; s: number; v: number }[] = []
    const size = () => {
      const r = cv.getBoundingClientRect()
      const d = Math.min(window.devicePixelRatio || 1, 2)
      W = r.width
      H = r.height
      cv.width = W * d
      cv.height = H * d
      cx.setTransform(d, 0, 0, d, 0, 0)
      stars = Array.from({ length: Math.round((W * H) / 5200) }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.4 + 0.3,
        p: Math.random() * 6.28,
        s: 0.4 + Math.random() * 1.2,
        v: 0.05 + Math.random() * 0.15,
      }))
    }
    const draw = (ts: number) => {
      cx.clearRect(0, 0, W, H)
      for (const s of stars) {
        cx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(s.p + (ts / 1000) * s.s))
        cx.fillStyle = s.r > 1.3 ? "#FFE7A3" : "#E6DEFF"
        cx.beginPath()
        cx.arc(s.x, s.y, s.r, 0, 6.283)
        cx.fill()
        if (!still) {
          s.y -= s.v
          if (s.y < -2) {
            s.y = H + 2
            s.x = Math.random() * W
          }
        }
      }
      cx.globalAlpha = 1
      if (!still && visible) raf = requestAnimationFrame(draw)
    }
    size()
    raf = requestAnimationFrame(draw)
    const io = new IntersectionObserver(([e]) => {
      const was = visible
      visible = e.isIntersecting
      if (visible && !was && !still) raf = requestAnimationFrame(draw)
    })
    io.observe(cv)
    window.addEventListener("resize", size)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener("resize", size)
    }
  }, [])
  return <canvas ref={ref} className="stars" aria-hidden="true" />
}
