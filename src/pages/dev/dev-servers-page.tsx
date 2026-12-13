import { useCallback, useEffect, useState } from "react"
import { useOutletContext } from "react-router-dom"
import {
  AlertTriangle,
  Ban,
  Download,
  Loader2,
  LogOut,
  MessageSquare,
  Search,
  Trash2,
  X,
} from "lucide-react"
import {
  DEV_SERVERS_CSV_URL,
  devServerAction,
  devServerCard,
  devServers,
  type DevMe,
  type DevServerCard,
  type DevServerRow,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

export function DevServersPage() {
  const me = useOutletContext<DevMe>()
  const [rows, setRows] = useState<DevServerRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  const [q, setQ] = useState("")
  const [premium, setPremium] = useState<"" | "premium" | "free">("")
  const [minMembers, setMinMembers] = useState("")
  const [inactiveDays, setInactiveDays] = useState("")
  const [hasErrors, setHasErrors] = useState(false)

  const load = useCallback(async () => {
    try {
      setRows(
        await devServers({
          q: q.trim() || undefined,
          premium: premium || undefined,
          minMembers: Number(minMembers) || undefined,
          inactiveDays: Number(inactiveDays) || undefined,
          hasErrors: hasErrors || undefined,
        }),
      )
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [q, premium, minMembers, inactiveDays, hasErrors])

  // Debounced so typing in the search box doesn't hammer the API.
  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="lvl-fit space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h1 className="dev-title text-lg font-semibold text-white">Сервери</h1>
          <p className="text-xs text-white/45">
            {rows ? `${rows.length} shown` : "loading…"}
          </p>
        </div>
        <a
          href={DEV_SERVERS_CSV_URL}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
        >
          <Download className="h-3 w-3" />
          Експорт CSV
        </a>
      </div>

      <div className="dev-card flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Назва, ID сервера або власника"
            className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
        </div>
        {(["", "premium", "free"] as const).map((v) => (
          <button
            key={v || "all"}
            type="button"
            onClick={() => setPremium(v)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs",
              premium === v
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {v || "all"}
          </button>
        ))}
        <input
          value={minMembers}
          onChange={(e) => setMinMembers(e.target.value.replace(/\D/g, ""))}
          placeholder="мін. учасників"
          className="dev-mono w-[110px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-[#FFDA78]/60"
        />
        <input
          value={inactiveDays}
          onChange={(e) => setInactiveDays(e.target.value.replace(/\D/g, ""))}
          placeholder="inactive > days"
          className="dev-mono w-[130px] rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-[#FFDA78]/60"
        />
        <button
          type="button"
          onClick={() => setHasErrors((v) => !v)}
          className={cn(
            "rounded-lg border px-3 py-1.5 text-xs",
            hasErrors
              ? "border-red-500/50 bg-red-500/15 text-red-300"
              : "border-white/10 text-white/55 hover:bg-white/5",
          )}
        >
          з помилками
        </button>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="dev-card lvl-fill overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-white/5 text-left text-[10px] uppercase tracking-wider text-white/35">
                <th className="px-3 py-2 font-medium">Сервер</th>
                <th className="px-3 py-2 font-medium">Власник</th>
                <th className="px-3 py-2 text-right font-medium">Учасників</th>
                <th className="px-3 py-2 font-medium">Premium</th>
                <th className="px-3 py-2 font-medium">Встановлено</th>
                <th className="px-3 py-2 text-right font-medium">7d msgs</th>
                <th className="px-3 py-2 text-right font-medium">Помилки</th>
                <th className="px-3 py-2 font-medium">Статус</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.guildId}
                  onClick={() => setSelected(r.guildId)}
                  className="cursor-pointer border-b border-white/5 hover:bg-white/[0.03]"
                >
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      {r.iconUrl ? (
                        <img src={r.iconUrl} alt="" className="h-6 w-6 shrink-0 rounded-lg" />
                      ) : (
                        <span className="h-6 w-6 shrink-0 rounded-lg bg-white/10" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-white/90">{r.name}</p>
                        <p className="dev-mono text-[10px] text-white/30">{r.guildId}</p>
                      </div>
                    </div>
                  </td>
                  <td className="dev-mono px-3 py-2 text-xs text-white/50">
                    {r.ownerTag ?? r.ownerId ?? "—"}
                  </td>
                  <td className="dev-mono px-3 py-2 text-right text-white/70">
                    {r.members.toLocaleString()}
                  </td>
                  <td className="px-3 py-2">
                    {r.premium ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">
                        {r.premiumSource === "manual" ? "gift" : "paid"}
                      </span>
                    ) : (
                      <span className="text-[10px] text-white/25">free</span>
                    )}
                  </td>
                  <td className="dev-mono px-3 py-2 text-xs text-white/45">
                    {r.installedAt ? new Date(r.installedAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="dev-mono px-3 py-2 text-right text-white/60">{r.messages7d}</td>
                  <td
                    className={cn(
                      "dev-mono px-3 py-2 text-right",
                      r.errors > 0 ? "text-red-400" : "text-white/25",
                    )}
                  >
                    {r.errors}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        "text-[10px]",
                        r.status === "active"
                          ? "text-emerald-400"
                          : r.status === "blocked"
                            ? "text-red-400"
                            : "text-white/35",
                      )}
                    >
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <ServerCardPanel
          guildId={selected}
          me={me}
          onClose={() => setSelected(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  )
}

// ── Server card ───────────────────────────────────────────

function ServerCardPanel({
  guildId,
  me,
  onClose,
  onChanged,
}: {
  guildId: string
  me: DevMe
  onClose: () => void
  onChanged: () => void
}) {
  const [card, setCard] = useState<DevServerCard | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setCard(await devServerCard(guildId))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [guildId])

  useEffect(() => {
    void load()
  }, [load])

  async function act(action: string, body: Record<string, unknown> = {}, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return
    setBusy(action)
    setError(null)
    try {
      await devServerAction(guildId, action, body)
      await load()
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" onClick={onClose}>
      <aside
        className="dev-root h-full w-full max-w-xl overflow-y-auto border-l border-white/10 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start gap-3">
          {card?.iconUrl ? (
            <img src={card.iconUrl} alt="" className="h-12 w-12 rounded-xl" />
          ) : (
            <span className="h-12 w-12 rounded-xl bg-white/10" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="dev-title truncate text-base font-semibold text-white">
              {card?.name ?? guildId}
            </h2>
            <p className="dev-mono text-[11px] text-white/35">{guildId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && <p className="mb-3 text-sm text-red-300">{error}</p>}

        {!card ? (
          <Loader2 className="h-5 w-5 animate-spin text-white/40" />
        ) : (
          <div className="space-y-4">
            {!card.present && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Бота вже немає на цьому сервері, нижче історичні дані.
              </p>
            )}
            {card.blocked && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                Blocked {new Date(card.blocked.at).toLocaleString()}
                {card.blocked.reason ? ` · ${card.blocked.reason}` : ""}
              </p>
            )}

            <Section title="Огляд">
              <Fact label="Власник" value={card.owner ? `${card.owner.tag} (${card.owner.id})` : "—"} />
              <Fact label="Учасників" value={card.members?.toLocaleString() ?? "—"} />
              <Fact label="Канали / ролі" value={`${card.channels ?? "—"} / ${card.roles ?? "—"}`} />
              <Fact
                label="Сервер створено"
                value={card.createdAt ? new Date(card.createdAt).toLocaleDateString() : "—"}
              />
              <Fact
                label="Бот встановлено"
                value={card.installedAt ? new Date(card.installedAt).toLocaleDateString() : "—"}
              />
              <Fact label="Використані команди" value={String(card.commands)} />
              <Fact
                label="Остання активність"
                value={card.lastActiveAt ? new Date(card.lastActiveAt).toLocaleString() : "never"}
              />
            </Section>

            <Section title="Підписка">
              {card.subscription ? (
                <>
                  <Fact
                    label="Стан"
                    value={`${card.subscription.active ? "active" : "inactive"} · ${card.subscription.source}`}
                  />
                  <Fact
                    label="До"
                    value={
                      card.subscription.until
                        ? new Date(card.subscription.until).toLocaleString()
                        : "open-ended"
                    }
                  />
                  <Fact label="З" value={new Date(card.subscription.since).toLocaleDateString()} />
                  {card.subscription.externalId && (
                    <Fact label="Stripe id" value={card.subscription.externalId} mono />
                  )}
                </>
              ) : (
                <p className="text-xs text-white/35">Підписки немає.</p>
              )}
              {card.payments.length > 0 && (
                <div className="mt-2 space-y-1">
                  {card.payments.map((p) => (
                    <div key={p.id} className="flex items-center gap-2 text-[11px] text-white/55">
                      <span className="dev-mono">{new Date(p.createdAt).toLocaleDateString()}</span>
                      <span>{p.kind}</span>
                      <span className="dev-mono ml-auto">
                        {p.provider === "manual" ? "gift" : formatCents(p.amount, p.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="Модулі">
              <div className="grid grid-cols-2 gap-1.5">
                {card.modules.map((m) => (
                  <div
                    key={m.key}
                    className="flex items-center gap-2 rounded-lg border border-white/5 px-2 py-1.5 text-xs"
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        m.enabled ? "bg-emerald-400" : m.configured ? "bg-amber-400" : "bg-white/15",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate text-white/70">{m.label}</span>
                    {me.capabilities.dataDelete && m.configured && (
                      <button
                        type="button"
                        title="Скинути налаштування цього модуля"
                        onClick={() =>
                          void act(
                            `modules/${m.key}/reset`,
                            {},
                            `Wipe ${m.label} configuration for this server? This cannot be undone.`,
                          )
                        }
                        className="text-white/25 hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </Section>

            <Section title="Останні події">
              {card.events.length === 0 ? (
                <p className="text-xs text-white/35">Записів немає.</p>
              ) : (
                <div className="space-y-1">
                  {card.events.slice(0, 10).map((e) => (
                    <div key={e.id} className="flex items-center gap-2 text-[11px]">
                      <span className="dev-mono text-[#FFDA78]">{e.kind}</span>
                      <span className="dev-mono ml-auto text-white/30">
                        {new Date(e.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="Дії">
              <div className="flex flex-wrap gap-2">
                {me.capabilities.premiumGrant && (
                  <>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        const days = prompt("Grant premium for how many days?", "30")
                        if (days) void act("premium/grant", { days: Number(days) })
                      }}
                      className="rounded-lg bg-[#FFDA78] px-3 py-1.5 text-xs font-semibold text-[#241F45]"
                    >
                      Видати Premium
                    </button>
                    {card.subscription?.active && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void act("premium/revoke", {}, "Revoke premium for this server?")
                        }
                        className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
                      >
                        Забрати Premium
                      </button>
                    )}
                  </>
                )}
                {me.capabilities.write && (
                  <>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        const message = prompt("Message to send to the server owner:")
                        if (message) void act("message-owner", { message })
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
                    >
                      <MessageSquare className="h-3 w-3" />
                      Написати власнику
                    </button>
                    {card.present && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void act("leave", {}, `Make the bot leave ${card.name}?`)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
                      >
                        <LogOut className="h-3 w-3" />
                        Вивести бота
                      </button>
                    )}
                    {card.blocked ? (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void act("unblock")}
                        className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
                      >
                        Розблокувати
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          const typed = prompt(
                            `Blocking makes the bot leave and refuse re-invites.\nType the server name to confirm:`,
                          )
                          if (typed !== card.name) return
                          const reason = prompt("Reason (optional):") ?? ""
                          void act("block", { reason })
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
                      >
                        <Ban className="h-3 w-3" />
                        Заблокувати сервер
                      </button>
                    )}
                  </>
                )}
                {busy && <Loader2 className="h-4 w-4 animate-spin text-white/40" />}
              </div>
              {!me.capabilities.write && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-white/35">
                  <AlertTriangle className="h-3 w-3" />
                  Твоя роль тут лише для перегляду.
                </p>
              )}
            </Section>
          </div>
        )}
      </aside>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="dev-card p-3">
      <p className="mb-2 text-[10px] uppercase tracking-wider text-white/35">{title}</p>
      {children}
    </div>
  )
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline gap-3 py-0.5 text-xs">
      <span className="text-white/40">{label}</span>
      <span className={cn("ml-auto text-right text-white/80", mono && "dev-mono break-all")}>
        {value}
      </span>
    </div>
  )
}
