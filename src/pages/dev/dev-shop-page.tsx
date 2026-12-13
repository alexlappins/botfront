import { useCallback, useEffect, useState } from "react"
import { useOutletContext } from "react-router-dom"
import {
  AlertTriangle,
  Flag,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  TrendingUp,
} from "lucide-react"
import {
  devDeletePromoCode,
  devPromoCodes,
  devSavePromoCode,
  devShopOrderAction,
  devShopOrders,
  devShopProducts,
  devShopRevenue,
  type DevMe,
  type DevPromoCode,
  type DevShopOrder,
  type DevShopProduct,
  type DevShopRevenue,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

type Tab = "products" | "orders" | "promo" | "revenue"

export function DevShopPage() {
  const me = useOutletContext<DevMe>()
  const [tab, setTab] = useState<Tab>("products")

  return (
    <div className="space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Shop</h1>
        <p className="text-xs text-white/45">
          Products, orders and promo codes. Shopify studio goods live elsewhere and are not shown here.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["products", "Products"],
            ["orders", "Orders"],
            ["promo", "Promo codes"],
            ["revenue", "Revenue"],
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

      {tab === "products" && <ProductsTab />}
      {tab === "orders" && <OrdersTab me={me} />}
      {tab === "promo" && <PromoTab me={me} />}
      {tab === "revenue" && <RevenueTab me={me} />}
    </div>
  )
}

// ── Products ──────────────────────────────────────────────

function ProductsTab() {
  const [rows, setRows] = useState<DevShopProduct[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    devShopProducts()
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
  }, [])

  if (error) return <p className="text-sm text-red-300">{error}</p>
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin text-white/40" />

  return (
    <div className="dev-card overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-white/5 text-left text-[10px] uppercase tracking-wider text-white/35">
            <th className="px-3 py-2 font-medium">Product</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Price</th>
            <th className="px-3 py-2 text-right font-medium">Views</th>
            <th className="px-3 py-2 text-right font-medium">Sales</th>
            <th className="px-3 py-2 text-right font-medium">Conv.</th>
            <th className="px-3 py-2 text-right font-medium">Revenue</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-b border-white/5">
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  {p.coverImageUrl ? (
                    <img src={p.coverImageUrl} alt="" className="h-7 w-10 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="grid h-7 w-10 shrink-0 place-items-center rounded bg-white/5 text-white/20">
                      <Package className="h-3 w-3" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-white/90">{p.name}</p>
                    <p className="dev-mono text-[10px] text-white/30">{p.slug ?? p.id}</p>
                  </div>
                </div>
              </td>
              <td className="px-3 py-2">
                <span
                  className={cn(
                    "text-[10px]",
                    p.status === "published" ? "text-emerald-400" : "text-white/35",
                  )}
                >
                  {p.status}
                </span>
              </td>
              <td className="dev-mono px-3 py-2 text-right text-white/75">
                {formatCents(p.price, p.currency)}
                {p.oldPrice ? (
                  <span className="ml-1 text-white/25 line-through">
                    {formatCents(p.oldPrice, p.currency)}
                  </span>
                ) : null}
              </td>
              <td className="dev-mono px-3 py-2 text-right text-white/50">{p.views}</td>
              <td className="dev-mono px-3 py-2 text-right text-white/70">
                {p.sales}
                {p.refunds > 0 && <span className="ml-1 text-red-400">-{p.refunds}</span>}
              </td>
              <td className="dev-mono px-3 py-2 text-right text-white/60">
                {p.conversion != null ? `${p.conversion}%` : "—"}
              </td>
              <td className="dev-mono px-3 py-2 text-right text-white/85">
                {formatCents(p.revenue, p.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Orders ────────────────────────────────────────────────

function OrdersTab({ me }: { me: DevMe }) {
  const [rows, setRows] = useState<DevShopOrder[] | null>(null)
  const [status, setStatus] = useState("")
  const [q, setQ] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setRows(await devShopOrders({ status: status || undefined, q: q.trim() || undefined }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [status, q])

  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [load])

  async function act(order: DevShopOrder, action: "redeliver" | "flag" | "refund") {
    if (action === "refund" && !confirm(`Refund ${formatCents(order.amount, order.currency)}?`)) return
    let body: Record<string, unknown> = {}
    if (action === "flag") {
      if (order.flagged) body = { flagged: false }
      else {
        const reason = prompt("Why is this order a problem?")
        if (reason === null) return
        body = { flagged: true, reason }
      }
    }
    setBusy(order.id)
    try {
      await devShopOrderAction(order.id, action, body)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Product, buyer or promo code"
            className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
        </div>
        {["", "paid", "refunded", "undelivered", "flagged"].map((s) => (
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
            {s || "all"}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}
      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="space-y-1.5">
          {rows.map((o) => (
            <div
              key={o.id}
              className={cn(
                "dev-card flex flex-wrap items-center gap-3 p-3 text-sm",
                o.flagged && "border-amber-500/30",
              )}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-white/90">
                  {o.productName}
                  {o.status === "refunded" && (
                    <span className="ml-2 text-[10px] text-red-400">refunded</span>
                  )}
                  {o.status === "paid" && !o.delivered && (
                    <span className="ml-2 text-[10px] text-amber-300">not delivered</span>
                  )}
                </p>
                <p className="dev-mono text-[10px] text-white/35">
                  {o.buyerTag ?? o.buyerId} · {new Date(o.createdAt).toLocaleString()}
                  {o.promoCode ? ` · ${o.promoCode} (-${formatCents(o.discountAmount, o.currency)})` : ""}
                </p>
                {o.flagged && o.flagReason && (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-amber-300">
                    <AlertTriangle className="h-3 w-3" />
                    {o.flagReason}
                  </p>
                )}
              </div>
              <span className="dev-mono shrink-0 text-white/80">
                {formatCents(o.amount, o.currency)}
              </span>
              {me.capabilities.write && (
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    disabled={busy === o.id || o.status !== "paid"}
                    onClick={() => void act(o, "redeliver")}
                    title="Re-grant access to this product"
                    className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 hover:text-white disabled:opacity-30"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={busy === o.id}
                    onClick={() => void act(o, "flag")}
                    title={o.flagged ? "Clear the flag" : "Mark as problematic"}
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-lg border",
                      o.flagged
                        ? "border-amber-500/40 text-amber-300"
                        : "border-white/10 text-white/50 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <Flag className="h-3 w-3" />
                  </button>
                  {me.capabilities.finances && o.status === "paid" && (
                    <button
                      type="button"
                      disabled={busy === o.id}
                      onClick={() => void act(o, "refund")}
                      title="Refund"
                      className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-white/50 hover:bg-red-500/10 hover:text-red-400"
                    >
                      {busy === o.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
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

// ── Promo codes ───────────────────────────────────────────

function PromoTab({ me }: { me: DevMe }) {
  const [rows, setRows] = useState<DevPromoCode[] | null>(null)
  const [products, setProducts] = useState<DevShopProduct[]>([])
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({
    code: "",
    discountType: "percent" as "percent" | "amount",
    discountValue: "10",
    maxUses: "",
    expiresAt: "",
    productId: "",
  })

  const load = useCallback(async () => {
    try {
      const [codes, prods] = await Promise.all([devPromoCodes(), devShopProducts()])
      setRows(codes)
      setProducts(prods)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function save() {
    try {
      await devSavePromoCode({
        code: form.code,
        discountType: form.discountType,
        // Percent is a plain number; a flat discount is entered in whole
        // currency units but stored as cents like every other price.
        discountValue:
          form.discountType === "percent"
            ? Number(form.discountValue)
            : Math.round(Number(form.discountValue) * 100),
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        expiresAt: form.expiresAt || null,
        productId: form.productId || null,
      })
      setForm({ ...form, code: "", maxUses: "", expiresAt: "" })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save")
    }
  }

  return (
    <div className="space-y-3">
      {me.capabilities.write && (
        <div className="dev-card grid gap-2 p-3 sm:grid-cols-[1fr_110px_110px_110px_1fr_auto]">
          <input
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            placeholder="SUMMER25"
            className="dev-mono rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
          <select
            value={form.discountType}
            onChange={(e) => setForm({ ...form, discountType: e.target.value as "percent" | "amount" })}
            className="rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-xs text-white outline-none"
          >
            <option value="percent">percent</option>
            <option value="amount">amount</option>
          </select>
          <input
            value={form.discountValue}
            onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
            placeholder={form.discountType === "percent" ? "25" : "5.00"}
            className="dev-mono rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none"
          />
          <input
            value={form.maxUses}
            onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, "") })}
            placeholder="max uses"
            className="dev-mono rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none"
          />
          <select
            value={form.productId}
            onChange={(e) => setForm({ ...form, productId: e.target.value })}
            className="rounded-lg border border-white/10 bg-black/40 px-2 py-2 text-xs text-white outline-none"
          >
            <option value="">whole shop</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void save()}
            disabled={form.code.length < 3}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FFDA78] px-4 py-2 text-sm font-semibold text-[#241F45] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </div>
      )}

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-white/40">No promo codes yet.</p>
      ) : (
        <div className="dev-card divide-y divide-white/5">
          {rows.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <Tag className={cn("h-3.5 w-3.5 shrink-0", c.usable ? "text-[#FFDA78]" : "text-white/20")} />
              <span className="dev-mono text-white/90">{c.code}</span>
              <span className="text-xs text-white/55">
                {c.discountType === "percent"
                  ? `-${c.discountValue}%`
                  : `-${formatCents(c.discountValue, "USD")}`}
              </span>
              <span className="text-[11px] text-white/35">
                {c.productName ?? "whole shop"}
              </span>
              <span className="dev-mono text-[11px] text-white/45">
                {c.usedCount}
                {c.maxUses != null ? `/${c.maxUses}` : ""} used
              </span>
              {c.expiresAt && (
                <span className="dev-mono text-[11px] text-white/35">
                  till {new Date(c.expiresAt).toLocaleDateString()}
                </span>
              )}
              {!c.usable && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/45">
                  inactive
                </span>
              )}
              {me.capabilities.write && (
                <button
                  type="button"
                  onClick={() =>
                    confirm(`Delete promo code ${c.code}?`) &&
                    void devDeletePromoCode(c.id).then(load)
                  }
                  className="ml-auto grid h-7 w-7 place-items-center rounded-lg text-white/35 hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Revenue ───────────────────────────────────────────────

function RevenueTab({ me }: { me: DevMe }) {
  const [data, setData] = useState<DevShopRevenue | null>(null)
  const [days, setDays] = useState(30)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!me.capabilities.finances) return
    devShopRevenue(days)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load"))
  }, [days, me.capabilities.finances])

  if (!me.capabilities.finances) {
    return <p className="text-sm text-white/50">Your role cannot see financial data.</p>
  }
  if (error) return <p className="text-sm text-red-300">{error}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-white/40" />

  const max = Math.max(...data.series.map((s) => s.revenue), 1)

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5">
        {[7, 30, 90].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDays(d)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs",
              days === d
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {d}d
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label="Revenue" value={formatCents(data.total, data.currency)} icon={<TrendingUp className="h-4 w-4" />} />
        <Kpi label="Orders" value={String(data.orders)} />
        <Kpi label="Average order" value={formatCents(data.averageOrder, data.currency)} />
        <Kpi label="Discounts given" value={formatCents(data.discountGiven, data.currency)} />
      </div>

      <div className="dev-card p-4">
        <p className="mb-3 text-[10px] uppercase tracking-wider text-white/35">Daily revenue</p>
        <div className="flex h-32 items-end gap-[2px]">
          {data.series.map((s) => (
            <div
              key={s.day}
              title={`${s.day}: ${formatCents(s.revenue, data.currency)} · ${s.orders} order(s)`}
              className="flex-1 rounded-t bg-[#FFDA78]/60 hover:bg-[#FFDA78]"
              style={{ height: `${Math.max(2, (s.revenue / max) * 100)}%` }}
            />
          ))}
        </div>
        <div className="dev-mono mt-2 flex justify-between text-[10px] text-white/30">
          <span>{data.series[0]?.day}</span>
          <span>{data.series[data.series.length - 1]?.day}</span>
        </div>
      </div>
    </div>
  )
}

function Kpi({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="dev-card p-4">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/35">
        {icon}
        {label}
      </p>
      <p className="dev-mono mt-1 text-xl font-semibold text-white">{value}</p>
    </div>
  )
}
