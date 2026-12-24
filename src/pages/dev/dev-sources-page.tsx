import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { devSources, type SourcesReport } from "@/lib/api"
import { cn } from "@/lib/utils"

const PERIODS = [7, 30, 90] as const
const NAMES: Record<string, string> = {
  direct: "Без мітки (каталог Discord, пряме посилання)",
  site: "Кнопка на сайті, прямий захід",
  other: "Інше",
}

/** Where visitors and installs come from (ideas 24.12.2026, item 4). Counters only, no people. */
export function DevSourcesPage() {
  const [days, setDays] = useState<number>(30)
  const [res, setRes] = useState<{ days: number; data?: SourcesReport; error?: string } | null>(null)
  useEffect(() => {
    let alive = true
    devSources(days)
      .then((data) => alive && setRes({ days, data }))
      .catch((e: Error) => alive && setRes({ days, error: e.message }))
    return () => {
      alive = false
    }
  }, [days])
  const now = res?.days === days ? res : null
  const d = now?.data
  const f = d?.funnel
  const pct = (n: number) => (f?.installed ? `${Math.round((n / f.installed) * 100)}%` : "—")
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="dev-title text-lg font-semibold text-white">Звідки приходять люди</h1>
          <p className="mt-0.5 text-xs text-white/45">Лише лічильники за день: без cookies, IP та імен.</p>
        </div>
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button key={p} type="button" onClick={() => setDays(p)} className={cn("rounded-lg px-3 py-1.5 text-xs", p === days ? "bg-[#FFDA78] font-semibold text-black" : "border border-white/10 text-white/60 hover:bg-white/5")}>
              {p} днів
            </button>
          ))}
        </div>
      </div>
      {now?.error && <p className="text-sm text-red-300">{now.error}</p>}
      {!now && <Loader2 className="h-5 w-5 animate-spin text-white/40" />}
      {d && f && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Додали бота", String(f.installed), "серверів"],
              ["Прибрали за годину", String(f.left_hour), pct(f.left_hour)],
              ["Прибрали за добу", String(f.left_day), pct(f.left_day)],
              ["Прибрали за весь час", String(f.left_any), pct(f.left_any)],
            ].map(([a, b, c]) => (
              <div key={a} className="dev-card p-4">
                <p className="text-xs text-white/50">{a}</p>
                <p className="mt-1 text-2xl font-bold text-white">
                  {b} <span className="text-sm font-normal text-white/45">{c}</span>
                </p>
              </div>
            ))}
          </div>
          <div className="dev-card overflow-x-auto p-4">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-white/45">
                <tr>
                  <th className="pb-2 font-medium">Джерело</th>
                  <th className="pb-2 text-right font-medium">Візити</th>
                  <th className="pb-2 text-right font-medium">Натиснули «Додати»</th>
                  <th className="pb-2 text-right font-medium">Встановлення</th>
                </tr>
              </thead>
              <tbody className="text-white/80">
                {d.sources.map((s) => (
                  <tr key={s.source} className="border-t border-white/5">
                    <td className="py-2 pr-3">{NAMES[s.source] ?? s.source}</td>
                    <td className="py-2 text-right tabular-nums">{s.visits}</td>
                    <td className="py-2 text-right tabular-nums">{s.clicks}</td>
                    <td className="py-2 text-right tabular-nums">{s.installs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!d.sources.length && <p className="text-sm text-white/40">Даних ще немає.</p>}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="dev-card p-4 text-sm text-white/80">
              <p className="mb-2 text-xs text-white/45">Куди заходять</p>
              {d.pages.map((p) => (
                <p key={p.path} className="flex justify-between gap-3 border-t border-white/5 py-1.5">
                  <span className="truncate">{p.path === "/other" ? "Панель та інші сторінки" : p.path}</span>
                  <span className="tabular-nums">{p.visits}</span>
                </p>
              ))}
            </div>
            <div className="dev-card p-4 text-sm text-white/70">
              <p className="mb-2 text-xs text-white/45">Посилання з міткою</p>
              <p>Для реклами й каталогів став таке посилання, а слово в кінці міняй:</p>
              <p className="dev-mono mt-2 select-all break-all text-[#FFDA78]">https://lvl-up.bot/api/add?src=topgg</p>
              <p className="mt-2">На головну сторінку:</p>
              <p className="dev-mono mt-2 select-all break-all text-[#FFDA78]">https://lvl-up.bot/?src=tiktok</p>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
