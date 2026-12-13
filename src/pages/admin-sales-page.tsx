import { useCallback, useEffect, useState } from "react"
import { AdminHeader } from "@/components/admin-header"
import { Loader2 } from "lucide-react"
import { adminSales, type AdminSaleRow, type AdminSalesSummary } from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const RANGES = [
  { v: "today" as const, label: "Сьогодні" },
  { v: "week" as const, label: "7 днів" },
  { v: "month" as const, label: "30 днів" },
  { v: "all" as const, label: "Весь час" },
]

/**
 * Sales overview: what sold, when, and how much — shop products and premium
 * subscriptions in one timeline. Refunded orders stay listed but are excluded
 * from every revenue figure, and manual premium grants are counted separately
 * from paid ones so gifts never look like income.
 */
export function AdminSalesPage() {
  const [range, setRange] = useState<AdminSalesSummary["range"]>("month")
  const [data, setData] = useState<AdminSalesSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setData(null)
    try {
      setData(await adminSales(range))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити продажі")
    }
  }, [range])

  useEffect(() => {
    void load()
  }, [load])

  const currency = data?.currency ?? "USD"

  const maxRevenue = data ? Math.max(1, ...data.shop.byProduct.map((p) => p.revenue)) : 1

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Дані" title="Продажі" />
      <main className="lvl-fit mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div className="lvl-tabs" role="group" aria-label="Період">
          {RANGES.map((r) => (
            <button
              key={r.v}
              type="button"
              aria-pressed={range === r.v}
              onClick={() => setRange(r.v)}
              className={cn("lvl-tab", range === r.v && "on")}
            >
              {r.label}
            </button>
          ))}
        </div>

        {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}

        {!data ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
          </div>
        ) : (
          <>
            <div className="lvl-stats">
              <Kpi
                gold
                label="Дохід"
                value={formatCents(data.total, currency)}
                hint={`${data.shop.count + data.premium.count} платежів`}
              />
              <Kpi
                label="Продано товарів"
                value={String(data.shop.count)}
                hint={`${formatCents(data.shop.revenue, currency)}${
                  data.shop.refunded ? ` · ${data.shop.refunded} повернено` : ""
                }`}
              />
              <Kpi
                label="Оплачений Premium"
                value={String(data.premium.count)}
                hint={`${data.premium.newCount} нових · ${data.premium.renewalCount} продовжень`}
              />
              <Kpi
                label="Premium у подарунок"
                value={String(data.premium.grantedCount)}
                hint="видано вручну, без доходу"
              />
            </div>

            <div className="lvl-fill-row flex flex-wrap items-start gap-5">
              {data.shop.byProduct.length > 0 && (
                <section className="lvl-panel min-w-0 flex-[1_1_340px] !p-5">
                  <h2 className="text-xl font-bold">За товарами</h2>
                  <div className="mt-3 space-y-3">
                    {data.shop.byProduct.map((p) => (
                      <div key={p.name} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate">{p.name}</span>
                          <span className="shrink-0 text-[#B9AEE8]">
                            ×{p.count} · <span className="text-[#FFF6E6]">{formatCents(p.revenue, currency)}</span>
                          </span>
                        </div>
                        <div className="h-3 overflow-hidden rounded-full border-2 border-[#241F45] bg-[#231D5C]">
                          <div
                            className="h-full bg-gradient-to-b from-[#FFDA78] to-[#FFC94F]"
                            style={{ width: `${Math.max(3, Math.round((p.revenue / maxRevenue) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="lvl-panel min-w-0 flex-[2_1_520px]">
                <h2 className="px-3 pb-1 pt-3 text-xl font-bold">Історія · {data.rows.length}</h2>
                {data.rows.length === 0 ? (
                  <p className="px-3 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
                    За цей період нічого не продано.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="lvl-table">
                      <thead>
                        <tr>
                          <th scope="col">Що</th>
                          <th scope="col">Тип</th>
                          <th scope="col">Коли</th>
                          <th scope="col" className="text-right">
                            Сума
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rows.map((row) => (
                          <SaleLine key={`${row.kind}-${row.id}`} row={row} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  )
}

function Kpi({ label, value, hint, gold }: { label: string; value: string; hint?: string; gold?: boolean }) {
  return (
    <div className={cn("lvl-stat", gold && "!border-2 !border-[#FFDA78]/50 !bg-[#FFDA78]/10")}>
      <span className={cn("lvl-stat-label", gold && "!text-[#FFD66E]")}>{label}</span>
      <span className="lvl-stat-value">{value}</span>
      {hint && <span className="lvl-stat-hint">{hint}</span>}
    </div>
  )
}

function SaleLine({ row }: { row: AdminSaleRow }) {
  const isPremium = row.kind === "premium"
  const refunded = row.status === "refunded"
  return (
    <tr>
      <td>
        <span className="block font-semibold text-[#FFF6E6]">
          {row.title}
          {refunded && <span className="lvl-badge lvl-badge-bad ml-2">повернено</span>}
        </span>
        {row.subtitle && <span className="text-xs text-[#B9AEE8]">{row.subtitle}</span>}
      </td>
      <td>
        <span className={cn("lvl-badge", isPremium ? "lvl-badge-gold" : "lvl-badge-soft")}>
          {isPremium ? "Premium" : "Магазин"}
        </span>
      </td>
      <td className="whitespace-nowrap">{new Date(row.at).toLocaleString("uk-UA")}</td>
      <td className={cn("whitespace-nowrap text-right", refunded && "text-[#B9AEE8] line-through")}>
        {row.provider === "manual" ? <span className="text-[#B9AEE8]">подарунок</span> : formatCents(row.amount, row.currency)}
      </td>
    </tr>
  )
}
