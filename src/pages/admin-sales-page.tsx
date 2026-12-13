import { useCallback, useEffect, useState } from "react"
import { AdminHeader } from "@/components/admin-header"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Gem, Loader2, Package, ShoppingCart, TrendingUp } from "lucide-react"
import { adminSales, type AdminSaleRow, type AdminSalesSummary } from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const RANGES = [
  { v: "today" as const, label: "Today" },
  { v: "week" as const, label: "7 days" },
  { v: "month" as const, label: "30 days" },
  { v: "all" as const, label: "All time" },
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
      setError(e instanceof Error ? e.message : "Failed to load sales")
    }
  }, [range])

  useEffect(() => {
    void load()
  }, [load])

  const currency = data?.currency ?? "USD"

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Дані" title="Продажі" />
      <main className="container mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <button
              key={r.v}
              type="button"
              onClick={() => setRange(r.v)}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                range === r.v
                  ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))]/10 text-[hsl(var(--foreground))]"
                  : "border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))]",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>

        {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}

        {!data ? (
          <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi
                icon={<TrendingUp className="h-4 w-4" />}
                label="Total revenue"
                value={formatCents(data.total, currency)}
                hint={`${data.shop.count + data.premium.count} payments`}
              />
              <Kpi
                icon={<ShoppingCart className="h-4 w-4" />}
                label="Products sold"
                value={String(data.shop.count)}
                hint={`${formatCents(data.shop.revenue, currency)}${
                  data.shop.refunded ? ` · ${data.shop.refunded} refunded` : ""
                }`}
              />
              <Kpi
                icon={<Gem className="h-4 w-4" />}
                label="Premium paid"
                value={String(data.premium.count)}
                hint={`${data.premium.newCount} new · ${data.premium.renewalCount} renewals`}
              />
              <Kpi
                icon={<Gem className="h-4 w-4" />}
                label="Premium granted"
                value={String(data.premium.grantedCount)}
                hint="manual gifts, no revenue"
              />
            </div>

            {data.shop.byProduct.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Package className="h-4 w-4" />
                    By product
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {data.shop.byProduct.map((p) => (
                    <div
                      key={p.name}
                      className="flex items-center gap-3 rounded-lg border border-[hsl(var(--border))] px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                      <span className="shrink-0 text-[hsl(var(--muted-foreground))]">×{p.count}</span>
                      <span className="shrink-0 font-mono">{formatCents(p.revenue, currency)}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="text-base">History ({data.rows.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {data.rows.length === 0 ? (
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    Nothing sold in this period.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {data.rows.map((row) => (
                      <SaleLine key={`${row.kind}-${row.id}`} row={row} />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  )
}

function Kpi({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
}) {
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="flex items-center gap-2 text-[hsl(var(--muted-foreground))]">
          {icon}
          <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
        </div>
        <p className="mt-1.5 text-2xl font-semibold">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-[hsl(var(--muted-foreground))]">{hint}</p>}
      </CardContent>
    </Card>
  )
}

function SaleLine({ row }: { row: AdminSaleRow }) {
  const isPremium = row.kind === "premium"
  const refunded = row.status === "refunded"
  return (
    <div className="flex items-center gap-3 rounded-lg border border-[hsl(var(--border))] px-3 py-2 text-sm">
      <span
        className={cn(
          "grid h-7 w-7 shrink-0 place-items-center rounded-lg",
          isPremium ? "bg-amber-500/15 text-amber-500" : "bg-violet-500/15 text-violet-400",
        )}
      >
        {isPremium ? <Gem className="h-3.5 w-3.5" /> : <ShoppingCart className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {row.title}
          {refunded && <span className="ml-2 text-xs text-[hsl(var(--destructive))]">refunded</span>}
        </p>
        <p className="truncate text-xs text-[hsl(var(--muted-foreground))]">
          {[
            isPremium ? "Premium" : "Shop",
            row.subtitle,
            new Date(row.at).toLocaleString(),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 font-mono",
          refunded && "text-[hsl(var(--muted-foreground))] line-through",
          row.provider === "manual" && "text-[hsl(var(--muted-foreground))]",
        )}
      >
        {row.provider === "manual" ? "gift" : formatCents(row.amount, row.currency)}
      </span>
    </div>
  )
}
