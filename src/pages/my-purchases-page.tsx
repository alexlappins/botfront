import { useEffect, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { CheckCircle2, ExternalLink, Info, LayoutGrid, Loader2, Package, ShoppingBag, Wand2 } from "lucide-react"
import { ApiError, getMyPurchases, type ShopPurchase } from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"
import { useActiveGuildOptional } from "@/contexts/active-guild-context"
import { shortName } from "./store-utils"
import { HelpLink } from "@/components/help-link"

/**
 * My Purchases (owner panel /purchases, /my-purchases).
 * One row per order: waiting for install (gold, big Install button),
 * installed on a server (Open in Discord / Manage), refunded (no actions).
 * One purchase = one install (backend install-flow rule). Stripe success_url
 * lands here with ?status=success → toast.
 */
export function MyPurchasesPage() {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const guildCtx = useActiveGuildOptional()
  const [searchParams, setSearchParams] = useSearchParams()
  const [items, setItems] = useState<ShopPurchase[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (searchParams.get("status") === "success") {
      const h0 = setTimeout(() => setToast(t("purchases.v2.paid")), 0)
      setSearchParams({}, { replace: true })
      const h = setTimeout(() => setToast(null), 7000)
      return () => {
        clearTimeout(h0)
        clearTimeout(h)
      }
    }
  }, [searchParams, setSearchParams, t])

  useEffect(() => {
    let alive = true
    getMyPurchases()
      .then((rows) => {
        if (alive) setItems(rows)
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
        if (alive) setError(e instanceof ApiError ? e.message : t("purchases.v2.loadError"))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [navigate, t])

  const waiting = items.filter((r) => r.status === "paid" && !r.deployedGuildId)
  const installed = items.filter((r) => r.status === "paid" && r.deployedGuildId)
  const refunded = items.filter((r) => r.status === "refunded")
  // Waiting first (needs action), then installed, then refunded; newest first inside.
  const sorted = [...waiting, ...installed, ...refunded]

  function manage(guildId: string) {
    guildCtx?.setActiveGuildId(guildId)
    navigate("/dashboard")
  }
  const canManage = (id: string) => Boolean(guildCtx?.guilds.some((g) => g.id === id))

  return (
    <div className="space-y-4">
      {toast && (
        <div role="status" className="fixed right-5 top-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200 shadow-xl backdrop-blur">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Package className="h-7 w-7 text-violet-400" />
            {t("purchases.v2.title")}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-white/50">{t("purchases.v2.sub")}</p>
          <HelpLink to="install-server" />
        </div>
        <Link to="/store" className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white/85 hover:bg-white/10">
          <ShoppingBag className="h-4 w-4" />
          {t("purchases.v2.toStore")}
        </Link>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-white/40" />
        </div>
      )}

      {error && !loading && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.06] text-amber-200">
            <ShoppingBag className="h-7 w-7" />
          </span>
          <h2 className="text-lg font-semibold text-white">{t("purchases.v2.emptyTitle")}</h2>
          <p className="max-w-md text-sm text-white/55">{t("purchases.v2.emptyText")}</p>
          <Link to="/store" className="bg-violet-600 hover:bg-violet-500 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white">
            <ShoppingBag className="h-4 w-4" />
            {t("purchases.v2.goStore")}
          </Link>
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            {waiting.length > 0 && <Chip tone="gold">● {t("purchases.v2.cWaiting", { count: waiting.length })}</Chip>}
            {installed.length > 0 && <Chip tone="mint">✓ {t("purchases.v2.cInstalled", { count: installed.length })}</Chip>}
            {refunded.length > 0 && <Chip tone="red">↩ {t("purchases.v2.cRefunded", { count: refunded.length })}</Chip>}
          </div>

          <div className="space-y-2.5">
            {sorted.map((row) => {
              const wait = row.status === "paid" && !row.deployedGuildId
              const done = row.status === "paid" && Boolean(row.deployedGuildId)
              const ref = row.status === "refunded"
              const cover = row.product.coverImageUrl || row.product.screenshots?.[0] || null
              return (
                <div
                  key={row.id}
                  className={cn(
                    "@container grid gap-3 rounded-2xl border bg-[#11111c] p-2.5",
                    wait ? "border-amber-300/50 shadow-[0_0_0_3px_rgba(255,218,120,0.06)]" : "border-white/5",
                    ref && "opacity-60",
                  )}
                >
                  <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 @xl:grid-cols-[150px_minmax(0,1fr)_auto]">
                    <div className="hidden aspect-video w-[150px] overflow-hidden rounded-xl bg-black/30 @xl:block">
                      {cover && <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0 px-1">
                      <h3 className="truncate text-base font-semibold text-white" title={row.product.name}>
                        {shortName(row.product.name)}
                      </h3>
                      <p className="mb-1.5 text-xs text-white/45">
                        {t("purchases.v2.bought", { date: new Date(row.createdAt).toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" }) })} ·{" "}
                        <span className="tabular-nums">{formatCents(row.amount, row.currency)}</span>
                      </p>
                      {wait && <Chip tone="gold">{t("purchases.v2.waiting")}</Chip>}
                      {done && <Chip tone="mint">✓ {t("purchases.v2.installedOn", { server: row.deployedGuildName ?? row.deployedGuildId })}</Chip>}
                      {ref && <Chip tone="red">{t("purchases.v2.refunded")}</Chip>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 px-1 pb-1 @xl:justify-end @xl:p-0 @xl:pr-2">
                      {wait && (
                        <button
                          type="button"
                          onClick={() => navigate(`/install/${row.id}`)}
                          className="bg-violet-600 hover:bg-violet-500 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
                        >
                          <Wand2 className="h-4 w-4" />
                          {t("purchases.v2.install")}
                        </button>
                      )}
                      {done && row.deployedGuildId && (
                        <>
                          <a
                            href={`https://discord.com/channels/${row.deployedGuildId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white/85 hover:bg-white/10"
                          >
                            <ExternalLink className="h-4 w-4" />
                            {t("purchases.v2.open")}
                          </a>
                          {canManage(row.deployedGuildId) && (
                            <button
                              type="button"
                              onClick={() => manage(row.deployedGuildId!)}
                              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white/85 hover:bg-white/10"
                            >
                              <LayoutGrid className="h-4 w-4" />
                              {t("purchases.v2.manage")}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-3 text-xs leading-relaxed text-white/65">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
            <span>
              <b className="text-white/85">{t("purchases.v2.howTitle")}</b> {t("purchases.v2.how")}
            </span>
          </div>
        </>
      )}
    </div>
  )
}

function Chip({ tone, children }: { tone: "gold" | "mint" | "red"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-1 text-xs font-semibold",
        tone === "gold" && "bg-amber-300/15 text-amber-200",
        tone === "mint" && "bg-emerald-400/15 text-emerald-200",
        tone === "red" && "bg-rose-500/15 text-rose-200",
      )}
    >
      {children}
    </span>
  )
}
