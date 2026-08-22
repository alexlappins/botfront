import { useCallback, useEffect, useState } from "react"
import { useOutletContext } from "react-router-dom"
import { AlertOctagon, AlertTriangle, CreditCard, Loader2, RefreshCw } from "lucide-react"
import {
  devProblems,
  devSubscriptionAction,
  devSubscriptions,
  type DevDrift,
  type DevMe,
  type DevProblems,
  type DevSubscriptionRow,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

export function DevSubscriptionsPage() {
  const me = useOutletContext<DevMe>()
  const [tab, setTab] = useState<"list" | "problems">("problems")
  const [rows, setRows] = useState<DevSubscriptionRow[] | null>(null)
  const [problems, setProblems] = useState<DevProblems | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [list, probs] = await Promise.all([
        devSubscriptions(),
        // Problems needs the finance capability; a support role just sees the list.
        me.capabilities.finances ? devProblems() : Promise.resolve(null),
      ])
      setRows(list)
      setProblems(probs)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [me.capabilities.finances])

  useEffect(() => {
    void load()
  }, [load])

  async function act(guildId: string, action: "resync" | "extend" | "refund", body?: Record<string, unknown>) {
    setBusy(`${guildId}:${action}`)
    setError(null)
    try {
      await devSubscriptionAction(guildId, action, body ?? {})
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(null)
    }
  }

  const criticalCount = problems?.drifts.filter((d) => d.severity === "critical").length ?? 0

  return (
    <div className="space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Subscriptions</h1>
        <p className="text-xs text-white/45">
          Local state and Stripe should always agree. When they don&apos;t, someone is either paying
          for nothing or getting premium for free.
        </p>
      </div>

      <div className="flex gap-1.5">
        {(["problems", "list"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs font-medium",
              tab === t
                ? "border-[#7c83f7] bg-[#7c83f7]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {t === "problems" ? "Problems" : "All subscriptions"}
            {t === "problems" && criticalCount > 0 && (
              <span className="ml-1.5 rounded-full bg-red-500/25 px-1.5 text-[10px] text-red-300">
                {criticalCount}
              </span>
            )}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void load()}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
        >
          <RefreshCw className="h-3 w-3" />
          Recheck
        </button>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {tab === "problems" ? (
        !me.capabilities.finances ? (
          <p className="text-sm text-white/50">Your role cannot see financial data.</p>
        ) : !problems ? (
          <Loader2 className="h-5 w-5 animate-spin text-white/40" />
        ) : (
          <div className="space-y-4">
            {!problems.stripeConfigured && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Stripe is not configured on this instance — reconciliation cannot run.
              </p>
            )}

            <p className="text-xs text-white/35">
              {problems.checked} Stripe subscription(s) checked · {problems.drifts.length}{" "}
              discrepancy(ies)
            </p>

            {problems.drifts.length === 0 ? (
              <p className="dev-card p-4 text-sm text-emerald-300">
                Everything matches. No action needed.
              </p>
            ) : (
              <div className="space-y-2">
                {problems.drifts.map((d, i) => (
                  <DriftRow
                    key={`${d.subscriptionId}-${i}`}
                    drift={d}
                    busy={busy}
                    onResync={(guildId, subscriptionId) =>
                      void act(guildId, "resync", { subscriptionId })
                    }
                  />
                ))}
              </div>
            )}

            {problems.paymentFailures.length > 0 && (
              <div className="dev-card p-4">
                <h2 className="dev-title mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                  <CreditCard className="h-4 w-4 text-red-400" />
                  Failed payments
                </h2>
                <div className="space-y-1.5">
                  {problems.paymentFailures.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className="min-w-0 flex-1 truncate text-white/75">
                        {f.guildName ?? f.guildId ?? "unknown server"}
                      </span>
                      {f.amount != null && (
                        <span className="dev-mono text-white/60">
                          {formatCents(f.amount, f.currency ?? "USD")}
                        </span>
                      )}
                      <span className="dev-mono text-[10px] text-white/30">
                        {new Date(f.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : !rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="dev-card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-white/5 text-left text-[10px] uppercase tracking-wider text-white/35">
                <th className="px-3 py-2 font-medium">Server</th>
                <th className="px-3 py-2 font-medium">State</th>
                <th className="px-3 py-2 font-medium">Source</th>
                <th className="px-3 py-2 font-medium">Until</th>
                <th className="px-3 py-2 font-medium">Since</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.guildId} className="border-b border-white/5">
                  <td className="px-3 py-2">
                    <p className="truncate text-white/85">{r.guildName ?? r.guildId}</p>
                    <p className="dev-mono text-[10px] text-white/30">{r.guildId}</p>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        "text-[11px]",
                        r.state === "active"
                          ? "text-emerald-400"
                          : r.state === "expired"
                            ? "text-amber-400"
                            : "text-white/35",
                      )}
                    >
                      {r.state}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-white/55">
                    {r.source === "stripe" ? "💳 stripe" : "🎁 manual"}
                  </td>
                  <td className="dev-mono px-3 py-2 text-xs text-white/50">
                    {r.until ? new Date(r.until).toLocaleDateString() : "open-ended"}
                  </td>
                  <td className="dev-mono px-3 py-2 text-xs text-white/40">
                    {new Date(r.since).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex gap-1.5">
                      {me.capabilities.premiumGrant && (
                        <button
                          type="button"
                          onClick={() => {
                            const days = prompt("Extend by how many days?", "30")
                            if (days) void act(r.guildId, "extend", { days: Number(days) })
                          }}
                          className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/65 hover:bg-white/5"
                        >
                          Extend
                        </button>
                      )}
                      {me.capabilities.finances && r.source === "stripe" && (
                        <>
                          <button
                            type="button"
                            disabled={busy === `${r.guildId}:resync`}
                            onClick={() => void act(r.guildId, "resync")}
                            className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/65 hover:bg-white/5"
                          >
                            Resync
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm("Refund the latest invoice for this server?")) {
                                void act(r.guildId, "refund")
                              }
                            }}
                            className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/50 hover:bg-red-500/10 hover:text-red-300"
                          >
                            Refund
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function DriftRow({
  drift,
  busy,
  onResync,
}: {
  drift: DevDrift
  busy: string | null
  onResync: (guildId: string, subscriptionId: string | null) => void
}) {
  const critical = drift.severity === "critical"
  return (
    <div
      className={cn(
        "dev-card flex flex-wrap items-start gap-3 p-3",
        critical ? "border-red-500/30" : "border-amber-500/25",
      )}
    >
      <span
        className={cn(
          "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
          critical ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-300",
        )}
      >
        {critical ? <AlertOctagon className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-white/85">
          {drift.guildName ?? drift.guildId ?? "unmatched subscription"}
        </p>
        <p className="text-xs text-white/50">{drift.explanation}</p>
        <p className="dev-mono mt-1 text-[10px] text-white/30">
          {drift.kind}
          {drift.stripeStatus ? ` · stripe: ${drift.stripeStatus}` : ""}
          {drift.localUntil ? ` · local until ${new Date(drift.localUntil).toLocaleDateString()}` : ""}
          {drift.stripeUntil
            ? ` · stripe until ${new Date(drift.stripeUntil).toLocaleDateString()}`
            : ""}
          {drift.subscriptionId ? ` · ${drift.subscriptionId}` : ""}
        </p>
      </div>
      {drift.guildId && (
        <button
          type="button"
          disabled={busy === `${drift.guildId}:resync`}
          onClick={() => onResync(drift.guildId!, drift.subscriptionId)}
          className="shrink-0 rounded-lg bg-[#7c83f7] px-3 py-1.5 text-xs font-semibold text-[#0b0b14] disabled:opacity-50"
        >
          {busy === `${drift.guildId}:resync` ? "…" : "Resync from Stripe"}
        </button>
      )}
    </div>
  )
}
