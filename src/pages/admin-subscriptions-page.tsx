import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AdminHeader } from "@/components/admin-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Gem, Loader2, Search, X, XCircle } from "lucide-react"
import {
  ApiError,
  adminCancelSubscription,
  adminGrantSubscription,
  adminListSubscriptions,
  adminSearchGuilds,
  adminSearchUserGuilds,
  adminSubscriptionHistory,
  type AdminGuildHit,
  type AdminSubscriptionAuditRow,
  type AdminSubscriptionRow,
} from "@/lib/api"
import { cn } from "@/lib/utils"

const DURATION_PRESETS = [
  { days: 7, label: "7 днів" },
  { days: 30, label: "30 днів" },
  { days: 90, label: "90 днів" },
  { days: 180, label: "180 днів" },
  { days: 365, label: "Рік" },
] as const

const DAY = 24 * 60 * 60 * 1000
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("uk-UA")

/**
 * Owner admin — Manage Subscriptions (Misha's TZ §15).
 * Per-server grants (§15.1): search by user or by guild, grant for a fixed
 * term with a reason, cancel immediately (Stripe subs are cancelled via the
 * Stripe API too), full audit history.
 */
export function AdminSubscriptionsPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<"active" | "all" | "history">("active")
  const [subs, setSubs] = useState<AdminSubscriptionRow[]>([])
  const [subsLoading, setSubsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [finderOpen, setFinderOpen] = useState(false)
  const [selected, setSelected] = useState<AdminGuildHit | null>(null)

  function onApiError(e: unknown): string {
    if (e instanceof ApiError && e.status === 401) {
      navigate("/login", { replace: true })
      return ""
    }
    if (e instanceof ApiError && e.status === 403) return "Немає доступу"
    return e instanceof Error ? e.message : "Помилка"
  }

  async function loadSubs() {
    setSubsLoading(true)
    try {
      setSubs(await adminListSubscriptions())
    } catch (e) {
      setError(onApiError(e))
    } finally {
      setSubsLoading(false)
    }
  }

  useEffect(() => {
    void loadSubs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const subByGuild = new Map(subs.map((s) => [s.guildId, s]))
  const active = subs.filter((s) => s.active)
  const viaStripe = active.filter((s) => s.source === "stripe").length
  // "Now" is read once per mount: good enough for a 7-day warning, and keeps render pure.
  const [now] = useState(() => Date.now())
  const expiring = active.filter((s) => s.until && new Date(s.until).getTime() - now < 7 * DAY)
  const rows = tab === "active" ? active : subs

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Клієнти" title="Підписки Premium" />
      <main className="lvl-fit mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div className="lvl-stats">
          <Stat label="Активні" value={subsLoading ? "…" : active.length} gold />
          <Stat label="Оплачені через Stripe" value={subsLoading ? "…" : viaStripe} />
          <Stat label="Видані вручну" value={subsLoading ? "…" : active.length - viaStripe} />
          <Stat
            label="Закінчуються за 7 днів"
            value={subsLoading ? "…" : expiring.length}
            tone={expiring.length > 0 ? "warn" : undefined}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="lvl-tabs" role="tablist" aria-label="Вид">
            {(
              [
                { v: "active" as const, label: "Активні", count: active.length },
                { v: "all" as const, label: "Усі", count: subs.length },
                { v: "history" as const, label: "Історія", count: null },
              ]
            ).map((o) => (
              <button
                key={o.v}
                type="button"
                role="tab"
                aria-selected={tab === o.v}
                className={cn("lvl-tab", tab === o.v && "on")}
                onClick={() => setTab(o.v)}
              >
                {o.label}
                {o.count != null && <span>{o.count}</span>}
              </button>
            ))}
          </div>
          <Button onClick={() => setFinderOpen((v) => !v)}>
            <Gem className="h-4 w-4" />
            Видати Premium вручну
          </Button>
        </div>

        {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}

        {finderOpen && (
          <ServerFinder
            onApiError={onApiError}
            subByGuild={subByGuild}
            selectedId={selected?.guildId ?? null}
            onPick={setSelected}
            onClose={() => setFinderOpen(false)}
          />
        )}

        {tab === "history" ? (
          <HistoryTab onApiError={onApiError} />
        ) : (
          <div className="lvl-fill-row flex flex-wrap items-start gap-5">
            <div className="lvl-panel min-w-0 flex-[3_1_520px] overflow-x-auto">
              {subsLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
                </div>
              ) : rows.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
                  {tab === "active" ? "Активних підписок немає." : "Підписок ще немає."}
                </p>
              ) : (
                <table className="lvl-table">
                  <thead>
                    <tr>
                      <th scope="col">Сервер</th>
                      <th scope="col">Тип</th>
                      <th scope="col">Стан</th>
                      <th scope="col">Початок</th>
                      <th scope="col">
                        <span className="sr-only">Дії</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => {
                      const soon = s.active && s.until && new Date(s.until).getTime() - now < 7 * DAY
                      return (
                        <tr key={s.guildId} className={cn(selected?.guildId === s.guildId && "on")}>
                          <td>
                            <span className="block font-semibold text-[#FFF6E6]">{s.guildName ?? s.guildId}</span>
                            {!s.botOnGuild && <span className="text-xs text-[#FFB58A]">бота видалено з сервера</span>}
                          </td>
                          <td>
                            <span className={cn("lvl-badge", s.source === "stripe" ? "lvl-badge-gold" : "lvl-badge-soft")}>
                              {s.source === "stripe" ? "Stripe" : "Видано вручну"}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            {s.active ? (
                              <span className={soon ? "text-[#FFB58A]" : "text-[#8DDAC5]"}>
                                {s.until ? `до ${fmtDate(s.until)}` : "безстроково"}
                              </span>
                            ) : (
                              <span className="text-[#B9AEE8]">неактивна</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap">{s.since ? fmtDate(s.since) : "—"}</td>
                          <td className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setSelected({
                                  guildId: s.guildId,
                                  name: s.guildName ?? s.guildId,
                                  iconUrl: null,
                                  memberCount: null,
                                })
                              }
                            >
                              Керувати
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {selected && (
              <GrantPanel
                key={selected.guildId}
                hit={selected}
                sub={subByGuild.get(selected.guildId) ?? null}
                onApiError={onApiError}
                onChanged={() => void loadSubs()}
                onClose={() => setSelected(null)}
              />
            )}
          </div>
        )}
      </main>
    </div>
  )
}

function Stat({
  label,
  value,
  tone,
  gold,
}: {
  label: string
  value: number | string
  tone?: "warn"
  gold?: boolean
}) {
  return (
    <div className={cn("lvl-stat", gold && "!border-2 !border-[#FFDA78]/50 !bg-[#FFDA78]/10")}>
      <span className={cn("lvl-stat-label", gold && "!text-[#FFD66E]")}>{label}</span>
      <span className={cn("lvl-stat-value", tone === "warn" && "text-[#FFB58A]")}>{value}</span>
    </div>
  )
}

/** Search by user or by server, then pick the server to manage. */
function ServerFinder({
  onApiError,
  subByGuild,
  selectedId,
  onPick,
  onClose,
}: {
  onApiError: (e: unknown) => string
  subByGuild: Map<string, AdminSubscriptionRow>
  selectedId: string | null
  onPick: (hit: AdminGuildHit) => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<"user" | "guild">("user")
  const [q, setQ] = useState("")
  const [searching, setSearching] = useState(false)
  const [hits, setHits] = useState<AdminGuildHit[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function search() {
    if (!q.trim()) return
    setSearching(true)
    setError(null)
    try {
      setHits(mode === "user" ? await adminSearchUserGuilds(q.trim()) : await adminSearchGuilds(q.trim()))
    } catch (e) {
      setError(onApiError(e))
      setHits(null)
    } finally {
      setSearching(false)
    }
  }

  return (
    <section
      aria-label="Знайти сервер"
      className="space-y-3 rounded-3xl border-2 border-[#FFDA78]/45 bg-gradient-to-br from-[#FFDA78]/[0.12] to-white/[0.03] p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Знайти сервер</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#E6DEFF]">
            Підписка діє на один сервер. Щоб подарувати Premium людині з кількома серверами, видай його кожному
            серверу окремо.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрити пошук"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/25 text-[#FFF6E6] hover:border-[#FFDA78] hover:text-[#FFDA78]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="lvl-tabs" role="group" aria-label="Шукати за">
          <button
            type="button"
            aria-pressed={mode === "user"}
            className={cn("lvl-tab", mode === "user" && "on")}
            onClick={() => setMode("user")}
          >
            За користувачем
          </button>
          <button
            type="button"
            aria-pressed={mode === "guild"}
            className={cn("lvl-tab", mode === "guild" && "on")}
            onClick={() => setMode("guild")}
          >
            За сервером
          </button>
        </div>
        <div className="flex min-w-0 flex-1 gap-2">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void search()}
            placeholder={mode === "user" ? "Discord ID або нік користувача" : "ID або назва сервера"}
            aria-label="Пошуковий запит"
          />
          <Button onClick={() => void search()} disabled={searching || !q.trim()} aria-label="Шукати">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {hits && hits.length === 0 && (
        <p className="text-sm text-[hsl(var(--muted-foreground))]">
          {mode === "user"
            ? "Не знайдено серверів, де ця людина власник чи адмін і стоїть бот."
            : "Не знайдено серверів із ботом за цим запитом."}
        </p>
      )}

      {hits && hits.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {hits.map((h) => {
            const sub = subByGuild.get(h.guildId)
            return (
              <button
                key={h.guildId}
                type="button"
                onClick={() => onPick(h)}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors",
                  selectedId === h.guildId
                    ? "border-[#FFDA78] bg-[#FFDA78]/10"
                    : "border-white/15 hover:border-[#FFDA78]/60",
                )}
              >
                {h.iconUrl ? (
                  <img src={h.iconUrl} alt="" className="h-9 w-9 rounded-full" />
                ) : (
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-xs">
                    {h.name[0]?.toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-[#FFF6E6]">{h.name}</span>
                  <span className="block truncate text-xs text-[#B9AEE8]">
                    {h.guildId}
                    {h.userRole ? ` · роль: ${h.userRole}` : ""}
                    {h.memberCount != null ? ` · ${h.memberCount} учасників` : ""}
                  </span>
                </span>
                {sub?.active ? (
                  <span className={cn("lvl-badge", sub.source === "stripe" ? "lvl-badge-gold" : "lvl-badge-soft")}>
                    {sub.source === "stripe" ? "Stripe" : "вручну"}
                  </span>
                ) : (
                  <span className="text-xs text-[#B9AEE8]">Free</span>
                )}
              </button>
            )
          })}
        </div>
      )}

      {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}
    </section>
  )
}

function GrantPanel({
  hit,
  sub,
  onApiError,
  onChanged,
  onClose,
}: {
  hit: AdminGuildHit
  sub: AdminSubscriptionRow | null
  onApiError: (e: unknown) => string
  onChanged: () => void
  onClose: () => void
}) {
  const [days, setDays] = useState<number>(30)
  const [customDays, setCustomDays] = useState("")
  const [useCustom, setUseCustom] = useState(false)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const effectiveDays = useCustom ? parseInt(customDays, 10) || 0 : days

  async function grant() {
    setBusy(true)
    setError(null)
    setMsg(null)
    try {
      await adminGrantSubscription({ guildId: hit.guildId, days: effectiveDays, reason: reason.trim() || undefined })
      setMsg(`Premium увімкнено на ${effectiveDays} дн.`)
      onChanged()
    } catch (e) {
      setError(onApiError(e))
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!confirm(`Скасувати підписку сервера «${hit.name}»? Premium вимкнеться одразу.`)) return
    setBusy(true)
    setError(null)
    setMsg(null)
    try {
      await adminCancelSubscription({ guildId: hit.guildId, reason: reason.trim() || undefined })
      setMsg("Підписку скасовано. Налаштування збережені й повернуться з новою підпискою.")
      onChanged()
    } catch (e) {
      setError(onApiError(e))
    } finally {
      setBusy(false)
    }
  }

  const chip = (on: boolean) =>
    cn(
      "min-h-9 rounded-full border-2 px-3 text-xs font-semibold transition-colors",
      on ? "border-[#241F45] bg-[#FFDA78] text-[#241F45]" : "border-white/20 text-[#E6DEFF] hover:border-[#FFDA78]/60",
    )

  return (
    <aside className="lvl-sidepanel flex-[1_1_340px]" aria-label={`Підписка сервера ${hit.name}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <Gem className="h-4 w-4 shrink-0 text-[#FFDA78]" />
            <span className="truncate">{hit.name}</span>
          </h2>
          <p className="mt-1 text-sm text-[#E6DEFF]">
            {sub?.active
              ? `Активна підписка (${sub.source === "stripe" ? "Stripe" : "видана вручну"})${
                  sub.until ? ` до ${fmtDate(sub.until)}` : ", безстроково"
                }`
              : "Активної підписки немає"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрити"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/25 text-[#FFF6E6] hover:border-[#FFDA78] hover:text-[#FFDA78]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-2">
        <Label>Термін</Label>
        <div className="flex flex-wrap gap-2">
          {DURATION_PRESETS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={!useCustom && days === p.days}
              onClick={() => {
                setUseCustom(false)
                setDays(p.days)
              }}
              className={chip(!useCustom && days === p.days)}
            >
              {p.label}
            </button>
          ))}
          <button type="button" aria-pressed={useCustom} onClick={() => setUseCustom(true)} className={chip(useCustom)}>
            Свій
          </button>
          {useCustom && (
            <Input
              type="number"
              min={1}
              max={3650}
              value={customDays}
              onChange={(e) => setCustomDays(e.target.value)}
              placeholder="днів"
              aria-label="Кількість днів"
              className="h-9 w-24"
            />
          )}
        </div>
      </div>

      <div className="grid gap-2">
        <Label>Причина (необовʼязково)</Label>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Подарунок, партнер, компенсація…"
        />
      </div>

      {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}
      {msg && <p className="text-sm text-[#8DDAC5]">{msg}</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void grant()} disabled={busy || effectiveDays < 1}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gem className="h-4 w-4" />}
          Увімкнути Premium
        </Button>
        {sub?.active && (
          <Button variant="outline" onClick={() => void cancel()} disabled={busy}>
            <XCircle className="h-4 w-4" />
            Скасувати підписку
          </Button>
        )}
      </div>
    </aside>
  )
}

function HistoryTab({ onApiError }: { onApiError: (e: unknown) => string }) {
  const [rows, setRows] = useState<AdminSubscriptionAuditRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    adminSubscriptionHistory()
      .then(setRows)
      .catch((e) => setError(onApiError(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (error) return <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>
  if (!rows)
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
      </div>
    )

  return (
    <div className="lvl-panel lvl-fill overflow-x-auto">
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">Операцій ще не було.</p>
      ) : (
        <table className="lvl-table">
          <thead>
            <tr>
              <th scope="col">Коли</th>
              <th scope="col">Дія</th>
              <th scope="col">Сервер</th>
              <th scope="col">Хто</th>
              <th scope="col">Термін</th>
              <th scope="col">Причина</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{new Date(r.createdAt).toLocaleString("uk-UA")}</td>
                <td>
                  <span className={cn("lvl-badge", r.action === "grant" ? "lvl-badge-ok" : "lvl-badge-bad")}>
                    {r.action === "grant" ? "Видано" : "Скасовано"}
                  </span>
                </td>
                <td>
                  <span className="block font-semibold text-[#FFF6E6]">{r.guildName ?? r.guildId}</span>
                  <span className="font-mono text-[11px] text-[#B9AEE8]">{r.guildId}</span>
                </td>
                <td>{r.adminName ?? r.adminId}</td>
                <td className="whitespace-nowrap">{r.durationDays ? `${r.durationDays} дн.` : "—"}</td>
                <td>{r.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
