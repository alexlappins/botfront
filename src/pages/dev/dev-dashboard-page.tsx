import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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
  ServerCrash,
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
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const PERIODS = ["24h", "7d", "30d", "90d", "all"] as const
const REFRESH_MS = 60_000

/** Event kinds shown in the feed, with their colour and icon. */
const EVENT_META: Record<string, { icon: typeof UserPlus; cls: string }> = {
  install: { icon: UserPlus, cls: "bg-emerald-500/15 text-emerald-400" },
  uninstall: { icon: UserMinus, cls: "bg-white/10 text-white/50" },
  premium_purchase: { icon: Gem, cls: "bg-amber-500/15 text-amber-300" },
  premium_cancel: { icon: Ban, cls: "bg-red-500/15 text-red-400" },
  payment_failed: { icon: CreditCard, cls: "bg-red-500/15 text-red-400" },
  refund: { icon: RefreshCw, cls: "bg-orange-500/15 text-orange-300" },
  template_purchase: { icon: Package, cls: "bg-violet-500/15 text-violet-300" },
  template_deployed: { icon: Rocket, cls: "bg-cyan-500/15 text-cyan-300" },
  error: { icon: Bug, cls: "bg-red-500/15 text-red-400" },
  milestone: { icon: Trophy, cls: "bg-amber-500/15 text-amber-300" },
}

export function DevDashboardPage() {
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
      setError(e instanceof Error ? e.message : "Failed to load")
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
  const currency = "USD"

  return (
    <div className="lvl-fit space-y-3">
      {/* Status bar */}
      <div className="dev-card flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "h-2.5 w-2.5 rounded-full",
              h.status === "online"
                ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.9)]"
                : h.status === "degraded"
                  ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,.9)]"
                  : "bg-red-500",
            )}
          />
          <span className="dev-title text-sm font-semibold capitalize text-white">{h.status}</span>
        </div>
        <Stat label="Працює" value={formatDuration(h.uptimeMs)} />
        <Stat label="Затримка" value={`${h.gatewayPing} ms`} />
        <Stat label="Версія" value={h.version} mono />
        <Stat label="Коміт" value={h.commit} mono />
        <Stat label="Оновлено" value={new Date(h.bootedAt).toLocaleString()} />
        <div className="ml-auto flex flex-wrap gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => switchPeriod(p)}
              className={cn(
                "rounded-lg border px-2.5 py-1 text-xs font-medium",
                period === p
                  ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                  : "border-white/10 text-white/55 hover:bg-white/5",
              )}
            >
              {p}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
        >
          <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
          Оновити
        </button>
      </div>

      <LevelCard servers={data.kpis.guilds.value} premium={data.kpis.premiumActive.value} />

      {/* KPI row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 min-[1700px]:grid-cols-8">
        <KpiCard
          title="Сервери"
          kpi={data.kpis.guilds}
          hint={`охоплення ${data.kpis.reach.value.toLocaleString("uk-UA")}`}
          hintTitle="Охоплення — сума учасників усіх серверів. Це не унікальні люди: один користувач рахується на кожному сервері."
        />
        <KpiCard title="Унікальні користувачі" kpi={data.kpis.uniqueUsers} hint="взаємодіяли з ботом" />
        <KpiCard title="Установки" kpi={data.kpis.installs} />
        <KpiCard title="Видалення" kpi={data.kpis.uninstalls} invert />
        <KpiCard title="Активні Premium" kpi={data.kpis.premiumActive} />
        <KpiCard title="MRR" kpi={data.kpis.mrrCents} format={(v) => formatCents(v, currency)} />
        <KpiCard title="Free → Premium" kpi={data.kpis.conversionPercent} format={(v) => `${v}%`} />
        <KpiCard title="Команди" kpi={data.kpis.commands} />
      </div>

      {/* Bottom area takes the rest of the screen; each column scrolls inside. */}
      <div className="lvl-fill grid gap-3 lg:grid-cols-[1.25fr_1fr_1fr] lg:grid-rows-[minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <GrowthChart data={data} />
          <HealthCard health={h} />
        </div>
        <EventFeed
          events={events}
          kindFilter={kindFilter}
          onToggleKind={toggleKind}
        />
        <div className="flex min-h-0 flex-col gap-3">
          <TopServers rows={data.topServers} />
          <ErrorGroups rows={data.errors} />
        </div>
      </div>
    </div>
  )
}

// ── Pieces ────────────────────────────────────────────────

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-white/35">{label}</p>
      <p className={cn("text-sm text-white/85", mono && "dev-mono")}>{value}</p>
    </div>
  )
}

function KpiCard({
  title,
  kpi,
  hint,
  hintTitle,
  format,
  invert,
}: {
  title: string
  kpi: DevKpi
  hint?: string
  hintTitle?: string
  format?: (v: number) => string
  /** For metrics where growth is bad (uninstalls). */
  invert?: boolean
}) {
  const good = invert ? kpi.delta <= 0 : kpi.delta >= 0
  return (
    <div className="dev-card px-4 py-2.5" title={hintTitle}>
      <p className="truncate text-[10px] uppercase tracking-wider text-white/35">{title}</p>
      <div className="mt-0.5 flex items-baseline gap-2">
        <p className="dev-mono text-xl font-semibold text-white">
          {format ? format(kpi.value) : kpi.value.toLocaleString()}
        </p>
        {kpi.delta !== 0 && (
          <span className={cn("dev-mono text-xs", good ? "text-emerald-400" : "text-red-400")}>
            {kpi.delta > 0 ? "↑" : "↓"}
            {Math.abs(kpi.deltaPercent ?? kpi.delta)}
            {kpi.deltaPercent !== null ? "%" : ""}
          </span>
        )}
        {kpi.sparkline.length > 1 && (
          <span className="ml-auto block w-16 shrink-0 self-center">
            <Sparkline values={kpi.sparkline} />
          </span>
        )}
      </div>
      {hint && <p className="truncate text-[10px] text-white/30">{hint}</p>}
    </div>
  )
}

/** Inline SVG sparkline — no chart library for eight tiny graphs. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 26}`)
    .join(" ")
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-6 w-full">
      <polyline points={points} fill="none" stroke="#FFDA78" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function GrowthChart({ data }: { data: DevDashboard }) {
  const [metric, setMetric] = useState<"installs" | "guilds" | "uniqueUsers" | "mrrCents" | "commands">(
    "installs",
  )
  const rows = data.growth
  const series = useMemo(() => {
    if (metric === "installs") {
      return [
        { key: "installs", color: "#34d399", values: rows.map((r) => r.installs) },
        { key: "uninstalls", color: "#f87171", values: rows.map((r) => r.uninstalls) },
        { key: "net", color: "#FFDA78", values: rows.map((r) => r.net) },
      ]
    }
    return [{ key: metric, color: "#FFDA78", values: rows.map((r) => r[metric]) }]
  }, [metric, rows])

  const all = series.flatMap((s) => s.values)
  const max = Math.max(...all, 1)
  const min = Math.min(...all, 0)
  const span = max - min || 1

  return (
    <div className="dev-card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="dev-title text-sm font-semibold text-white">Динаміка</h2>
        <div className="ml-auto flex flex-wrap gap-1">
          {(
            [
              ["installs", "Установки"],
              ["guilds", "Сервери"],
              ["uniqueUsers", "Користувачі"],
              ["mrrCents", "MRR"],
              ["commands", "Команди"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setMetric(v)}
              className={cn(
                "rounded-md px-2 py-1 text-[11px]",
                metric === v ? "bg-[#FFDA78]/20 text-white" : "text-white/45 hover:text-white/80",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {rows.length < 2 ? (
        <p className="py-8 text-center text-xs text-white/35">
          Замало історії: графік отримує одну точку на день.
        </p>
      ) : (
        <>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-32 w-full">
            {series.map((s) => (
              <polyline
                key={s.key}
                points={s.values
                  .map((v, i) => `${(i / (s.values.length - 1)) * 100},${38 - ((v - min) / span) * 36}`)
                  .join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-white/45">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.key}
              </span>
            ))}
            <span className="dev-mono ml-auto">
              {rows[0].day} → {rows[rows.length - 1].day}
            </span>
          </div>
        </>
      )}
    </div>
  )
}

function HealthCard({ health }: { health: DevDashboard["health"] }) {
  return (
    <div className="dev-card lvl-inner-scroll shrink-0 space-y-3 p-4 lg:shrink">
      <h2 className="dev-title text-sm font-semibold text-white">Стан системи</h2>

      <Row label="Процесор бота" value={`${health.process.cpuPercent}%`} />
      <Row
        label="Памʼять бота"
        value={`${health.process.rssMb} MB (heap ${health.process.heapUsedMb}/${health.process.heapTotalMb})`}
      />
      <Row
        label="Postgres"
        value={
          health.database.ok
            ? `${health.database.activeConnections} conns · ${health.database.size}`
            : `error: ${health.database.error}`
        }
        bad={!health.database.ok}
      />
      <Row
        label="Redis"
        value={health.redis.configured ? "connected" : "not configured"}
        muted={!health.redis.configured}
      />
      <Row
        label="Twitch EventSub"
        value={
          !health.twitch.configured
            ? "not configured"
            : `${health.twitch.tracked} tracked · ${health.twitch.live} live${
                health.twitch.webhookConfigured ? "" : " · webhook missing"
              }`
        }
        bad={health.twitch.configured && !health.twitch.webhookConfigured}
        muted={!health.twitch.configured}
      />

      <div>
        <p className="mb-1 text-[10px] uppercase tracking-wider text-white/35">Шарди</p>
        {health.shards.map((s) => (
          <div key={s.id} className="dev-mono flex items-center gap-3 text-xs text-white/70">
            <span>#{s.id}</span>
            <span className={cn(s.status === 0 ? "text-emerald-400" : "text-amber-400")}>
              {s.status === 0 ? "ready" : `status ${s.status}`}
            </span>
            <span>{s.ping} ms</span>
            <span className="ml-auto">{s.guilds} guilds</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Row({
  label,
  value,
  bad,
  muted,
}: {
  label: string
  value: string
  bad?: boolean
  muted?: boolean
}) {
  return (
    <div className="flex items-baseline gap-3 text-xs">
      <span className="text-white/40">{label}</span>
      <span
        className={cn(
          "dev-mono ml-auto text-right",
          bad ? "text-red-400" : muted ? "text-white/30" : "text-white/80",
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
      <div className="mb-3 flex items-center gap-2">
        <h2 className="dev-title text-sm font-semibold text-white">Стрічка подій</h2>
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" title="наживо" />
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {Object.keys(EVENT_META).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => onToggleKind(kind)}
            className={cn(
              "rounded-md border px-1.5 py-0.5 text-[10px]",
              kindFilter.includes(kind)
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/40 hover:text-white/70",
            )}
          >
            {kind.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <p className="py-6 text-center text-xs text-white/35">Подій ще немає.</p>
      ) : (
        <div className="lvl-inner-scroll space-y-2 pr-1">
          {events.map((e) => {
            const meta = EVENT_META[e.kind] ?? EVENT_META.error
            const Icon = meta.icon
            return (
              <div key={e.id} className="flex items-start gap-2">
                <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg", meta.cls)}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] leading-snug text-white/75">{describe(e)}</p>
                  <p className="dev-mono text-[10px] text-white/30">{timeAgo(e.createdAt)}</p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function TopServers({ rows }: { rows: DevDashboard["topServers"] }) {
  return (
    <div className="dev-card flex min-h-0 flex-[2_1_0] flex-col p-4">
      <h2 className="dev-title mb-3 text-sm font-semibold text-white">Найбільші сервери</h2>
      <div className="lvl-inner-scroll space-y-1.5 pr-1">
        {rows.map((s) => (
          <div key={s.guildId} className="flex items-center gap-2 text-xs">
            {s.iconUrl ? (
              <img src={s.iconUrl} alt="" className="h-6 w-6 shrink-0 rounded-lg" />
            ) : (
              <span className="h-6 w-6 shrink-0 rounded-lg bg-white/10" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-white/85">{s.name}</p>
              <p className="dev-mono text-[10px] text-white/30">{s.guildId}</p>
            </div>
            {s.premium && (
              <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-300">
                {s.premiumSource === "manual" ? "gift" : "premium"}
              </span>
            )}
            <span className="dev-mono shrink-0 text-white/60">{s.members.toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ErrorGroups({ rows }: { rows: DevDashboard["errors"] }) {
  return (
    <div className="dev-card flex min-h-0 flex-[1_1_0] flex-col p-4">
      <h2 className="dev-title mb-3 flex items-center gap-2 text-sm font-semibold text-white">
        <ServerCrash className="h-4 w-4 text-red-400" />
        Помилки
      </h2>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-xs text-white/35">За цей період помилок немає.</p>
      ) : (
        <div className="lvl-inner-scroll space-y-1.5 pr-1">
          {rows.map((g) => (
            <div key={`${g.type}-${g.module}`} className="flex items-center gap-2 text-xs">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-white/80">
                  {g.type} <span className="dev-mono text-white/40">· {g.module}</span>
                </p>
                <p className="text-[10px] text-white/30">
                  {g.guilds} серв. · востаннє {timeAgo(g.last)}
                </p>
              </div>
              <span className="dev-mono shrink-0 text-white/70">×{g.count}</span>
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
    <div className="space-y-4">
      <div className={cn(bar, "h-16")} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className={cn(bar, "h-28")} />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <div className={cn(bar, "h-56")} />
        <div className={cn(bar, "h-56")} />
      </div>
      <div className="grid place-items-center py-4">
        <Loader2 className="h-4 w-4 animate-spin text-white/30" />
      </div>
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────

/** Sentence per event kind, matching the templates in the TZ. */
function describe(e: DevBotEvent): string {
  const guild = e.guildName ?? e.guildId ?? "unknown server"
  const user = e.userTag ?? e.userId ?? "someone"
  const money = e.amount != null ? formatCents(e.amount, e.currency ?? "USD") : ""
  const meta = e.meta ?? {}
  switch (e.kind) {
    case "install":
      return `${user} added the bot to ${guild}${
        e.memberCount ? ` (${e.memberCount.toLocaleString()} members)` : ""
      }${e.source ? ` · source: ${e.source}` : ""}`
    case "uninstall":
      return `bot removed from ${guild}${
        meta.installedForDays ? ` · installed for ${meta.installedForDays}d` : ""
      }`
    case "premium_purchase":
      return `Premium ${meta.renewal ? "renewed" : "purchased"} on ${guild} · ${money}`
    case "premium_cancel":
      return `Premium cancelled on ${guild}${meta.reason ? ` · ${meta.reason}` : ""}`
    case "payment_failed":
      return `payment failed · ${guild} · ${money}${
        meta.attempt ? ` · attempt ${meta.attempt}` : ""
      }`
    case "refund":
      return `refund ${money} · ${user}`
    case "template_purchase":
      return `${user} bought ${meta.productName ?? "a template"} · ${money}`
    case "template_deployed":
      return `template deployed on ${guild}`
    case "error":
      return `${meta.type ?? "Error"} in ${meta.module ?? "unknown"}${
        meta.message ? ` · ${String(meta.message).slice(0, 80)}` : ""
      }`
    case "milestone":
      return `milestone reached — ${meta.label ?? ""}`
    default:
      return e.kind
  }
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000)
  const d = Math.floor(totalMinutes / 1440)
  const h = Math.floor((totalMinutes % 1440) / 60)
  const m = totalMinutes % 60
  if (d) return `${d}d ${h}h`
  if (h) return `${h}h ${m}m`
  return `${m}m`
}

/** Server-count milestones; the level is how many of them are behind us. */
const LEVEL_STEPS = [25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 10000]

/**
 * Business "level" in the brand's XP style: live server count against the
 * next milestone, plus the premium goal. Pure presentation over dashboard KPIs.
 */
function LevelCard({ servers, premium }: { servers: number; premium: number }) {
  const level = LEVEL_STEPS.filter((s) => servers >= s).length
  const next = LEVEL_STEPS[level] ?? null
  const pct = next ? Math.min(100, Math.round((servers / next) * 100)) : 100
  // Show a window of milestones around the current position.
  const from = Math.max(0, Math.min(level - 4, LEVEL_STEPS.length - 7))
  const shown = LEVEL_STEPS.slice(from, from + 7)
  const premiumGoal = [10, 25, 50, 100, 250, 500, 1000].find((g) => premium < g) ?? premium
  const premiumPct = premiumGoal ? Math.min(100, Math.round((premium / premiumGoal) * 100)) : 100

  return (
    <section
      aria-label="Рівень бізнесу"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-3xl border-2 border-[#FFDA78]/55 bg-gradient-to-br from-[#FFDA78]/15 to-white/[0.03] px-5 py-3"
    >
      <div className="relative h-[68px] w-[68px] shrink-0">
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
              · {servers.toLocaleString("uk-UA")}
              {next ? ` з ${next.toLocaleString("uk-UA")} серверів` : " серверів"}
            </span>
          </h2>
          {next && (
            <span className="text-sm text-[#E6DEFF]">
              До рівня {level + 1} лишилось{" "}
              <b className="text-[#FFF6E6]">{(next - servers).toLocaleString("uk-UA")}</b>
            </span>
          )}
        </div>
        <div className="lvl-xp" role="img" aria-label={`Прогрес до наступного рівня: ${pct}%`}>
          <span style={{ width: `${pct}%` }} />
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
                  className="h-4 w-4"
                  style={{ opacity: done ? 1 : isNext ? 0.55 : 0.25 }}
                />
                {s.toLocaleString("uk-UA")}
                {isNext && " · далі"}
              </span>
            )
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-2">
        <span className="lvl-admin-eyebrow">Наступна ціль</span>
        <span className="flex justify-between text-sm">
          <span>Активні Premium</span>
          <span className="text-[#E6DEFF]">
            {premium} з {premiumGoal}
          </span>
        </span>
        <span className="block h-3 overflow-hidden rounded-full border-2 border-[#241F45] bg-[#231D5C]">
          <span
            className="block h-full bg-gradient-to-b from-[#FFDA78] to-[#FFC94F]"
            style={{ width: `${Math.max(3, premiumPct)}%` }}
          />
        </span>
      </div>
    </section>
  )
}
