import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ArrowRight, ChevronLeft, ChevronRight, Loader2, Search, ShoppingBag, Sparkles, Star } from "lucide-react"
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

  const gridItems = useMemo(
    () => (showHero && heroKey ? items.filter((p) => productKey(p) !== heroKey) : items),
    [items, showHero, heroKey],
  )
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const open = (p: StoreTemplateProduct) => navigate(`/store/${productKey(p)}`)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <ShoppingBag className="h-7 w-7 text-violet-400" />
            {t("store.v2.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-white/50">{t("store.v2.sub")}</p>
        </div>
        <Link
          to="/purchases"
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2 text-sm font-medium text-white/80 hover:border-white/20 hover:text-white"
        >
          <ShoppingBag className="h-4 w-4" />
          {t("store.v2.myPurchases")}
        </Link>
      </div>

      {(error || buyError) && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {buyError ?? error}
        </div>
      )}

      {showHero && hero && (
        <Hero
          p={hero}
          featured={heroIsFeatured}
          busy={busyKey === heroKey}
          onBuy={() => void buy(hero)}
          onOpen={() => open(hero)}
        />
      )}

      <HowItWorks />

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">{t("store.v2.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input
            id="store-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("store.v2.searchPh")}
            className="w-full rounded-lg border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-sm text-white placeholder:text-white/35 focus:border-violet-500/60 focus:outline-none"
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
          className="w-[200px] rounded-lg border border-white/10 bg-[#11111c] px-3 py-2 text-sm text-white focus:border-violet-500/60 focus:outline-none"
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
        !showHero && (
          <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center text-sm text-white/50">
            {filtersActive ? t("store.v2.emptyFiltered") : t("store.v2.empty")}
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                className="rounded-lg border border-white/10 p-1.5 hover:bg-white/5 disabled:opacity-40"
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
                className="rounded-lg border border-white/10 p-1.5 hover:bg-white/5 disabled:opacity-40"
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
    <section className="@container overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-violet-700/15 via-[#11111c] to-[#11111c]">
      <div className="grid grid-cols-1 @3xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <button type="button" onClick={onOpen} className="relative block aspect-video overflow-hidden bg-black/30" aria-label={shortName(p.name)}>
          {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
          {pct !== null && <SaleBadge pct={pct} className="absolute left-3 top-3 text-sm" />}
        </button>
        <div className="flex min-w-0 flex-col justify-center gap-3 p-5 @3xl:p-7">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
            {featured ? <Star className="h-3.5 w-3.5 fill-amber-300" /> : <Sparkles className="h-3.5 w-3.5" />}
            {featured ? t("store.v2.featured") : t("store.v2.newest")}
          </span>
          <h2 className="text-2xl font-bold text-white" title={p.name}>{shortName(p.name)}</h2>
          {desc && <p className="text-sm text-white/65">{desc}</p>}
          <PriceTag p={p} size="lg" />
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onBuy}
              disabled={busy}
              className="bg-violet-600 hover:bg-violet-500 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("store.v2.buy")}
            </button>
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-4 py-2.5 text-sm font-medium text-white/80 hover:border-white/25 hover:text-white"
            >
              {t("store.v2.whatsInside")} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  const { t } = useTranslation()
  const steps = [1, 2, 3] as const
  return (
    <ol className="grid grid-cols-1 gap-2 md:grid-cols-3">
      {steps.map((n) => (
        <li key={n} className="flex items-start gap-3 rounded-xl border border-white/5 bg-[#11111c] p-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-300/15 text-sm font-bold text-amber-200">{n}</span>
          <span className="min-w-0">
            <b className="block text-sm text-white">{t(`store.v2.how${n}`)}</b>
            <span className="text-xs text-white/50">{t(`store.v2.how${n}d`)}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}
