import { useEffect, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ArrowRight, ChevronLeft, ChevronRight, CreditCard, Loader2, Package, Search, Server, ShoppingBag, ShoppingCart, Sparkles, Star, Wand2 } from "lucide-react"
import {
  ApiError,
  getStoreFacets,
  getStoreFeatured,
  getStoreTemplates,
  type StoreCategory,
  type StoreFacets,
  type StoreSort,
  type StoreTemplateProduct,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { PriceTag, ProductCard, SaleBadge } from "./store-shared"
import { coverOf, descOf, discountPct, productKey, shortName, useCheckout } from "./store-utils"
import { HelpLink } from "@/components/help-link"

/**
 * Owner-panel store (/store). Ready-made Discord servers.
 * Hero = first featured product (set in the admin store); when nothing is
 * featured, the newest product is shown as "New". Buy goes straight to Stripe.
 */

const SORTS: StoreSort[] = ["newest", "popular", "price_asc", "price_desc"]
const PAGE_SIZE = 24

export function StorePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { buy, busyKey, error: buyError } = useCheckout()

  const [items, setItems] = useState<StoreTemplateProduct[]>([])
  const [total, setTotal] = useState(0)
  const [featured, setFeatured] = useState<StoreTemplateProduct[]>([])
  const [newest, setNewest] = useState<StoreTemplateProduct | null>(null)
  const [facets, setFacets] = useState<StoreFacets>({ categories: [], tags: [] })
  const [loaded, setLoaded] = useState<{ key: string; error: string | null } | null>(null)

  const [query, setQuery] = useState("")
  const [debounced, setDebounced] = useState("")
  const [category, setCategory] = useState<StoreCategory | undefined>(undefined)
  const [sort, setSort] = useState<StoreSort>("newest")
  const [page, setPage] = useState(0)

  useEffect(() => {
    const h = setTimeout(() => {
      setDebounced(query.trim())
      setPage(0)
    }, 250)
    return () => clearTimeout(h)
  }, [query])


  useEffect(() => {
    let alive = true
    getStoreFeatured()
      .then((f) => alive && setFeatured(f))
      .catch(() => {})
    getStoreFacets()
      .then((fc) => alive && setFacets(fc))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const reqKey = JSON.stringify([debounced, category, sort, page])
  const loading = loaded?.key !== reqKey
  const error = loading ? null : (loaded?.error ?? null)

  useEffect(() => {
    let alive = true
    getStoreTemplates({
      q: debounced || undefined,
      category,
      sort,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    })
      .then((res) => {
        if (!alive) return
        setItems(res.items)
        setTotal(res.total)
        setLoaded({ key: reqKey, error: null })
        if (!debounced && !category && sort === "newest" && page === 0 && res.items[0]) {
          setNewest((cur) => cur ?? res.items[0])
        }
      })
      .catch((e) => {
        if (!alive) return
        if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
        setLoaded({ key: reqKey, error: e instanceof Error ? e.message : t("store.v2.errLoad") })
      })
    return () => {
      alive = false
    }
  }, [debounced, category, sort, page, reqKey, navigate, t])

  const filtersActive = Boolean(debounced || category)
  const hero = featured[0] ?? newest
  const heroIsFeatured = Boolean(featured[0])
  const heroKey = hero ? productKey(hero) : null
  const showHero = Boolean(hero) && !filtersActive && page === 0

  const gridItems = items
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const open = (p: StoreTemplateProduct) => navigate(`/store/${productKey(p)}`)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <ShoppingBag className="h-7 w-7 text-violet-400" />
            {t("store.v2.title")}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-white/50">{t("store.v2.sub")}</p>
          <HelpLink to="buy-server" />
        </div>
        <Link
          to="/purchases"
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white/85 hover:bg-white/10"
        >
          <Package className="h-4 w-4" />
          {t("store.v2.myPurchases")}
        </Link>
      </div>

      {(error || buyError) && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {buyError ?? error}
        </div>
      )}

      {showHero && hero ? (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-[minmax(0,1fr)_300px]">
            <Hero
              p={hero}
              featured={heroIsFeatured}
              busy={busyKey === heroKey}
              onBuy={() => void buy(hero)}
              onOpen={() => open(hero)}
            />
            <HowItWorks />
          </div>
        </div>
      ) : (
        !filtersActive && <HowItWorks />
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <label className="relative min-w-[220px] max-w-md flex-1">
          <span className="sr-only">{t("store.v2.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-white/40" />
          <input
            id="store-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("store.v2.searchPh")}
            className="w-full rounded-xl border border-white/10 bg-black/40 pl-9 pr-3 py-2 text-sm text-white placeholder:text-white/35 outline-none focus:border-amber-300/60"
          />
        </label>
        <select
          id="store-sort"
          aria-label={t("store.v2.sortLabel")}
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as StoreSort)
            setPage(0)
          }}
          className="ml-auto w-[190px] rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"
        >
          {SORTS.map((s) => (
            <option key={s} value={s}>
              {t(`store.v2.sort.${s}`)}
            </option>
          ))}
        </select>
      </div>

      {facets.categories.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <Chip on={!category} onClick={() => { setCategory(undefined); setPage(0) }}>
            {t("store.v2.all")}
          </Chip>
          {facets.categories.map((c) => (
            <Chip key={c.category} on={category === c.category} onClick={() => { setCategory(c.category); setPage(0) }}>
              {t(`store.v2.cat.${c.category}`, { defaultValue: c.category })} <span className="text-white/40">{c.count}</span>
            </Chip>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-white/40" />
        </div>
      ) : gridItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center text-sm text-white/50">
          {filtersActive ? t("store.v2.emptyFiltered") : t("store.v2.empty")}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
            {gridItems.map((p) => (
              <ProductCard
                key={productKey(p)}
                p={p}
                busy={busyKey === productKey(p)}
                onOpen={() => open(p)}
                onBuy={() => void buy(p)}
              />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm text-white/60">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((n) => n - 1)}
                aria-label={t("store.v2.prev")}
                className="rounded-xl border border-white/10 bg-white/5 p-2 hover:bg-white/10 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="tabular-nums">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((n) => n + 1)}
                aria-label={t("store.v2.next")}
                className="rounded-xl border border-white/10 bg-white/5 p-2 hover:bg-white/10 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        on ? "border-amber-300/50 bg-amber-300/10 text-amber-200" : "border-white/10 text-white/60 hover:text-white",
      )}
    >
      {children}
    </button>
  )
}

function Hero({
  p,
  featured,
  busy,
  onBuy,
  onOpen,
}: {
  p: StoreTemplateProduct
  featured: boolean
  busy: boolean
  onBuy: () => void
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const cover = coverOf(p)
  const pct = discountPct(p)
  const desc = descOf(p)
  return (
    <section className="@container overflow-hidden rounded-2xl border border-white/10 bg-[#11111c]">
      <div className="grid grid-cols-1 @xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <button type="button" onClick={onOpen} className="group relative block aspect-video overflow-hidden bg-black/30 @xl:aspect-auto @xl:min-h-[170px]" aria-label={shortName(p.name)}>
          {cover && <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />}
          {pct !== null && <SaleBadge pct={pct} className="absolute left-2.5 top-2.5" />}
        </button>
        <div className="flex min-w-0 flex-col justify-center gap-2 p-4 @xl:px-5">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-300/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
            {featured ? <Star className="h-3 w-3 fill-amber-200" /> : <Sparkles className="h-3 w-3" />}
            {featured ? t("store.v2.featured") : t("store.v2.newest")}
          </span>
          <h2 className="truncate text-xl font-bold text-white" title={p.name}>{shortName(p.name)}</h2>
          {desc && <p className="line-clamp-2 text-xs leading-relaxed text-white/60">{desc}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
            <PriceTag p={p} />
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onOpen} className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/10">
                {t("store.v2.whatsInside")} <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onBuy}
                disabled={busy}
                className="bg-violet-600 hover:bg-violet-500 inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShoppingCart className="h-3.5 w-3.5" />}
                {t("store.v2.buy")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  const { t } = useTranslation()
  const steps = [
    { n: 1, icon: CreditCard },
    { n: 2, icon: Server },
    { n: 3, icon: Wand2 },
  ] as const
  return (
    <ol className="flex flex-col justify-center gap-2.5 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      {steps.map(({ n, icon: Icon }) => (
        <li key={n} className="flex items-center gap-3">
          <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-amber-200">
            <Icon className="h-4 w-4" />
            <span className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-amber-300 text-[9px] font-bold text-[#241F45]">{n}</span>
          </span>
          <span className="min-w-0 leading-tight">
            <b className="block text-[13px] font-semibold text-white">{t(`store.v2.how${n}`)}</b>
            <span className="text-[11px] text-white/50">{t(`store.v2.how${n}d`)}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
