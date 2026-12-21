import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useOutletContext } from "react-router-dom"
import {
  AlertTriangle,
  Ban,
  Bug,
  CreditCard,
  Gem,
  Loader2,
  Package,
  RefreshCw,
  Rocket,
  Trophy,
  UserMinus,
  UserPlus,
} from "lucide-react"
import {
  DEV_EVENTS_STREAM_URL,
  devDashboard,
  devEvents,
  type DevBotEvent,
  type DevDashboard,
  type DevKpi,
  type DevMe,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const PERIODS = [
  ["24h", "24 год", "за 24 год"],
  ["7d", "7 днів", "за 7 днів"],
  ["30d", "30 днів", "за 30 днів"],
  ["90d", "90 днів", "за 90 днів"],
  ["all", "Весь час", "за весь час"],
] as const
const REFRESH_MS = 60_000
const UK = "uk-UA"

/** Event kinds shown in the feed: label, colour and icon. */
const EVENT_META: Record<string, { icon: typeof UserPlus; cls: string; label: string }> = {
  install: { icon: UserPlus, cls: "bg-[#8DDAC5]/20 text-[#8DDAC5]", label: "Установки" },
  uninstall: { icon: UserMinus, cls: "bg-[#FFB58A]/20 text-[#FFB58A]", label: "Видалення" },
  premium_purchase: { icon: Gem, cls: "bg-[#FFDA78]/20 text-[#FFDA78]", label: "Premium куплено" },
  premium_cancel: { icon: Ban, cls: "bg-[#FF9AA8]/20 text-[#FF9AA8]", label: "Premium скасовано" },
  payment_failed: { icon: CreditCard, cls: "bg-[#FF9AA8]/20 text-[#FF9AA8]", label: "Платіж не пройшов" },
  refund: { icon: RefreshCw, cls: "bg-[#FFB58A]/20 text-[#FFB58A]", label: "Повернення" },
  template_purchase: { icon: Package, cls: "bg-[#B4A6FF]/25 text-[#DCD3FF]", label: "Шаблон куплено" },
  template_deployed: { icon: Rocket, cls: "bg-[#B4A6FF]/25 text-[#DCD3FF]", label: "Шаблон встановлено" },
  error: { icon: Bug, cls: "bg-[#FF9AA8]/20 text-[#FF9AA8]", label: "Помилки" },
  milestone: { icon: Trophy, cls: "bg-[#FFDA78]/20 text-[#FFDA78]", label: "Досягнення" },
}

export function DevDashboardPage() {
  const me = useOutletContext<DevMe | undefined>()
  const [period, setPeriod] = useState<string>(
    () => localStorage.getItem("dev.period") ?? "7d",
  )
  const [data, setData] = useState<DevDashboard | null>(null)
  const [events, setEvents] = useState<DevBotEvent[]>([])
  const [kindFilter, setKindFilter] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      const [dash, feed] = await Promise.all([
        devDashboard(period),
        devEvents({ limit: 50, kinds: kindFilter }),
      ])
      setData(dash)
      setEvents(feed)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити")
    } finally {
      setRefreshing(false)
    }
  }, [period, kindFilter])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  // Live feed: SSE pushes new rows on top instead of re-polling the list.
  const filterRef = useRef(kindFilter)
  filterRef.current = kindFilter
  useEffect(() => {
    const source = new EventSource(DEV_EVENTS_STREAM_URL, { withCredentials: true })
    source.onmessage = (msg) => {
      try {
        const event = JSON.parse(msg.data) as DevBotEvent
        if (event.kind === "ping") return
        if (filterRef.current.length && !filterRef.current.includes(event.kind)) return
        setEvents((prev) => [event, ...prev].slice(0, 100))
      } catch {
        /* malformed frame — ignore */
      }
    }
    // Browsers reconnect automatically; nothing to do on error.
    return () => source.close()
  }, [])

  function switchPeriod(p: string) {
    localStorage.setItem("dev.period", p)
    setPeriod(p)
  }

  function toggleKind(kind: string) {
    setKindFilter((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
    )
  }

  if (error && !data) {
    return <p className="text-sm text-red-300">{error}</p>
  }

  if (!data) {
    return <DashboardSkeleton />
  }

  const h = data.health
  const k = data.kpis
  const currency = "USD"
  const periodHint = PERIODS.find((p) => p[0] === period)?.[2] ?? ""
  const statusText =
    h.status === "online" ? "Бот онлайн" : h.status === "degraded" ? "Працює з перебоями" : "Бот офлайн"
  const statusTone =
    h.status === "online"
      ? "border-[#8DDAC5]/45 bg-[#8DDAC5]/15 text-[#8DDAC5]"
      : h.status === "degraded"
        ? "border-[#FFB58A]/50 bg-[#FFB58A]/15 text-[#FFB58A]"
        : "border-[#FF9AA8]/50 bg-[#FF9AA8]/15 text-[#FF9AA8]"

  return (
    <div className="lvl-fit space-y-3">
      {/* Header: greeting, bot status, period */}
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="mr-auto flex flex-col">
          <span className="lvl-admin-eyebrow">
            {greeting()}
            {me?.displayName ? `, ${me.displayName}` : ""}
          </span>
          <h1 className="dev-title">Огляд</h1>
        </div>

        <span
          className={cn(
            "inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold",
            statusTone,
          )}
          title={`Запущено ${new Date(h.bootedAt).toLocaleString(UK)} · версія ${h.version} (${h.commit})`}
        >
          <span className="lvl-pulse h-2 w-2 rounded-full bg-current" />
          {statusText}
          <span className="font-normal opacity-80">
            · {formatDuration(h.uptimeMs)} · {h.gatewayPing} мс
          </span>
        </span>

        <div role="group" aria-label="Період" className="lvl-seg">
          {PERIODS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={period === id}
              onClick={() => switchPeriod(id)}
              className={cn(period === id && "on")}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void load()}
          aria-label="Оновити дані"
          title="Оновити дані"
          className="grid h-9 w-9 place-items-center rounded-full border border-white/15 text-[#E6DEFF] hover:border-[#FFDA78] hover:text-[#FFDA78]"
        >
          <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
        </button>
      </header>

      <LevelCard
        servers={k.guilds.value}
        premium={k.premiumActive.value}
        users={k.uniqueUsers.value}
      />

      {/* KPI tiles */}
      <div className="lvl-kpis">
        <KpiCard
          title="Серверів з ботом"
          kpi={k.guilds}
          periodHint={periodHint}
          hint={`охоплення ${k.reach.value.toLocaleString(UK)} учасників`}
          hintTitle="Охоплення — сума учасників усіх серверів. Це не унікальні люди: один користувач рахується на кожному сервері."
        />
        <KpiCard title="Активні Premium" kpi={k.premiumActive} periodHint={periodHint} gold />
        <KpiCard
          title="Дохід на місяць"
          kpi={k.mrrCents}
          periodHint={periodHint}
          format={(v) => formatCents(v, currency)}
          hint="регулярні підписки (MRR)"
        />
        <KpiCard
          title="Конверсія в Premium"
          kpi={k.conversionPercent}
          periodHint={periodHint}
          format={(v) => `${v}%`}
          hint="серверів з Premium"
        />
        <KpiCard title="Установки" kpi={k.installs} periodHint={periodHint} />
        <KpiCard title="Видалення" kpi={k.uninstalls} periodHint={periodHint} invert />
        <KpiCard
          title="Унікальні користувачі"
          kpi={k.uniqueUsers}
          periodHint={periodHint}
          hint="взаємодіяли з ботом"
        />
        <KpiCard title="Виконано команд" kpi={k.commands} periodHint={periodHint} />
      </div>

      {/* Bottom area takes the rest of the screen; each column scrolls inside. */}
      <div className="lvl-fill grid gap-3 lg:grid-cols-[1.25fr_1fr_1fr] lg:grid-rows-[minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <GrowthChart data={data} />
          <HealthCard health={h} />
        </div>
        <EventFeed events={events} kindFilter={kindFilter} onToggleKind={toggleKind} />
        <div className="flex min-h-0 flex-col gap-3">
          <TopServers rows={data.topServers} />
          <ErrorGroups rows={data.errors} />
        </div>
      </div>
    </div>
  )
}

// ── Pieces ────────────────────────────────────────────────

/** Animates a number towards its new value (skipped for reduced motion). */
function useCountUp(target: number, ms = 700): number {
  const [shown, setShown] = useState(0)
  const fromRef = useRef(0)
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const from = fromRef.current
    if (reduce || from === target) {
      fromRef.current = target
      const id = requestAnimationFrame(() => setShown(target))
      return () => cancelAnimationFrame(id)
    }
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      const v = from + (target - from) * eased
      fromRef.current = v
      setShown(t === 1 ? target : v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return shown
}

function KpiCard({
  title,
  kpi,
  hint,
  hintTitle,
  periodHint,
  format,
  invert,
  gold,
}: {
  title: string
  kpi: DevKpi
  hint?: string
  hintTitle?: string
  periodHint: string
  format?: (v: number) => string
  /** For metrics where growth is bad (uninstalls). */
  invert?: boolean
  gold?: boolean
}) {
  const good = invert ? kpi.delta <= 0 : kpi.delta >= 0
  const decimals = Number.isInteger(kpi.value) ? 0 : 1
  const animated = useCountUp(kpi.value)
  const rounded = decimals ? Math.round(animated * 10) / 10 : Math.round(animated)
  const deltaText =
    kpi.delta === 0
      ? "без змін"
      : `${kpi.delta > 0 ? "+" : "−"}${Math.abs(kpi.deltaPercent ?? kpi.delta).toLocaleString(UK)}${
          kpi.deltaPercent !== null ? "%" : ""
        }`
  return (
    <div className={cn("lvl-kpi", gold && "gold")} title={hintTitle}>
      {kpi.sparkline.length > 1 && <Sparkline values={kpi.sparkline} />}
      <p className={cn("truncate text-[12.5px]", gold ? "text-[#FFD66E]" : "text-[#B9AEE8]")}>{title}</p>
      <p className="lvl-display text-[26px] font-bold leading-none text-[#FFF6E6]">
        {format ? format(rounded) : rounded.toLocaleString(UK)}
      </p>
      <p className="truncate text-[11.5px] text-[#B9AEE8]">
        <span
          className={cn(
            "font-semibold",
            kpi.delta === 0 ? "text-[#B9AEE8]" : good ? "text-[#8DDAC5]" : "text-[#FFB58A]",
          )}
        >
          {deltaText}
        </span>{" "}
        {kpi.delta !== 0 && periodHint}
        {hint && <span> · {hint}</span>}
      </p>
    </div>
  )
}

/** Soft area sparkline drawn behind the tile's number. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${26 - ((v - min) / span) * 22}`)
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="lvl-kpi-spark" aria-hidden="true">
      <polygon points={`0,28 ${pts.join(" ")} 100,28`} fill="rgba(255,218,120,0.13)" />
      <polyline points={pts.join(" ")} fill="none" stroke="#FFDA78" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

type Metric = "installs" | "guilds" | "uniqueUsers" | "mrrCents" | "commands"
const METRICS: [Metric, string][] = [
  ["installs", "Установки"],
  ["guilds", "Сервери"],
  ["uniqueUsers", "Користувачі"],
  ["mrrCents", "Дохід"],
  ["commands", "Команди"],
]

function shortDay(day: string): string {
  const d = new Date(`${day}T00:00:00`)
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(UK, { day: "numeric", month: "short" })
}

function GrowthChart({ data }: { data: DevDashboard }) {
  const [metric, setMetric] = useState<Metric>("installs")
  const [hover, setHover] = useState<number | null>(null)
  const rows = data.growth
  const idx = hover !== null && hover < rows.length ? hover : null
  const fmt = (v: number) => (metric === "mrrCents" ? formatCents(v, "USD") : v.toLocaleString(UK))

  const totals = useMemo(
    () => ({
      installs: rows.reduce((s, r) => s + r.installs, 0),
      uninstalls: rows.reduce((s, r) => s + r.uninstalls, 0),
    }),
    [rows],
  )

  const title = metric === "installs" ? "Установки й видалення" : METRICS.find((m) => m[0] === metric)![1]
  const barMax = Math.max(...rows.map((r) => r.installs + r.uninstalls), 1)
  const values = rows.map((r) => r[metric])
  const vMax = Math.max(...values, 1)
  const vMin = Math.min(...values, 0)
  const vSpan = vMax - vMin || 1
  const y = (v: number) => 38 - ((v - vMin) / vSpan) * 34
  const linePts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${y(v)}`)

  return (
    <div className="dev-card flex min-h-[250px] flex-[1_0_auto] flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="dev-title text-base font-semibold text-white">{title}</h2>
        <div className="lvl-seg sm flex-nowrap">
          {METRICS.map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={metric === v}
              onClick={() => {
                setMetric(v)
                setHover(null)
              }}
              className={cn(metric === v && "on")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Readout: totals for the period, or the day under the cursor. */}
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#E6DEFF]">
        {metric === "installs" ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#FFDA78]" />
              Установки <b className="text-[#FFF6E6]">{idx !== null ? rows[idx].installs : totals.installs}</b>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-[#B4A6FF]" />
              Видалення <b className="text-[#FFF6E6]">{idx !== null ? rows[idx].uninstalls : totals.uninstalls}</b>
            </span>
            <span>
              Приріст{" "}
              <b className="text-[#FFF6E6]">
                {signed(idx !== null ? rows[idx].net : totals.installs - totals.uninstalls)}
              </b>
            </span>
          </>
        ) : (
          rows.length > 0 && (
            <span>
              {idx !== null ? "Значення" : "Зараз"}{" "}
              <b className="text-[#FFF6E6]">{fmt(values[idx ?? values.length - 1])}</b>
            </span>
          )
        )}
        <span className="ml-auto text-[#B9AEE8]">
          {idx !== null ? shortDay(rows[idx].day) : "наведи на графік"}
        </span>
      </div>

      {rows.length < 2 ? (
        <p className="grid flex-1 place-items-center text-center text-xs text-white/35">
          Замало історії: графік отримує одну точку на день.
        </p>
      ) : metric === "installs" ? (
        <div
          className="flex min-h-[90px] flex-1 items-end border-b border-white/15"
          style={{ gap: rows.length > 45 ? 1 : rows.length > 20 ? 3 : 6 }}
          onMouseLeave={() => setHover(null)}
        >
          {rows.map((r, i) => (
            <div
              key={r.day}
              className={cn("lvl-bar", idx === i && "on")}
              onMouseEnter={() => setHover(i)}
              title={`${shortDay(r.day)}: +${r.installs} / −${r.uninstalls}`}
            >
              <span
                className="in"
                style={{ height: `${(r.installs / barMax) * 94}%`, animationDelay: `${Math.min(i * 18, 500)}ms` }}
              />
              <span
                className="out"
                style={{
                  height: r.uninstalls ? `${Math.max(3, (r.uninstalls / barMax) * 94)}%` : 2,
                  opacity: r.uninstalls ? 1 : 0.25,
                  animationDelay: `${Math.min(i * 18, 500)}ms`,
                }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div
          className="relative min-h-[90px] flex-1 border-b border-white/15"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const ratio = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
            setHover(Math.round(ratio * (rows.length - 1)))
          }}
        >
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <defs>
              <linearGradient id="lvl-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#FFDA78" stopOpacity="0.38" />
                <stop offset="1" stopColor="#FFDA78" stopOpacity="0" />
              </linearGradient>
            </defs>
            <polygon points={`0,40 ${linePts.join(" ")} 100,40`} fill="url(#lvl-area)" />
            <polyline points={linePts.join(" ")} fill="none" stroke="#FFDA78" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {idx !== null && (
            <>
              <span
                className="pointer-events-none absolute inset-y-0 w-px bg-[#FFF6E6]/40"
                style={{ left: `${(idx / (rows.length - 1)) * 100}%` }}
              />
              <span
                className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#241F45] bg-[#FFDA78]"
                style={{ left: `${(idx / (rows.length - 1)) * 100}%`, top: `${(y(values[idx]) / 40) * 100}%` }}
              />
            </>
          )}
        </div>
      )}

      {rows.length >= 2 && (
        <div className="flex justify-between text-[11px] text-[#B9AEE8]">
          <span>{shortDay(rows[0].day)}</span>
          {rows.length > 4 && <span>{shortDay(rows[Math.floor(rows.length / 2)].day)}</span>}
          <span>{shortDay(rows[rows.length - 1].day)}</span>
        </div>
      )}
    </div>
  )
}

function signed(n: number): string {
  return n > 0 ? `+${n.toLocaleString(UK)}` : n < 0 ? `−${Math.abs(n).toLocaleString(UK)}` : "0"
}

function HealthCard({ health }: { health: DevDashboard["health"] }) {
  const p = health.process
  // Node grows its heap on demand, so heap used/total is always near 100%.
  // Show resident memory against 1 GB instead (half of the droplet's RAM).
  const memPct = Math.round((p.rssMb / 1024) * 100)
  const online = health.status === "online"
  return (
    <div className="dev-card shrink-0 space-y-2.5 p-4">
      <div className="flex items-center gap-3">
        <img src="/brand/star-up.svg" alt="" className="lvl-float h-10 w-10" />
        <div className="min-w-0 flex-1">
          <h2 className="dev-title text-base font-semibold leading-tight text-white">Стан бота</h2>
          <p className={cn("truncate text-[12.5px]", online ? "text-[#8DDAC5]" : "text-[#FFB58A]")}>
            {online ? "Онлайн" : health.status === "degraded" ? "З перебоями" : "Офлайн"} · працює{" "}
            {formatDuration(health.uptimeMs)}
          </p>
        </div>
        <span className="text-right text-[11px] leading-tight text-[#B9AEE8]">
          версія {health.version}
          <br />
          <span className="dev-mono">{health.commit}</span>
        </span>
      </div>

      <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
        <Meter label="Памʼять бота" value={`${p.rssMb} МБ`} percent={memPct} title={`${p.rssMb} МБ з орієнтиру 1 ГБ · heap ${p.heapUsedMb} з ${p.heapTotalMb} МБ`} />
        <Meter label="Процесор" value={`${p.cpuPercent}%`} percent={p.cpuPercent} />
      </div>

      <div className="space-y-1.5 border-t border-white/10 pt-2">
        <Row label="Звʼязок з Discord" value={`${health.gatewayPing} мс`} tone={health.gatewayPing > 400 ? "warn" : "ok"} />
        <Row
          label="База даних"
          value={
            health.database.ok
              ? `працює · ${health.database.activeConnections ?? 0} зʼєдн. · ${health.database.size ?? ""}`
              : `помилка: ${health.database.error ?? ""}`
          }
          tone={health.database.ok ? "ok" : "bad"}
        />
        <Row
          label="Twitch"
          value={
            !health.twitch.configured
              ? "не налаштовано"
              : `${health.twitch.tracked ?? 0} каналів · ${health.twitch.live ?? 0} наживо${
                  health.twitch.webhookConfigured ? "" : " · немає вебхука"
                }`
          }
          tone={!health.twitch.configured ? "muted" : health.twitch.webhookConfigured ? "ok" : "bad"}
        />
        {health.shards.length > 1 &&
          health.shards.map((s) => (
            <Row
              key={s.id}
              label={`Шард #${s.id}`}
              value={`${s.status === 0 ? "готовий" : `статус ${s.status}`} · ${s.ping} мс · ${s.guilds} серв.`}
              tone={s.status === 0 ? "ok" : "warn"}
            />
          ))}
      </div>
    </div>
  )
}

function Meter({ label, value, percent, title }: { label: string; value: string; percent: number; title?: string }) {
  const pct = Math.min(100, Math.max(3, percent))
  return (
    <div className="flex flex-col gap-1 text-[12.5px]" title={title}>
      <span className="flex justify-between">
        <span className="text-[#B9AEE8]">{label}</span>
        <span className="text-[#FFF6E6]">{value}</span>
      </span>
      <span className="lvl-meter">
        <span className={cn(percent > 85 && "hot")} style={{ width: `${pct}%` }} />
      </span>
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone: "ok" | "warn" | "bad" | "muted" }) {
  return (
    <div className="flex items-baseline gap-3 text-[12.5px]">
      <span className="text-[#B9AEE8]">{label}</span>
      <span
        className={cn(
          "ml-auto text-right",
          tone === "ok" && "text-[#8DDAC5]",
          tone === "warn" && "text-[#FFB58A]",
          tone === "bad" && "text-[#FF9AA8]",
          tone === "muted" && "text-[#B9AEE8]",
        )}
      >
        {value}
      </span>
    </div>
  )
}

function EventFeed({
  events,
  kindFilter,
  onToggleKind,
}: {
  events: DevBotEvent[]
  kindFilter: string[]
  onToggleKind: (kind: string) => void
}) {
  return (
    <div className="dev-card flex min-h-0 flex-col p-4">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="dev-title text-base font-semibold text-white">Останні події</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#8DDAC5]/15 px-2 py-0.5 text-[11px] font-semibold text-[#8DDAC5]">
          <span className="lvl-pulse h-1.5 w-1.5 rounded-full bg-current" />
          наживо
        </span>
      </div>

      <div className="mb-2 flex flex-wrap gap-1">
        {Object.entries(EVENT_META).map(([kind, meta]) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kindFilter.includes(kind)}
            onClick={() => onToggleKind(kind)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-[11px]",
              kindFilter.includes(kind)
                ? "border-[#241F45] bg-[#FFDA78] font-semibold text-[#241F45]"
                : "border-white/15 text-[#D3C9F7] hover:border-[#FFDA78]/60 hover:text-[#FFF6E6]",
            )}
          >
            {meta.label}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <p className="grid flex-1 place-items-center py-6 text-center text-xs text-white/35">
          {kindFilter.length ? "Таких подій немає." : "Подій ще немає."}
        </p>
      ) : (
        <div className="lvl-inner-scroll pr-1">
          {events.map((e) => {
            const meta = EVENT_META[e.kind] ?? EVENT_META.error
            const Icon = meta.icon
            return (
              <div key={e.id} className="lvl-feed-item">
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", meta.cls)}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-[#E6DEFF]">{describe(e)}</p>
                <span className="shrink-0 whitespace-nowrap text-[11px] text-[#B9AEE8]">{timeAgo(e.createdAt)}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function TopServers({ rows }: { rows: DevDashboard["topServers"] }) {
  const max = Math.max(...rows.map((r) => r.members), 1)
  return (
    <div className="dev-card flex min-h-0 flex-[2_1_0] flex-col p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="dev-title text-base font-semibold text-white">Найбільші сервери</h2>
        <Link to="/dev/servers" className="text-[12.5px] text-[#FFD66E] hover:underline">
          Усі сервери
        </Link>
      </div>
      <div className="lvl-inner-scroll space-y-0.5 pr-1">
        {rows.map((s, i) => (
          <div key={s.guildId} className="lvl-rank" title={`ID ${s.guildId}`}>
            <span className="bar" style={{ width: `${Math.max(2, (s.members / max) * 100)}%` }} />
            <span className={cn("num", i < 3 && "top")}>{i + 1}</span>
            {s.iconUrl ? (
              <img src={s.iconUrl} alt="" className="h-6 w-6 shrink-0 rounded-lg" />
            ) : (
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/10 text-[10px] font-semibold text-[#DCD3FF]">
                {s.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#FFF6E6]">{s.name}</span>
            {s.premium && (
              <span className="shrink-0 rounded-full bg-[#FFDA78] px-2 py-px text-[10.5px] font-semibold text-[#241F45]">
                {s.premiumSource === "manual" ? "Подарунок" : "Premium"}
              </span>
            )}
            <span className="shrink-0 text-[12.5px] font-semibold text-[#E6DEFF]">
              {s.members.toLocaleString(UK)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ErrorGroups({ rows }: { rows: DevDashboard["errors"] }) {
  return (
    <div className="dev-card flex min-h-0 flex-[1_1_0] flex-col p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="dev-title flex items-center gap-2 text-base font-semibold text-white">
          Помилки
          {rows.length > 0 && (
            <span className="rounded-full bg-[#FF9AA8]/20 px-2 py-px text-[11px] font-semibold text-[#FF9AA8]">
              {rows.reduce((s, g) => s + g.count, 0)}
            </span>
          )}
        </h2>
        <Link to="/dev/logs" className="text-[12.5px] text-[#FFD66E] hover:underline">
          Усі логи
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="grid flex-1 place-items-center py-3 text-center text-xs text-[#8DDAC5]">
          За цей період помилок немає 🎉
        </p>
      ) : (
        <div className="lvl-inner-scroll space-y-1.5 pr-1">
          {rows.map((g) => (
            <div key={`${g.type}-${g.module}`} className="flex items-center gap-2 text-[12.5px]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#FF9AA8]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[#FFF6E6]">
                  {g.type} <span className="text-[#B9AEE8]">· модуль {g.module}</span>
                </p>
                <p className="text-[11px] text-[#B9AEE8]">
                  {g.guilds > 0 ? `${g.guilds} серв. · ` : ""}востаннє {timeAgo(g.last)}
                </p>
              </div>
              <span className="shrink-0 font-semibold text-[#E6DEFF]">×{g.count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DashboardSkeleton() {
  const bar = "animate-pulse rounded-2xl border border-white/5 bg-white/[0.03]"
  return (
    <div className="space-y-3">
      <div className={cn(bar, "h-14")} />
      <div className={cn(bar, "h-24")} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className={cn(bar, "h-20")} />
        ))}
      </div>
      <div className="grid place-items-center py-4">
        <Loader2 className="h-4 w-4 animate-spin text-white/30" />
      </div>
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────

function greeting(): string {
  const h = new Date().getHours()
  if (h >= 5 && h < 12) return "Доброго ранку"
  if (h >= 12 && h < 18) return "Добрий день"
  if (h >= 18 && h < 23) return "Добрий вечір"
  return "Доброї ночі"
}

const SOURCE_UK: Record<string, string> = { direct: "напряму", unknown: "невідомо" }
const REASON_UK: Record<string, string> = {
  cancellation_requested: "на запит клієнта",
  payment_failed: "платіж не пройшов",
  manual: "вручну",
  expired: "закінчився термін",
}

/** One sentence per event kind. */
function describe(e: DevBotEvent): ReactNode {
  const guild = <b>{e.guildName ?? e.guildId ?? "невідомий сервер"}</b>
  const user = <b>{e.userTag ?? e.userId ?? "хтось"}</b>
  const money = e.amount != null ? formatCents(e.amount, e.currency ?? "USD") : ""
  const meta = e.meta ?? {}
  switch (e.kind) {
    case "install":
      return (
        <>
          {user} додав бота на {guild}
          {e.memberCount ? ` · ${e.memberCount.toLocaleString(UK)} учасників` : ""}
          {e.source ? ` · джерело: ${SOURCE_UK[e.source] ?? e.source}` : ""}
        </>
      )
    case "uninstall":
      return (
        <>
          Бота видалено з {guild}
          {meta.installedForDays ? ` · був встановлений ${String(meta.installedForDays)} дн` : ""}
        </>
      )
    case "premium_purchase":
      return (
        <>
          Premium {meta.renewal ? "продовжено" : "куплено"} на {guild}
          {money && ` · ${money}`}
        </>
      )
    case "premium_cancel":
      return (
        <>
          Premium скасовано на {guild}
          {meta.reason ? ` · ${REASON_UK[String(meta.reason)] ?? String(meta.reason)}` : ""}
        </>
      )
    case "payment_failed":
      return (
        <>
          Платіж не пройшов · {guild}
          {money && ` · ${money}`}
          {meta.attempt ? ` · спроба ${String(meta.attempt)}` : ""}
        </>
      )
    case "refund":
      return (
        <>
          Повернення {money} · {user}
        </>
      )
    case "template_purchase":
      return (
        <>
          {user} купив <b>{String(meta.productName ?? "шаблон")}</b>
          {money && ` · ${money}`}
        </>
      )
    case "template_deployed":
      return <>Шаблон встановлено на {guild}</>
    case "error":
      return (
        <>
          Помилка <b>{String(meta.type ?? "Error")}</b> · модуль {String(meta.module ?? "невідомий")}
          {meta.message ? ` · ${String(meta.message).slice(0, 80)}` : ""}
        </>
      )
    case "milestone":
      return <>Досягнуто ціль — {String(meta.label ?? "")}</>
    default:
      return e.kind
  }
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return "щойно"
  if (m < 60) return `${m} хв тому`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} год тому`
  return `${Math.floor(h / 24)} дн тому`
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000)
  const d = Math.floor(totalMinutes / 1440)
  const h = Math.floor((totalMinutes % 1440) / 60)
  const m = totalMinutes % 60
  if (d) return `${d} дн ${h} год`
  if (h) return `${h} год ${m} хв`
  return `${m} хв`
}

/** Server-count milestones; the level is how many of them are behind us. */
const LEVEL_STEPS = [25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 10000]
const PREMIUM_GOALS = [10, 25, 50, 100, 250, 500, 1000]
const USER_GOALS = [100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000]

/**
 * Business "level" in the brand's XP style: live server count against the
 * next milestone, plus the next goals. Pure presentation over dashboard KPIs.
 */
function LevelCard({ servers, premium, users }: { servers: number; premium: number; users: number }) {
  const level = LEVEL_STEPS.filter((s) => servers >= s).length
  const next = LEVEL_STEPS[level] ?? null
  const pct = next ? Math.min(100, Math.round((servers / next) * 100)) : 100
  // Show a window of milestones around the current position.
  const from = Math.max(0, Math.min(level - 4, LEVEL_STEPS.length - 7))
  const shown = LEVEL_STEPS.slice(from, from + 7)
  const premiumGoal = PREMIUM_GOALS.find((g) => premium < g) ?? premium
  const userGoal = USER_GOALS.find((g) => users < g) ?? users

  // Fill the bar from zero on first paint.
  const [filled, setFilled] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setFilled(true))
    return () => cancelAnimationFrame(id)
  }, [])

  return (
    <section
      aria-label="Рівень бізнесу"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-3xl border-2 border-[#FFDA78]/55 bg-gradient-to-br from-[#FFDA78]/15 to-white/[0.03] px-5 py-3"
    >
      <div className="lvl-float relative h-[68px] w-[68px] shrink-0">
        <img src="/brand/star-up.svg" alt="" className="h-full w-full object-contain" />
        <span className="lvl-display absolute -left-2 -top-1 -rotate-12 rounded-full border-2 border-[#241F45] bg-[#FFDA78] px-2.5 text-sm font-bold text-[#241F45]">
          LvL {level}
        </span>
      </div>

      <div className="flex min-w-0 flex-[3_1_360px] flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold leading-tight text-[#FFF6E6]">
            Рівень {level}{" "}
            <span className="text-[#FFDA78]">
              · {servers.toLocaleString(UK)}
              {next ? ` з ${next.toLocaleString(UK)} серверів` : " серверів"}
            </span>
          </h2>
          {next && (
            <span className="text-sm text-[#E6DEFF]">
              До рівня {level + 1} лишилось{" "}
              <b className="text-[#FFF6E6]">{(next - servers).toLocaleString(UK)}</b>
            </span>
          )}
        </div>
        <div className="lvl-xp" role="img" aria-label={`Прогрес до наступного рівня: ${pct}%`}>
          <span className="lvl-xp-fill" style={{ width: `${filled ? pct : 0}%` }} />
        </div>
        <div className="flex justify-between gap-1.5 text-[11px] leading-tight text-[#E6DEFF]">
          {shown.map((s) => {
            const done = servers >= s
            const isNext = s === next
            return (
              <span
                key={s}
                className={cn(
                  "flex flex-col items-center gap-0.5",
                  isNext && "font-semibold text-[#FFDA78]",
                  !done && !isNext && "text-[#B9AEE8]",
                )}
              >
                <img
                  src="/brand/star-plain.svg"
                  alt=""
                  className={cn("h-4 w-4", isNext && "lvl-twinkle")}
                  style={{ opacity: done ? 1 : isNext ? 0.7 : 0.25 }}
                />
                {s.toLocaleString(UK)}
                {isNext && " · далі"}
              </span>
            )
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
        <span className="lvl-admin-eyebrow">Наступні цілі</span>
        <Goal label="Активні Premium" value={premium} goal={premiumGoal} filled={filled} />
        <Goal label="Унікальні користувачі" value={users} goal={userGoal} filled={filled} />
      </div>
    </section>
  )
}

function Goal({ label, value, goal, filled }: { label: string; value: number; goal: number; filled: boolean }) {
  const pct = goal ? Math.min(100, Math.round((value / goal) * 100)) : 100
  return (
    <div className="flex flex-col gap-1 text-[12.5px]">
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="text-[#E6DEFF]">
          {value.toLocaleString(UK)} з {goal.toLocaleString(UK)}
        </span>
      </span>
      <span className="lvl-meter">
        <span style={{ width: `${filled ? Math.max(3, pct) : 0}%` }} />
      </span>
    </div>
  )
}
