import { useCallback, useEffect, useRef, useState } from "react"
import { useOutletContext } from "react-router-dom"
import {
  AlertTriangle,
  Bug,
  Database,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Zap,
} from "lucide-react"
import {
  DEV_LOGS_STREAM_URL,
  devDiscordApiLogs,
  devErrorGroups,
  devLogsCsvUrl,
  devReplayStripe,
  devRetentionStats,
  devRunRetention,
  devSetErrorStatus,
  devStripeLogs,
  devSystemLogs,
  type DevDiscordApiRow,
  type DevErrorGroup,
  type DevMe,
  type DevRetentionStats,
  type DevStripeLog,
  type DevSystemLog,
} from "@/lib/api"
import { cn } from "@/lib/utils"

type Tab = "system" | "errors" | "integrations" | "retention"

const LEVEL_STYLE: Record<string, string> = {
  debug: "text-white/30",
  info: "text-cyan-300",
  warn: "text-amber-300",
  error: "text-red-400",
  fatal: "text-red-300",
}

export function DevLogsPage() {
  const me = useOutletContext<DevMe>()
  const [tab, setTab] = useState<Tab>("system")

  return (
    <div className="lvl-fit space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Логи й помилки</h1>
        <p className="text-xs text-white/45">
          Вивід бота, згруповані помилки, доставки інтеграцій і зберігання.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["system", "Системні"],
            ["errors", "Помилки"],
            ["integrations", "Інтеграції"],
            ["retention", "Зберігання"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setTab(v)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs font-medium",
              tab === v
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="lvl-fill pr-1">
        {tab === "system" && <SystemTab />}
        {tab === "errors" && <ErrorsTab me={me} />}
        {tab === "integrations" && <IntegrationsTab me={me} />}
        {tab === "retention" && <RetentionTab me={me} />}
      </div>
    </div>
  )
}

// ── System logs with live tail ────────────────────────────

function SystemTab() {
  const [rows, setRows] = useState<DevSystemLog[] | null>(null)
  const [level, setLevel] = useState("")
  const [q, setQ] = useState("")
  const [module, setModule] = useState("")
  const [tailing, setTailing] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const filters = { level: level || undefined, q: q.trim() || undefined, module: module.trim() || undefined }

  const load = useCallback(async () => {
    try {
      setRows(await devSystemLogs({ ...filters, limit: 200 }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, q, module])

  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [load])

  // Tail: the SSE connection is opened only while running, so pausing is a
  // real disconnect rather than a buffer that keeps growing in the background.
  const filterRef = useRef({ level, module, q })
  filterRef.current = { level, module, q }
  useEffect(() => {
    if (!tailing) return
    const source = new EventSource(DEV_LOGS_STREAM_URL, { withCredentials: true })
    source.onmessage = (msg) => {
      try {
        const entry = JSON.parse(msg.data) as DevSystemLog
        if (entry.level === "ping") return
        const f = filterRef.current
        if (f.level && entry.level !== f.level) return
        if (f.module && !(entry.module ?? "").toLowerCase().includes(f.module.toLowerCase())) return
        if (f.q && !entry.message.toLowerCase().includes(f.q.toLowerCase())) return
        setRows((prev) => [{ ...entry, id: `live-${Math.random()}` }, ...(prev ?? [])].slice(0, 300))
      } catch {
        /* ignore malformed frame */
      }
    }
    return () => source.close()
  }, [tailing])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Пошук у тексті повідомлень"
            className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
        </div>
        <input
          value={module}
          onChange={(e) => setModule(e.target.value)}
          placeholder="модуль"
          className="dev-mono w-[130px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
        />
        {["", "debug", "info", "warn", "error", "fatal"].map((l) => (
          <button
            key={l || "all"}
            type="button"
            onClick={() => setLevel(l)}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-xs",
              level === l
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {l || "all"}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setTailing((v) => !v)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs",
            tailing
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-white/10 text-white/60 hover:bg-white/5",
          )}
        >
          {tailing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          {tailing ? "Tailing" : "Tail"}
        </button>
        <a
          href={devLogsCsvUrl(filters)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
        >
          <Download className="h-3 w-3" />
          CSV
        </a>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="dev-card max-h-[65vh] divide-y divide-white/5 overflow-y-auto">
          {rows.map((r) => (
            <div key={r.id} className="px-3 py-1.5">
              <button
                type="button"
                onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                className="flex w-full items-baseline gap-2 text-left"
              >
                <span className="dev-mono shrink-0 text-[10px] text-white/25">
                  {new Date(r.createdAt).toLocaleTimeString()}
                </span>
                <span
                  className={cn(
                    "dev-mono w-10 shrink-0 text-[10px] uppercase",
                    LEVEL_STYLE[r.level] ?? "text-white/40",
                  )}
                >
                  {r.level}
                </span>
                <span className="dev-mono shrink-0 text-[10px] text-[#FFDA78]">{r.module ?? "—"}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-white/75">{r.message}</span>
              </button>
              {expanded === r.id && (
                <div className="mt-1 space-y-1 rounded-lg bg-black/40 p-2">
                  <p className="dev-mono whitespace-pre-wrap break-words text-[11px] text-white/70">
                    {r.message}
                  </p>
                  {r.stack && (
                    <pre className="dev-mono max-h-48 overflow-auto whitespace-pre-wrap text-[10px] text-red-300/80">
                      {r.stack}
                    </pre>
                  )}
                  <p className="dev-mono text-[10px] text-white/30">
                    {new Date(r.createdAt).toLocaleString()}
                    {r.guildId ? ` · guild ${r.guildId}` : ""}
                    {r.traceId ? ` · trace ${r.traceId}` : ""}
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Error groups ──────────────────────────────────────────

function ErrorsTab({ me }: { me: DevMe }) {
  const [rows, setRows] = useState<DevErrorGroup[] | null>(null)
  const [status, setStatus] = useState("")
  const [expanded, setExpanded] = useState<string | null>(null)

  const load = useCallback(async () => {
    setRows(await devErrorGroups(status || undefined).catch(() => []))
  }, [status])

  useEffect(() => {
    void load()
  }, [load])

  async function setGroupStatus(group: DevErrorGroup, next: string) {
    await devSetErrorStatus(group.id, next).catch(() => null)
    await load()
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {["", "new", "in_progress", "resolved", "ignored"].map((s) => (
          <button
            key={s || "all"}
            type="button"
            onClick={() => setStatus(s)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs",
              status === s
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {s ? s.replace("_", " ") : "all"}
          </button>
        ))}
      </div>

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-white/40">Помилок не зафіксовано.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((g) => (
            <div key={g.id} className="dev-card p-3">
              <button
                type="button"
                onClick={() => setExpanded(expanded === g.id ? null : g.id)}
                className="flex w-full items-start gap-2 text-left"
              >
                <Bug
                  className={cn(
                    "mt-0.5 h-4 w-4 shrink-0",
                    g.status === "resolved" ? "text-emerald-400" : "text-red-400",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-white/85">
                    {g.type} <span className="dev-mono text-white/40">· {g.module}</span>
                  </p>
                  <p className="truncate text-[11px] text-white/50">{g.message}</p>
                  <p className="dev-mono text-[10px] text-white/30">
                    ×{g.count} · {g.guilds} server(s) · first{" "}
                    {new Date(g.firstSeenAt).toLocaleDateString()} · last{" "}
                    {new Date(g.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px]",
                    g.status === "new"
                      ? "bg-red-500/15 text-red-300"
                      : g.status === "in_progress"
                        ? "bg-amber-500/15 text-amber-300"
                        : g.status === "resolved"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-white/10 text-white/40",
                  )}
                >
                  {g.status.replace("_", " ")}
                </span>
              </button>

              {expanded === g.id && (
                <div className="mt-2 space-y-2">
                  {g.stack && (
                    <pre className="dev-mono max-h-56 overflow-auto rounded-lg bg-black/40 p-2 text-[10px] text-red-300/80">
                      {g.stack}
                    </pre>
                  )}
                  {me.capabilities.write && (
                    <div className="flex flex-wrap gap-1.5">
                      {["new", "in_progress", "resolved", "ignored"].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void setGroupStatus(g, s)}
                          disabled={g.status === s}
                          className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/65 hover:bg-white/5 disabled:opacity-30"
                        >
                          {s.replace("_", " ")}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Integrations ──────────────────────────────────────────

function IntegrationsTab({ me }: { me: DevMe }) {
  const [stripe, setStripe] = useState<DevStripeLog[] | null>(null)
  const [discord, setDiscord] = useState<DevDiscordApiRow[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([
      devStripeLogs().catch(() => []),
      devDiscordApiLogs(24).catch(() => []),
    ])
    setStripe(s)
    setDiscord(d)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function replay(row: DevStripeLog) {
    if (!confirm(`Replay ${row.eventType}? Handlers are idempotent, so this is safe.`)) return
    setBusy(row.id)
    try {
      await devReplayStripe(row.id)
      setNote(`Replayed ${row.eventType}`)
      await load()
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Replay failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      {note && <p className="text-xs text-white/60">{note}</p>}

      <div>
        <h2 className="dev-title mb-2 text-sm font-semibold text-white">Вебхуки Stripe</h2>
        {!stripe ? (
          <Loader2 className="h-5 w-5 animate-spin text-white/40" />
        ) : stripe.length === 0 ? (
          <p className="text-xs text-white/40">Доставок ще не було.</p>
        ) : (
          <div className="dev-card divide-y divide-white/5">
            {stripe.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px]",
                    row.status === "processed"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : row.status === "failed"
                        ? "bg-red-500/15 text-red-300"
                        : "bg-white/10 text-white/50",
                  )}
                >
                  {row.status}
                </span>
                <span className="dev-mono min-w-0 flex-1 truncate text-white/80">{row.eventType}</span>
                {row.error && <span className="truncate text-[11px] text-red-300">{row.error}</span>}
                <span className="dev-mono shrink-0 text-[10px] text-white/30">
                  {new Date(row.createdAt).toLocaleString()}
                </span>
                {me.capabilities.finances && (
                  <button
                    type="button"
                    disabled={busy === row.id}
                    onClick={() => void replay(row)}
                    title="Повторно обробити цю подію"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 hover:text-white"
                  >
                    {busy === row.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h2 className="dev-title mb-2 flex items-center gap-2 text-sm font-semibold text-white">
          <Zap className="h-4 w-4 text-amber-300" />
          Discord API (24 год)
        </h2>
        {!discord ? (
          <Loader2 className="h-5 w-5 animate-spin text-white/40" />
        ) : discord.length === 0 ? (
          <p className="text-xs text-white/40">За останні 24 години лімітів і помилок не було.</p>
        ) : (
          <div className="dev-card divide-y divide-white/5">
            {discord.map((row, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px]",
                    row.kind === "rate_limit"
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-red-500/15 text-red-300",
                  )}
                >
                  {row.kind.replace("_", " ")}
                </span>
                <span className="dev-mono min-w-0 flex-1 truncate text-white/70">{row.route}</span>
                {row.maxRetryAfterMs ? (
                  <span className="dev-mono shrink-0 text-white/40">
                    up to {Math.round(row.maxRetryAfterMs)}ms
                  </span>
                ) : null}
                <span className="dev-mono shrink-0 text-white/75">×{row.count}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-[11px] text-white/30">
        YouTube PubSubHubbub is not part of the stack yet — it will appear here when the integration
        lands.
      </p>
    </div>
  )
}

// ── Retention ─────────────────────────────────────────────

function RetentionTab({ me }: { me: DevMe }) {
  const [stats, setStats] = useState<DevRetentionStats | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    setStats(await devRetentionStats().catch(() => null))
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!stats) return <Loader2 className="h-5 w-5 animate-spin text-white/40" />

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="dev-card p-4">
          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/35">
            <Database className="h-3.5 w-3.5" />
            Рядків
          </p>
          <p className="dev-mono mt-1 text-xl font-semibold text-white">
            {stats.total.toLocaleString()}
          </p>
        </div>
        <div className="dev-card p-4">
          <p className="text-[10px] uppercase tracking-wider text-white/35">Розмір таблиці</p>
          <p className="dev-mono mt-1 text-xl font-semibold text-white">{stats.size}</p>
        </div>
        <div className="dev-card p-4">
          <p className="text-[10px] uppercase tracking-wider text-white/35">Розбиття таблиці</p>
          <p
            className={cn(
              "mt-1 text-sm font-semibold",
              stats.partitioned ? "text-emerald-300" : "text-amber-300",
            )}
          >
            {stats.partitioned ? "monthly partitions" : "single table"}
          </p>
          {!stats.partitioned && (
            <p className="mt-1 inline-flex items-start gap-1 text-[10px] text-amber-300/80">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
              Run the stage-6 migration before the app creates the table itself.
            </p>
          )}
        </div>
      </div>

      <div className="dev-card p-4">
        <p className="mb-2 text-[10px] uppercase tracking-wider text-white/35">
          Зберігання за рівнем
        </p>
        <div className="space-y-1.5">
          {Object.entries(stats.ttlDays).map(([level, days]) => (
            <div key={level} className="flex items-center gap-3 text-xs">
              <span className={cn("dev-mono w-12 uppercase", LEVEL_STYLE[level] ?? "text-white/50")}>
                {level}
              </span>
              <span className="text-white/45">{days} days</span>
              <span className="dev-mono ml-auto text-white/60">
                {(stats.byLevel[level] ?? 0).toLocaleString()} rows
              </span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-white/35">
          Очищення щоночі о 04:20 UTC. Журнал дій не чіпається.
        </p>
        {me.capabilities.dataDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!confirm("Run cleanup now? Rows past their TTL are deleted permanently.")) return
              setBusy(true)
              try {
                const res = await devRunRetention()
                setNote(
                  `Deleted: ${Object.entries(res.deleted)
                    .map(([k, v]) => `${k} ${v}`)
                    .join(", ")}`,
                )
                await load()
              } finally {
                setBusy(false)
              }
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            Очистити зараз
          </button>
        )}
        {note && <p className="mt-2 text-[11px] text-white/55">{note}</p>}
      </div>
    </div>
  )
}
