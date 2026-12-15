import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  AlertTriangle,
  Ban,
  Bell,
  Check,
  Crown,
  Hash,
  Link2,
  LogOut,
  Pencil,
  Radio,
  Rocket,
  Shield,
  ShieldAlert,
  Smile,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  X,
  Zap,
} from "lucide-react"
import {
  ApiError,
  getGuildLive,
  getGuildOverview,
  setPanicMode,
  setupQuarantine,
  type GuildOverview,
  type OverviewEvent,
  type OverviewEventPerson,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { usePremiumModal } from "@/components/premium"
import { useModuleStatus } from "@/contexts/module-status-context"
import { cn } from "@/lib/utils"

const OVERVIEW_POLL_MS = 30_000
const LIVE_POLL_MS = 10_000

/** 1000+ → 1K / 2.5K / 10K, below that as-is. */
function fmtRank(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${Number.isInteger(k) ? k : k.toFixed(1)}K`
}

function fmtNum(n: number): string {
  return n.toLocaleString("en-US")
}

/** Minimal formatDistanceToNow — not worth a date-fns dependency for one string. */
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/**
 * Server dashboard Overview. Desktop (1280+) fits without page scroll: hero /
 * milestones / security row are fixed-height, the three-column grid takes the
 * rest. Tablet collapses to 2 columns, mobile to a single stack.
 *
 * Data: one /overview payload polled every 30s plus a tiny /live poll every
 * 10s. Both sit behind loadOverview/loadLive, so switching to SSE later only
 * touches those two functions.
 */
/**
 * Keeps the whole dashboard on one screen: scales the page (CSS zoom) so its
 * natural height matches the room the layout gives it — smaller on laptops,
 * larger on big monitors, same proportions everywhere. Below 1100px wide, or
 * when it would have to shrink under 56%, the page scrolls as usual.
 */
function useFitToScreen(ref: RefObject<HTMLDivElement | null>, dep: unknown) {
  useLayoutEffect(() => {
    const el = ref.current
    const host = el?.parentElement
    if (!el || !host) return
    const reset = () => {
      el.style.zoom = ""
      el.style.width = ""
      el.style.minHeight = ""
    }
    const apply = () => {
      reset()
      if (window.innerWidth < 1100) return
      const cs = getComputedStyle(host)
      const availH = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2
      const availW = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      if (availH < 300 || availW < 600) return
      // Measure unzoomed: the natural height at the width the zoom would give.
      el.style.minHeight = "0"
      let z = 1
      for (let i = 0; i < 4; i++) {
        el.style.width = `${availW / z}px`
        const natural = el.scrollHeight
        if (!natural) return reset()
        z = Math.min(1.5, availH / natural)
      }
      if (z < 0.56) return reset()
      const set = (zoom: number) => {
        el.style.width = `${availW / zoom}px`
        el.style.minHeight = `${availH / zoom}px`
        el.style.zoom = String(zoom)
      }
      set(z)
      // The estimate can be a few pixels off (wrapping rows change height with
      // width), so check the real result and shrink until nothing scrolls.
      for (let i = 0; i < 4 && host.scrollHeight > host.clientHeight + 1; i++) {
        z *= host.clientHeight / host.scrollHeight
        if (z < 0.56) return reset()
        set(z)
      }
    }
    apply()
    // Re-fit when the window changes, when the content grows after the first
    // paint (late data, images) and once the brand fonts have loaded.
    const ro = new ResizeObserver(apply)
    ro.observe(host)
    ro.observe(el)
    let alive = true
    void document.fonts?.ready.then(() => {
      if (alive) apply()
    })
    return () => {
      alive = false
      ro.disconnect()
      reset()
    }
  }, [ref, dep])
}

export function DashboardOverviewPage() {
  const guildId = useCurrentGuildId()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [data, setData] = useState<GuildOverview | null>(null)
  const fitRef = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<{ online: number; voice: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState<"month" | "all">(
    () => (localStorage.getItem("overview.period") as "month" | "all") ?? "month",
  )
  // Top Emojis keeps its own tab, persisted separately from Top Members.
  const [emojiPeriod, setEmojiPeriod] = useState<"month" | "all">(
    () => (localStorage.getItem("overview.emojiPeriod") as "month" | "all") ?? "month",
  )
  const firstLoad = useRef(true)

  const loadOverview = useCallback(async () => {
    if (!guildId) return
    try {
      setData(await getGuildOverview(guildId, period, emojiPeriod))
      setError(null)
    } catch (e) {
      // Only a failed FIRST load blanks the page; poll failures keep old data.
      if (firstLoad.current) setError(e instanceof ApiError ? e.message : "load")
    } finally {
      firstLoad.current = false
    }
  }, [guildId, period, emojiPeriod])

  const loadLive = useCallback(async () => {
    if (!guildId) return
    await getGuildLive(guildId).then(setLive).catch(() => null)
  }, [guildId])

  useEffect(() => {
    firstLoad.current = true
    setData(null)
    void loadOverview()
    const timer = setInterval(() => void loadOverview(), OVERVIEW_POLL_MS)
    return () => clearInterval(timer)
  }, [loadOverview])

  useEffect(() => {
    void loadLive()
    const timer = setInterval(() => void loadLive(), LIVE_POLL_MS)
    return () => clearInterval(timer)
  }, [loadLive])

  function switchPeriod(next: "month" | "all") {
    localStorage.setItem("overview.period", next)
    setPeriod(next)
  }

  function switchEmojiPeriod(next: "month" | "all") {
    localStorage.setItem("overview.emojiPeriod", next)
    setEmojiPeriod(next)
  }

  // The setup strip changes the page height once module statuses arrive.
  const { status: moduleStatus, loaded: modulesLoaded } = useModuleStatus()
  const fitDep = useMemo(() => ({ data, modulesLoaded, moduleStatus }), [data, modulesLoaded, moduleStatus])
  useFitToScreen(fitRef, fitDep)

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="grid h-full place-items-center">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-6 py-5 text-center">
          <p className="text-sm text-red-300">{t("overview.loadError")}</p>
          <button
            type="button"
            onClick={() => {
              firstLoad.current = true
              void loadOverview()
            }}
            className="mt-3 rounded-lg border border-white/15 px-4 py-2 text-sm text-white/80 hover:bg-white/5"
          >
            {t("overview.retry")}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div ref={fitRef} className="flex min-h-full flex-col gap-3">
      <OverviewStyles />
      {!data ? (
        <OverviewSkeleton />
      ) : (
        <>
          <ServerHero data={data} live={live} />
          <SetupStrip guildId={guildId} data={data} />
          <MilestoneStrip data={data} />
          {/* Single grid instead of "security row + three columns": the middle
              column (Emojis → Members) starts one row higher, level with the
              security row, and row 2 is height-clamped so the cards below stay
              readable on 13" laptops (правки §2/§3). */}
          <div className="grid flex-1 gap-3 md:grid-cols-2 lg:grid-cols-3 lg:grid-rows-[auto_minmax(320px,1fr)]">
            <SecurityCard
              data={data}
              onNavigate={(tab) => navigate(`/security?tab=${tab}`)}
              className="lg:col-start-1 lg:row-start-1"
            />
            {/* DOM order puts Emergency right after Security so the stacked
                mobile layout reads Security → Emergency; on lg the explicit
                col/row placement moves Emojis between them. */}
            <EmergencyCard
              guildId={guildId}
              onNavigate={(tab) => navigate(`/security?tab=${tab}`)}
              className="lg:col-start-3 lg:row-start-1"
            />
            <EmojisCard
              data={data}
              period={emojiPeriod}
              onPeriod={switchEmojiPeriod}
              className="lg:col-start-2 lg:row-start-1"
            />
            <InvitesCard data={data} className="lg:col-start-1 lg:row-start-2" />
            <MembersCard
              data={data}
              period={period}
              onPeriod={switchPeriod}
              className="lg:col-start-2 lg:row-start-2"
            />
            <EventsCard data={data} className="lg:col-start-3 lg:row-start-2" />
          </div>
        </>
      )}
    </div>
  )
}

// ── Finish-setup strip ────────────────────────────────────
/**
 * One line with the next unfinished setup step. Hidden while statuses load,
 * when every step is done, or after the owner closes it (remembered per
 * server in this browser).
 */
function SetupStrip({ guildId, data }: { guildId: string; data: GuildOverview }) {
  const { t } = useTranslation()
  const { status, loaded } = useModuleStatus()
  const storeKey = `overview.setupDismissed.${guildId}`
  // Closed in this visit (state) or earlier in this browser (storage).
  const [closedKey, setClosedKey] = useState<string | null>(null)
  const stored = useMemo(() => {
    try {
      return localStorage.getItem(storeKey) === "1"
    } catch {
      return false
    }
  }, [storeKey])
  const dismissed = stored || closedKey === storeKey
  if (!loaded || dismissed) return null
  const antiRaid = (data.security?.checks ?? []).find((c) => c.key === "antiRaid")
  const steps: { key: string; to: string; done: boolean | undefined }[] = [
    { key: "welcome", to: "/welcome", done: status.welcome },
    { key: "leveling", to: "/leveling", done: status.leveling },
    { key: "twitch", to: "/twitch", done: status.twitch },
    { key: "security", to: "/security", done: antiRaid ? antiRaid.ok : undefined },
    { key: "logs", to: "/server-logs", done: status["server-logs"] },
  ].filter((s) => s.done !== undefined)
  const next = steps.find((s) => !s.done)
  if (!next || steps.length === 0) return null
  const doneCount = steps.filter((s) => s.done).length
  return (
    <div className="lc-setup shrink-0">
      <div className="lc-setup-steps" aria-hidden="true">
        {steps.map((s) => (
          <i key={s.key} className={s.done ? "ok" : undefined} />
        ))}
      </div>
      <p className="lc-setup-text">
        <b>{t("overview.setup.progress", { done: doneCount, total: steps.length })}</b>
        <small>{t(`overview.setup.steps.${next.key}`)}</small>
      </p>
      <Link to={next.to} className="lc-btn">
        {t("overview.setup.cta")}
      </Link>
      <button
        type="button"
        className="lc-setup-x"
        aria-label={t("overview.setup.dismiss")}
        title={t("overview.setup.dismiss")}
        onClick={() => {
          try {
            localStorage.setItem(storeKey, "1")
          } catch {
            /* private mode — just hide for this visit */
          }
          setClosedKey(storeKey)
        }}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

// ── Shared shell ──────────────────────────────────────────

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("ov-panel rounded-2xl border border-white/10 bg-white/[0.03] p-4", className)}>
      {children}
    </section>
  )
}

function PanelHead({
  icon,
  title,
  right,
}: {
  icon: React.ReactNode
  title: string
  right?: React.ReactNode
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon}
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/70">{title}</p>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  )
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="grid flex-1 place-items-center px-2 py-6 text-center">
      <div>
        <p className="text-xs text-white/40">{text}</p>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  )
}

/** Premium-gated figure: blurred with a PRO chip, click opens the upsell. */
function ProLock({ children }: { children: React.ReactNode }) {
  const openPremium = usePremiumModal()
  return (
    <button type="button" onClick={openPremium} className="relative block w-full text-left">
      <div className="pointer-events-none select-none opacity-60 blur-[3px]">{children}</div>
      <span className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
        PRO
      </span>
    </button>
  )
}

// ── §1 Server hero ────────────────────────────────────────

function ServerHero({
  data,
  live,
}: {
  data: GuildOverview
  live: { online: number; voice: number } | null
}) {
  const { t } = useTranslation()
  const s = data.server
  const online = live?.online ?? s.online
  const voice = live?.voice ?? s.voice

  const metrics = [
    {
      value: fmtNum(s.members),
      label: t("overview.hero.members"),
      sub: s.joinedToday > 0 ? `+${s.joinedToday} ${t("overview.hero.today")}` : "—",
      subClass: "text-cyan-300",
    },
    {
      value: fmtNum(online),
      label: t("overview.hero.online"),
      sub: `${voice} ${t("overview.hero.inVoice")}`,
      dot: true,
    },
    {
      value: fmtNum(s.messages7d),
      label: t("overview.hero.messages"),
      sub:
        s.messagesTrendPercent === null
          ? "—"
          : `${s.messagesTrendPercent >= 0 ? "↑" : "↓"} ${Math.abs(s.messagesTrendPercent)}%`,
      subClass:
        s.messagesTrendPercent === null
          ? undefined
          : s.messagesTrendPercent >= 0
            ? "text-emerald-400"
            : "text-red-400",
    },
    {
      value: `${s.ageYears}y ${s.ageMonths}m`,
      label: t("overview.hero.age"),
      sub: `${t("overview.hero.since")} ${new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", year: "2-digit" })}`,
    },
  ]

  return (
    <Panel className="ov-hero shrink-0 p-5">
      <div className="flex flex-col items-center gap-4 text-center md:flex-row md:text-left">
        <div className="ov-logo grid h-16 w-16 shrink-0 place-items-center rounded-2xl md:h-24 md:w-24">
          {s.iconUrl ? (
            <img src={s.iconUrl} alt="" className="h-full w-full rounded-2xl object-cover" />
          ) : (
            <span className="text-xl font-bold text-white md:text-2xl">{s.name.slice(0, 2).toUpperCase()}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold text-white md:text-3xl">{s.name}</h1>
          <p className="mt-0.5 text-xs text-white/45">
            {s.ownerTag ? `${t("overview.hero.communityFor")} @${s.ownerTag} · ` : ""}
            {t("overview.hero.founded")}{" "}
            {new Date(s.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-1.5 md:justify-start">
            {s.boostLevel > 0 && (
              <span className="rounded-full border border-fuchsia-400/30 bg-fuchsia-400/10 px-2.5 py-1 text-[11px] text-fuchsia-200">
                <Rocket className="mr-1 inline h-3 w-3" />
                {t("overview.hero.boostLevel", { level: s.boostLevel })}
              </span>
            )}
            {s.partnered && (
              <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2.5 py-1 text-[11px] text-violet-200">
                {t("overview.hero.partnered")}
              </span>
            )}
            {s.verified && (
              <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-[11px] text-emerald-300">
                <Check className="mr-1 inline h-3 w-3" />
                {t("overview.hero.verified")}
              </span>
            )}
          </div>
        </div>

        <div className="grid w-full grid-cols-2 gap-4 md:w-auto md:grid-cols-4 md:gap-6">
          {metrics.map((m) => (
            <div key={m.label} className="text-center md:text-right">
              <p className="ov-metric flex items-center justify-center gap-1.5 text-[26px] font-bold leading-none text-white md:justify-end">
                {m.dot && <span className="ov-dot h-2 w-2 rounded-full bg-emerald-400" />}
                {m.value}
              </p>
              <p className="mt-1 text-[11px] uppercase tracking-wide text-white/40">{m.label}</p>
              <p className={cn("text-[10px]", m.subClass ?? "text-white/35")}>{m.sub}</p>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  )
}

// ── §2 Milestones ─────────────────────────────────────────

function MilestoneStrip({ data }: { data: GuildOverview }) {
  const { t } = useTranslation()
  const m = data.milestone

  return (
    <Panel className="shrink-0">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Star className="h-4 w-4 text-amber-400" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/70">
          {t("overview.milestone.title")}
        </p>
        <span className="text-[11px] text-violet-300">
          · {t("overview.milestone.rankOf", { index: m.rankIndex, total: m.ranksTotal })}
        </span>
        <div className="ov-scroll-x ml-auto flex max-w-full gap-1 overflow-x-auto">
          {m.ranks.map((r) => {
            const done = r <= m.members
            const current = r === m.currentRank
            return (
              <span
                key={r}
                className={cn(
                  "shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]",
                  current
                    ? "border border-amber-400/40 bg-gradient-to-r from-amber-400/25 to-amber-500/15 text-amber-200"
                    : done
                      ? "bg-violet-500/15 text-violet-300"
                      : "border border-white/10 text-white/30",
                )}
              >
                {current ? "⚡ " : done ? "" : "🔒 "}
                {fmtRank(r)}
              </span>
            )
          })}
        </div>
      </div>

      <Constellation values={m.submilestones} members={m.members} />

      <div className="mt-3 flex flex-col gap-1 border-t border-white/5 pt-2 text-[11px] text-white/45 sm:flex-row sm:items-center sm:justify-between">
        <span>
          {t("overview.milestone.progress")}: {fmtRank(m.previousRank)} →{" "}
          <span className="text-amber-300">{fmtRank(m.currentRank)}</span>
        </span>
        <span>
          {fmtNum(m.members)} / {fmtNum(m.currentRank)} · {m.progressPercent}% {t("overview.milestone.ofRank")}
        </span>
        <span>
          {fmtNum(m.remaining)} {t("overview.milestone.more")}
          {data.premium && m.estDays !== null ? ` · ${t("overview.milestone.est", { days: m.estDays })}` : ""}
        </span>
      </div>
    </Panel>
  )
}

/**
 * Growth milestones drawn as a constellation: reached ones are lit gold stars
 * joined by a gold line, the next one pulses, the rest are dim outlines.
 */
function Constellation({ values, members }: { values: number[]; members: number }) {
  const n = values.length
  if (n < 2) return null
  const W = 1300
  const H = 132
  const lit = values.filter((v) => v <= members).length
  const pts = values.map((_, i) => {
    const x = 32 + (i * (W - 64)) / (n - 1)
    const y = 82 - (i / (n - 1)) * 40 + (i % 2 ? -12 : 12)
    return [x, y] as const
  })
  const star = "M0,-10 L3,-3.4 L10,-2.4 L5,2.6 L6.2,9.6 L0,6.4 L-6.2,9.6 L-5,2.6 L-10,-2.4 L-3,-3.4Z"
  return (
    <div className="ov-scroll-x overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="ov-const block h-auto w-full min-w-[520px]" role="img" aria-label={`${lit} / ${n}`}>
        {pts.slice(0, -1).map(([x, y], i) => {
          const on = i + 1 < lit
          const [x2, y2] = pts[i + 1]
          return (
            <line
              key={i}
              x1={x}
              y1={y}
              x2={x2}
              y2={y2}
              stroke={on ? "#FFDA78" : "rgba(220,211,255,.35)"}
              strokeWidth={on ? 2.5 : 1.5}
              strokeLinecap="round"
              strokeDasharray={on ? undefined : "3 6"}
            />
          )
        })}
        {pts.map(([x, y], i) => {
          const on = i < lit
          const next = i === lit
          return (
            <g key={i} transform={`translate(${x},${y})`}>
              {next && <circle r="19" fill="none" stroke="#FFDA78" strokeWidth="1.5" className="ov-const-pulse" />}
              <path
                d={star}
                transform={`scale(${on ? 1.45 : 1})`}
                fill={on ? "#FFDA78" : "#2B2468"}
                stroke={on ? "#241F45" : next ? "#FFDA78" : "rgba(220,211,255,.55)"}
                strokeWidth={on ? 2.5 : 1.6}
                strokeLinejoin="round"
                className={on ? "ov-const-on" : undefined}
              />
              <text y={i % 2 ? -20 : 31} textAnchor="middle" fontSize="15" fontWeight="600" fill={on || next ? "#FFDA78" : "#B9AEE8"}>
                {fmtRank(values[i])}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

// ── §3 Security + Emergency ───────────────────────────────

/**
 * Security score. Narrower than before (one grid column instead of 3/5 of the
 * row) — the checklist wraps to 3×2 to fit (правки §2).
 */
function SecurityCard({
  data,
  onNavigate,
  className,
}: {
  data: GuildOverview
  onNavigate: (tab: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  const [showIssues, setShowIssues] = useState(false)
  const score = data.security.score
  const ring = score <= 40 ? "#ef4444" : score <= 70 ? "#fbbf24" : "#7c83f7"
  const failed = data.security.checks.filter((c) => !c.ok)

  return (
    <Panel className={className}>
      <PanelHead
        icon={<Shield className="h-4 w-4 text-cyan-300" />}
        title={t("overview.security.title")}
        right={
          failed.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowIssues((v) => !v)}
              className="text-[11px] text-white/45 hover:text-white"
            >
              {t("overview.security.fix")} →
            </button>
          ) : null
        }
      />
      <div className="flex items-center gap-3">
        <div className="relative grid h-14 w-14 shrink-0 place-items-center">
          <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r="15.5"
              fill="none"
              stroke={ring}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(score / 100) * 97.4} 97.4`}
              className="transition-all duration-700"
            />
          </svg>
          <div className="text-center leading-none">
            <p className="text-lg font-bold text-white">{score}</p>
            <p className="text-[8px] text-white/35">/ 100</p>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-3 gap-1.5">
          {data.security.checks.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => onNavigate(c.tab)}
              className="flex flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "grid h-6 w-6 place-items-center rounded-lg",
                  c.ok ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400",
                )}
              >
                {c.ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
              </span>
              <span className="text-center text-[9px] leading-tight text-white/40">
                {t(`overview.security.checks.${c.key}`)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {showIssues && failed.length > 0 && (
        <div className="ov-fade mt-3 space-y-1 border-t border-white/5 pt-2">
          {failed.map((c) => (
            <div key={c.key} className="flex items-center gap-2 text-[11px]">
              <span className="text-red-400">✕</span>
              <span className="text-white/60">{t(`overview.security.checks.${c.key}`)}</span>
              <button
                type="button"
                onClick={() => onNavigate(c.tab)}
                className="ml-auto rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/70 hover:bg-white/5"
              >
                {t("overview.security.goFix")}
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

function EmergencyCard({
  guildId,
  onNavigate,
  className,
}: {
  guildId: string
  onNavigate: (tab: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState<null | "panic" | "quarantine">(null)
  const [busy, setBusy] = useState(false)
  const [panicActive, setPanicActive] = useState(false)

  async function act() {
    if (!confirm) return
    setBusy(true)
    try {
      if (confirm === "panic") {
        const res = await setPanicMode(guildId, !panicActive)
        setPanicActive(res.active)
      } else {
        await setupQuarantine(guildId).catch(() => null)
        onNavigate("quarantine")
      }
      setConfirm(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel className={className}>
      <PanelHead icon={<ShieldAlert className="h-4 w-4 text-red-400" />} title={t("overview.emergency.title")} />
      <button
        type="button"
        onClick={() => setConfirm("panic")}
        className={cn(
          "ov-panic flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white",
          panicActive
            ? "bg-gradient-to-r from-emerald-600 to-emerald-500"
            : "bg-gradient-to-r from-red-600 to-red-500",
        )}
      >
        <Shield className="h-4 w-4" />
        {panicActive ? t("overview.emergency.deactivate") : t("overview.emergency.activate")}
      </button>
      <button
        type="button"
        onClick={() => setConfirm("quarantine")}
        className="mt-2 w-full rounded-xl border border-amber-400/40 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-400/10"
      >
        {t("overview.emergency.quarantine")}
      </button>
      <p className="mt-2 text-[10px] leading-relaxed text-white/35">{t("security.mod.panic")}</p>

      {confirm && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0e0e18] p-5">
            <p className="text-base font-semibold text-white">
              {confirm === "panic"
                ? panicActive
                  ? t("overview.emergency.confirmPanicOff")
                  : t("overview.emergency.confirmPanicOn")
                : t("overview.emergency.confirmQuarantine")}
            </p>
            <p className="mt-1 text-xs text-white/45">
              {confirm === "panic" ? t("security.mod.panic") : t("security.mod.quarantine")}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white/70 hover:bg-white/5"
              >
                {t("overview.emergency.cancel")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void act()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {t("overview.emergency.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </Panel>
  )
}

/** Month/All pill pair shared by Top Emojis and Top Members (правки §4). */
function PeriodTabs({
  period,
  onPeriod,
  premium,
  labelKey,
}: {
  period: "month" | "all"
  onPeriod: (p: "month" | "all") => void
  premium: boolean
  labelKey: string
}) {
  const { t } = useTranslation()
  const openPremium = usePremiumModal()
  return (
    <div className="flex gap-1">
      {(["month", "all"] as const).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => {
            if (p === "all" && !premium) return openPremium()
            onPeriod(p)
          }}
          className={cn(
            "rounded-full px-2 py-1 text-[10px] font-medium",
            period === p
              ? "border border-violet-500/50 bg-violet-500/20 text-white"
              : "border border-white/10 text-white/40 hover:text-white/70",
          )}
        >
          {t(`${labelKey}.${p}`)}
          {p === "all" && !premium ? " 🔒" : ""}
        </button>
      ))}
    </div>
  )
}

// ── §4.1 Invites ──────────────────────────────────────────

function InvitesCard({ data, className }: { data: GuildOverview; className?: string }) {
  const { t } = useTranslation()
  return (
    <Panel className={cn("flex min-h-[280px] flex-col overflow-hidden", className)}>
      <PanelHead
        icon={<Link2 className="h-4 w-4 text-cyan-300" />}
        title={t("overview.invites.title")}
        right={<span className="text-[10px] text-white/30">top 5</span>}
      />
      {data.invites.length === 0 ? (
        <Empty text={t("overview.invites.empty")} />
      ) : (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
          {data.invites.map((inv) => (
            <div key={inv.code}>
              <div className="flex items-center gap-2">
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-violet-300">
                  {inv.code}
                </span>
                <span className="truncate text-[11px] text-white/40">
                  {inv.inviterTag ? `by ${inv.inviterTag}` : "—"}
                </span>
                <span className="ml-auto font-mono text-xs font-bold text-white">{fmtNum(inv.joined)}</span>
              </div>
              {inv.retention === null ? (
                data.premium ? (
                  <p className="mt-1 text-[10px] text-white/25">{t("overview.invites.pending")}</p>
                ) : (
                  <ProLock>
                    <div className="mt-1 h-1 rounded-full bg-white/10">
                      <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-violet-500 to-cyan-400" />
                    </div>
                  </ProLock>
                )
              ) : (
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1 flex-1 rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400"
                      style={{ width: `${inv.retention}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-white/35">{inv.retention}%</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 border-t border-white/5 pt-2 text-[10px] text-white/25">{t("overview.invites.legend")}</p>
    </Panel>
  )
}

// ── §4.2.1 Emojis ─────────────────────────────────────────

function EmojisCard({
  data,
  period,
  onPeriod,
  className,
}: {
  data: GuildOverview
  period: "month" | "all"
  onPeriod: (p: "month" | "all") => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <Panel className={className}>
      <PanelHead
        icon={<Smile className="h-4 w-4 text-cyan-300" />}
        title={t("overview.emojis.title")}
        right={
          <PeriodTabs
            period={period}
            onPeriod={onPeriod}
            premium={data.premium}
            labelKey="overview.members"
          />
        }
      />
      {data.emojis.length === 0 ? (
        <p className="py-3 text-center text-xs text-white/40">{t("overview.emojis.empty")}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {data.emojis.map((e) => (
            <div
              key={e.key}
              className={cn(
                "rounded-xl px-2 py-2 text-center",
                e.isCustom
                  ? "border border-violet-500/30 bg-violet-500/[0.06]"
                  : "border border-white/10 bg-black/20",
              )}
            >
              {/* Exactly ONE render of the emoji (ТЗ №2 bug): custom → CDN
                  image (.gif when animated), unicode → a single text glyph. */}
              {e.isCustom ? (
                <img
                  src={`https://cdn.discordapp.com/emojis/${e.key}.${e.animated ? "gif" : "png"}?size=44`}
                  alt={e.name}
                  className="mx-auto h-7 w-7"
                />
              ) : (
                <p className="text-2xl leading-none">{e.display}</p>
              )}
              {/* Name label only for custom emojis. For unicode the "name" IS
                  the glyph — printing it made the emoji appear twice. */}
              {e.isCustom && (
                <p className="mt-1 truncate font-mono text-[9px] text-violet-300">:{e.name}:</p>
              )}
              <p className={cn("font-mono text-xs font-bold text-white", !e.isCustom && "mt-1")}>
                {fmtNum(e.count)}
              </p>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

// ── §4.2.2 Top members ────────────────────────────────────

const RANK_STYLES = [
  { border: "#fbbf24", text: "text-amber-300", grad: "from-amber-400 to-amber-600" },
  { border: "#cbd5e1", text: "text-slate-200", grad: "from-slate-300 to-slate-500" },
  { border: "#d97706", text: "text-orange-400", grad: "from-orange-400 to-orange-700" },
]

function MembersCard({
  data,
  period,
  onPeriod,
  className,
}: {
  data: GuildOverview
  period: "month" | "all"
  onPeriod: (p: "month" | "all") => void
  className?: string
}) {
  const { t } = useTranslation()

  return (
    <Panel className={cn("flex min-h-[280px] flex-col overflow-hidden", className)}>
      <PanelHead
        icon={<Star className="h-4 w-4 text-amber-400" />}
        title={t("overview.members.title")}
        right={
          <PeriodTabs
            period={period}
            onPeriod={onPeriod}
            premium={data.premium}
            labelKey="overview.members"
          />
        }
      />
      {data.members.length === 0 ? (
        <Empty text={t("overview.members.empty")} />
      ) : (
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
          {data.members.map((m, i) => {
            const rank = RANK_STYLES[i]
            return (
              <div
                key={m.discordId}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5"
                style={
                  rank
                    ? {
                        borderLeft: `3px solid ${rank.border}`,
                        background: `linear-gradient(90deg, ${rank.border}14, transparent 60%)`,
                      }
                    : undefined
                }
              >
                <span
                  className={cn(
                    "grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold",
                    rank ? `bg-gradient-to-br ${rank.grad} text-black` : "border border-white/10 text-white/40",
                  )}
                >
                  {i + 1}
                </span>
                {m.avatarUrl ? (
                  <img
                    src={m.avatarUrl}
                    alt=""
                    className="h-7 w-7 shrink-0 rounded-full"
                    style={rank ? { boxShadow: `0 0 0 2px ${rank.border}, 0 0 10px ${rank.border}66` } : undefined}
                  />
                ) : (
                  <span className="h-7 w-7 shrink-0 rounded-full bg-white/10" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-xs text-white", i < 3 ? "font-semibold" : "font-medium")}>
                    {m.tag}
                  </p>
                  <p className="text-[9px] text-white/35">
                    {m.badge} · Level {m.level}
                  </p>
                </div>
                <span className={cn("shrink-0 font-mono text-xs", rank ? `${rank.text} font-bold` : "text-white")}>
                  +{fmtNum(m.xp)} XP
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}

// ── §4.3 Recent events ────────────────────────────────────

const EVENT_STYLE: Record<string, { cls: string; icon: React.ReactNode }> = {
  member_join: { cls: "bg-emerald-500/15 text-emerald-400", icon: <UserPlus className="h-3.5 w-3.5" /> },
  member_leave: { cls: "bg-white/10 text-white/50", icon: <LogOut className="h-3.5 w-3.5" /> },
  member_kick: { cls: "bg-red-500/15 text-red-400", icon: <LogOut className="h-3.5 w-3.5" /> },
  member_warn: { cls: "bg-amber-500/15 text-amber-400", icon: <AlertTriangle className="h-3.5 w-3.5" /> },
  ban_add: { cls: "bg-red-500/15 text-red-400", icon: <Ban className="h-3.5 w-3.5" /> },
  timeout: { cls: "bg-amber-500/15 text-amber-400", icon: <AlertTriangle className="h-3.5 w-3.5" /> },
  timeout_remove: { cls: "bg-emerald-500/15 text-emerald-400", icon: <Check className="h-3.5 w-3.5" /> },
  message_delete: { cls: "bg-cyan-500/15 text-cyan-300", icon: <Trash2 className="h-3.5 w-3.5" /> },
  message_edit: { cls: "bg-cyan-500/15 text-cyan-300", icon: <Pencil className="h-3.5 w-3.5" /> },
  channel_create: { cls: "bg-emerald-500/15 text-emerald-400", icon: <Hash className="h-3.5 w-3.5" /> },
  channel_delete: { cls: "bg-red-500/15 text-red-400", icon: <Hash className="h-3.5 w-3.5" /> },
  level_up: { cls: "bg-violet-500/15 text-violet-300", icon: <Sparkles className="h-3.5 w-3.5" /> },
  boost_add: { cls: "bg-fuchsia-500/15 text-fuchsia-300", icon: <Crown className="h-3.5 w-3.5" /> },
  reaction_spike: { cls: "bg-amber-500/15 text-amber-300", icon: <Zap className="h-3.5 w-3.5" /> },
  stream_online: { cls: "bg-violet-500/15 text-violet-300", icon: <Radio className="h-3.5 w-3.5" /> },
  stream_offline: { cls: "bg-white/10 text-white/50", icon: <Radio className="h-3.5 w-3.5" /> },
}

/** 16px avatar + name, inlined into the event sentence. */
function PersonChip({ person }: { person: OverviewEventPerson }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      {person.avatarUrl && (
        <img
          src={person.avatarUrl}
          alt=""
          className="inline-block h-4 w-4 shrink-0 translate-y-[3px] rounded-full"
        />
      )}
      <span className="font-medium text-white/90">{person.tag}</span>
    </span>
  )
}

/**
 * Splits a rendered sentence on the participants' tags and swaps each
 * occurrence for an avatar chip. Keeps one translatable sentence per event
 * kind instead of a pile of fragment keys (правки §5).
 */
function withAvatars(text: string, people: (OverviewEventPerson | null)[]): React.ReactNode[] {
  const named = people.filter((p): p is OverviewEventPerson => Boolean(p?.tag))
  let nodes: React.ReactNode[] = [text]
  for (const person of named) {
    const next: React.ReactNode[] = []
    for (const node of nodes) {
      if (typeof node !== "string") {
        next.push(node)
        continue
      }
      const chunks = node.split(person.tag)
      chunks.forEach((chunk, i) => {
        if (chunk) next.push(chunk)
        if (i < chunks.length - 1) next.push(<PersonChip key={`${person.tag}-${i}`} person={person} />)
      })
    }
    nodes = next
  }
  return nodes
}

function EventsCard({ data, className }: { data: GuildOverview; className?: string }) {
  const { t } = useTranslation()

  /** Sentence + muted detail suffixes, per event kind (правки §5). */
  function describe(e: OverviewEvent): { text: string; details: string[] } {
    const meta = (e.meta ?? {}) as Record<string, string | number | null>
    const user = e.target?.tag ?? e.actor?.tag ?? t("overview.events.someone")
    const by = e.actor?.tag ?? t("overview.events.someone")
    const channel = e.channel?.name ?? "unknown"
    const details: string[] = []

    const push = (key: string, opts: Record<string, unknown>) => details.push(t(key, opts))
    if (e.reason && e.reason !== "Not specified") push("overview.events.sfx.reason", { reason: e.reason })

    let key = `overview.events.tpl.${e.kind}`
    switch (e.kind) {
      case "member_join":
        if (meta.inviteCode) push("overview.events.sfx.via", { code: meta.inviteCode })
        break
      case "message_delete":
        // No audit executor ⇒ the author removed their own message.
        if (!e.actor) key = "overview.events.tpl.message_delete_self"
        break
      case "member_warn":
        if (meta.warnCount) push("overview.events.sfx.warn", { n: meta.warnCount, max: meta.warnMax ?? 5 })
        break
      case "level_up":
        break
      case "boost_add":
        if (meta.boostLevel != null) push("overview.events.sfx.boostLevel", { level: meta.boostLevel })
        break
      case "reaction_spike":
        push("overview.events.sfx.spike", { count: meta.count, minutes: meta.windowMinutes ?? 5 })
        break
      case "stream_online":
        if (meta.game) details.push(String(meta.game))
        break
      case "stream_offline":
        if (meta.duration) push("overview.events.sfx.duration", { duration: meta.duration })
        break
      default:
        break
    }

    const text = t(key, {
      user,
      by,
      channel,
      level: meta.level ?? "",
      defaultValue: t("overview.events.generic", { kind: e.kind.replace(/_/g, " ") }),
    })
    return { text, details }
  }

  return (
    <Panel className={cn("flex min-h-[280px] flex-col overflow-hidden", className)}>
      <PanelHead icon={<Bell className="h-4 w-4 text-violet-300" />} title={t("overview.events.title")} />
      {data.events.length === 0 ? (
        <Empty text={t("overview.events.empty")} />
      ) : (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
          {data.events.map((e) => {
            const style = EVENT_STYLE[e.kind] ?? EVENT_STYLE.message_delete
            const { text, details } = describe(e)
            return (
              <div key={e.id} className="flex items-start gap-2">
                <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg", style.cls)}>
                  {style.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] leading-relaxed text-white/70">
                    {withAvatars(text, [e.actor, e.target])}
                  </p>
                  <p className="mt-0.5 text-[10px] text-white/30">
                    {[...details, timeAgo(e.createdAt)].join(" · ")}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}

// ── Skeletons + styles ────────────────────────────────────

function OverviewSkeleton() {
  const bar = "animate-pulse rounded-2xl border border-white/5 bg-white/[0.03]"
  return (
    <>
      <div className={cn(bar, "h-[130px] shrink-0")} />
      <div className={cn(bar, "h-[120px] shrink-0")} />
      <div className="grid flex-1 gap-3 md:grid-cols-2 lg:grid-cols-3 lg:grid-rows-[auto_minmax(320px,1fr)]">
        <div className={cn(bar, "h-[130px]")} />
        <div className={cn(bar, "h-[130px]")} />
        <div className={cn(bar, "h-[130px]")} />
        <div className={cn(bar, "min-h-[280px]")} />
        <div className={cn(bar, "min-h-[280px]")} />
        <div className={cn(bar, "min-h-[280px]")} />
      </div>
    </>
  )
}

function OverviewStyles() {
  return (
    <style>{`
      .ov-hero {
        background:
          linear-gradient(90deg, rgba(35,29,92,.94) 0%, rgba(35,29,92,.72) 55%, rgba(35,29,92,.42) 100%),
          url('/brand/hero-bg-2880x1200.webp') center / cover,
          #231D5C;
        border: 2px solid #241F45 !important;
        box-shadow: -5px 5px 0 #FFB58A, 5px 3px 0 #B4A6FF, 0 24px 50px rgba(8,5,30,.4);
      }
      .ov-logo {
        background: linear-gradient(135deg, #7FD6B8, #5E54C4);
        border: 3px solid #241F45;
        box-shadow: -3px 3px 0 #FFB58A, 3px 2px 0 #B4A6FF;
      }
      .ov-const-on { filter: drop-shadow(0 0 6px rgba(255,218,120,.9)); }
      .ov-const-pulse { animation: ovConst 1.8s ease-out infinite; transform-origin: center; transform-box: fill-box; }
      @keyframes ovConst { from { transform: scale(.6); opacity: 1; } to { transform: scale(1.6); opacity: 0; } }
      .ov-dot { box-shadow: 0 0 8px rgba(52,211,153,.9); }
      .ov-panel { transition: border-color .2s ease, box-shadow .2s ease; }
      .ov-panel { border-radius: 22px; background: linear-gradient(160deg, rgba(255,255,255,.09), rgba(255,255,255,.025)), #231D5C; box-shadow: 0 16px 34px rgba(8,5,30,.28); }
      .ov-panel:hover { border-color: rgba(255,218,120,.4); }
      .ov-metric { transition: opacity .25s ease; }
      .ov-scroll-x { scrollbar-width: thin; }
      .ov-scroll-x::-webkit-scrollbar { height: 4px; }
      .ov-scroll-x::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
      .ov-fade { animation: ovFade .25s ease; }
      @keyframes ovFade { from { opacity: 0; transform: translateY(-3px);} to { opacity: 1; transform: none;} }
      @keyframes ovPulse {
        0%,100% { box-shadow: 0 0 0 0 rgba(124,131,247,.5); transform: scale(1); }
        50% { box-shadow: 0 0 0 7px rgba(124,131,247,0); transform: scale(1.08); }
      }
      .ov-pulse { animation: ovPulse 2.2s ease-in-out infinite; }
      .ov-panic { box-shadow: 0 8px 26px rgba(239,68,68,.32); }
      /* Mobile: nothing hover-only, and tap targets stay ≥44px. */
      @media (pointer: coarse) {
        .ov-panel button, .ov-panel a { min-height: 44px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .ov-pulse, .ov-fade, .animate-pulse, .ov-const-pulse { animation: none !important; }
        .ov-panel, .ov-metric { transition: none !important; }
      }
    `}</style>
  )
}
