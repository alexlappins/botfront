import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Loader2, Lock, ShoppingCart, Tag, X } from "lucide-react"
import {
  ApiError,
  checkPromoCode,
  getStoreProduct,
  type StoreContents,
  type StoreStructure,
  type StoreTemplateProduct,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { PriceTag, ProductCard } from "./store-shared"
import { money, productKey, shortName, useCheckout } from "./store-utils"

/**
 * Owner-panel product page (/store/:slug). Gallery, what the bot installs
 * (counts straight from the template), description, related; sticky buy box
 * with promo code. One purchase = one install (backend install-flow rule).
 */
export function StoreProductPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { buy, busyKey, error: buyError } = useCheckout()

  const [product, setProduct] = useState<StoreTemplateProduct | null>(null)
  const [contents, setContents] = useState<StoreContents | null>(null)
  const [structure, setStructure] = useState<StoreStructure | null>(null)
  const [related, setRelated] = useState<StoreTemplateProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [img, setImg] = useState(0)
  const [descOpen, setDescOpen] = useState(false)

  const [promoInput, setPromoInput] = useState("")
  const [promo, setPromo] = useState<{ code: string; finalPrice: number; currency: string } | null>(null)
  const [promoBusy, setPromoBusy] = useState(false)
  const [promoError, setPromoError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let alive = true
    setLoading(true)
    setError(null)
    setImg(0)
    setPromo(null)
    setPromoInput("")
    setPromoError(null)
    getStoreProduct(id)
      .then((r) => {
        if (!alive) return
        setProduct(r.product)
        setContents(r.contents)
        setStructure(r.structure)
        setRelated(r.related)
      })
      .catch((e) => {
        if (!alive) return
        if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
        setError(e instanceof ApiError && e.status === 404 ? t("store.v2.notFound") : e instanceof Error ? e.message : t("store.v2.errLoad"))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [id, navigate, t])

  async function applyPromo() {
    if (!product || !promoInput.trim() || promoBusy) return
    setPromoBusy(true)
    setPromoError(null)
    try {
      const r = await checkPromoCode(promoInput.trim(), productKey(product))
      setPromo({ code: r.code, finalPrice: r.finalPrice, currency: r.currency })
    } catch (e) {
      setPromo(null)
      setPromoError(e instanceof Error && e.message ? e.message : t("store.v2.promoBad"))
    } finally {
      setPromoBusy(false)
    }
  }

  const back = (
    <Link to="/store" className="inline-flex items-center gap-1 text-sm text-white/55 hover:text-white">
      <ArrowLeft className="h-4 w-4" /> {t("store.v2.title")}
    </Link>
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center py-32">
        <Loader2 className="h-7 w-7 animate-spin text-white/40" />
      </div>
    )
  }
  if (error || !product) {
    return (
      <div className="space-y-3">
        {back}
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error ?? t("store.v2.notFound")}
        </div>
      </div>
    )
  }

  const images = product.screenshots?.length
    ? product.screenshots
    : product.coverImageUrl
      ? [product.coverImageUrl]
      : product.iconUrl
        ? [product.iconUrl]
        : []
  const key = productKey(product)
  const busy = busyKey === key
  const finalPrice = promo ? promo.finalPrice : product.price

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 items-center gap-2 text-sm text-white/50">
        {back}
        <span className="text-white/25">/</span>
        <span className="truncate text-white/70">{shortName(product.name)}</span>
      </div>

      {buyError && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {buyError}
        </div>
      )}

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-4">
        <div className="min-w-0 space-y-4">
          <Gallery images={images} index={img} onIndex={setImg} name={product.name} />
          {contents && <Inside contents={contents} structure={structure} />}
          {product.longDescription && (
            <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
              <h2 className="mb-2 text-base font-semibold text-white">{t("store.v2.description")}</h2>
              <div className={cn("relative", !descOpen && "max-h-40 overflow-hidden")}>
                <div
                  className="max-w-[75ch] whitespace-pre-line text-[13px] leading-relaxed text-white/75"
                  dangerouslySetInnerHTML={{ __html: simpleMarkdownToHtml(product.longDescription) }}
                />
                {!descOpen && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#231D5C] to-transparent" />}
              </div>
              <button type="button" onClick={() => setDescOpen((v) => !v)} className="mt-2 text-xs font-semibold text-amber-200 hover:underline">
                {descOpen ? t("store.v2.less") : t("store.v2.more")}
              </button>
            </section>
          )}
          {related.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-white">{t("store.v2.related")}</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
                {related.slice(0, 4).map((r) => (
                  <ProductCard key={productKey(r)} p={r} compact onOpen={() => navigate(`/store/${productKey(r)}`)} />
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="lc-msg-preview space-y-3 rounded-2xl border-2 border-amber-300/40 bg-[#11111c] p-4 shadow-[0_16px_34px_rgba(8,5,30,0.35)]">
          <span className="inline-flex w-fit rounded-full bg-amber-300/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-200">{t("store.v2.readyServer")}</span>
          <h1 className="text-lg font-bold leading-snug text-white">{product.name}</h1>
          {product.shortDescription && <p className="text-xs leading-relaxed text-white/60">{product.shortDescription}</p>}

          {promo ? (
            <div className="flex flex-wrap items-baseline gap-2">
              <b className="lvl-display text-2xl font-bold tabular-nums text-white">{money(promo.finalPrice, promo.currency)}</b>
              <s className="text-base tabular-nums text-white/40">{money(product.price, product.currency)}</s>
            </div>
          ) : (
            <PriceTag p={product} size="lg" />
          )}

          <div className="space-y-1.5">
            {promo ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4" /> {t("store.v2.promoApplied", { code: promo.code })}
                </span>
                <button
                  type="button"
                  aria-label={t("store.v2.promoRemove")}
                  onClick={() => {
                    setPromo(null)
                    setPromoInput("")
                  }}
                  className="rounded p-0.5 hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  id="store-promo"
                  value={promoInput}
                  onChange={(e) => {
                    setPromoInput(e.target.value)
                    setPromoError(null)
                  }}
                  onKeyDown={(e) => e.key === "Enter" && void applyPromo()}
                  placeholder={t("store.v2.promoPh")}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/35 outline-none focus:border-amber-300/60"
                />
                <button
                  type="button"
                  onClick={() => void applyPromo()}
                  disabled={!promoInput.trim() || promoBusy}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-50"
                >
                  {promoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
                  {t("store.v2.promoApply")}
                </button>
              </div>
            )}
            {promoError && <p className="text-xs text-red-300">{promoError}</p>}
          </div>

          <button
            type="button"
            onClick={() => void buy(product, promo?.code)}
            disabled={busy}
            className="bg-violet-600 hover:bg-violet-500 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
            {t("store.v2.buyFor", { price: money(finalPrice, promo?.currency ?? product.currency) })}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-white/45">
            <Lock className="h-3.5 w-3.5" /> {t("store.v2.secure")}
          </p>
          <div className="rounded-xl border border-white/5 bg-white/[0.03] p-3 text-xs leading-relaxed text-white/65">
            <b className="text-white/85">{t("store.v2.afterTitle")}</b> {t("store.v2.after")}
          </div>
        </aside>
      </div>
    </div>
  )
}

function Gallery({ images, index, onIndex, name }: { images: string[]; index: number; onIndex: (n: number) => void; name: string }) {
  const { t } = useTranslation()
  if (images.length === 0) {
    return (
      <div className="grid aspect-video place-items-center rounded-2xl border border-white/10 bg-gradient-to-br from-violet-700/30 to-fuchsia-700/20">
        <span className="text-5xl font-bold text-white/30">{name[0]?.toUpperCase() ?? "?"}</span>
      </div>
    )
  }
  const i = Math.max(0, Math.min(images.length - 1, index))
  return (
    <div className="space-y-2">
      <div className="relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-[#0e0e18]">
        <img src={images[i]} alt={t("store.v2.shot", { n: i + 1 })} className="h-full w-full object-cover" />
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => onIndex(i === 0 ? images.length - 1 : i - 1)}
              aria-label={t("store.v2.prev")}
              className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white hover:bg-black/65"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => onIndex(i === images.length - 1 ? 0 : i + 1)}
              aria-label={t("store.v2.next")}
              className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white hover:bg-black/65"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] tabular-nums text-white">
              {i + 1} / {images.length}
            </span>
          </>
        )}
      </div>
      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {images.map((src, k) => (
            <button
              key={src + k}
              type="button"
              onClick={() => onIndex(k)}
              aria-label={t("store.v2.shot", { n: k + 1 })}
              className={cn(
                "h-12 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-colors",
                k === i ? "border-amber-300" : "border-transparent hover:border-white/20",
              )}
            >
              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Inside({ contents, structure }: { contents: StoreContents; structure: StoreStructure | null }) {
  const { t } = useTranslation()
  const counts: { key: string; n: number }[] = [
    { key: "categories", n: contents.categories },
    { key: "channels", n: contents.channels },
    { key: "roles", n: contents.roles },
    { key: "messages", n: contents.messages },
    { key: "reactionRoles", n: contents.reactionRoles },
    { key: "emojis", n: contents.emojis },
    { key: "stickers", n: contents.stickers },
    { key: "welcomeVariants", n: contents.welcomeVariants },
  ].filter((c) => c.n > 0)
  const flags: string[] = [
    contents.serverStatsEnabled && "serverStats",
    contents.welcomeEnabled && "welcome",
    contents.goodbyeEnabled && "goodbye",
    contents.levelingEnabled && "leveling",
  ].filter(Boolean) as string[]
  const cats = (structure?.categories ?? [])
    .map((c) => c.name.replace(/^[\s:·•|─-]+|[\s:·•|─-]+$/g, "").trim())
    .filter(Boolean)

  if (!counts.length && !flags.length) return null
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="text-base font-semibold text-white">{t("store.v2.insideTitle")}</h2>
      {counts.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
          {counts.map((c) => (
            <div key={c.key} className="rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2">
              <b className="lvl-display block text-xl font-bold tabular-nums text-amber-200">{c.n}</b>
              <span className="text-[11px] leading-tight text-white/55">{t(`store.v2.cnt.${c.key}`, { count: c.n })}</span>
            </div>
          ))}
        </div>
      )}
      {flags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {flags.map((f) => (
            <span key={f} className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-200">
              <Check className="h-3 w-3" /> {t(`store.v2.flag.${f}`)}
            </span>
          ))}
        </div>
      )}
      {cats.length > 0 && (
        <div className="space-y-1.5 border-t border-white/5 pt-3">
          <span className="text-xs text-white/45">{t("store.v2.catsTitle")}</span>
          <div className="flex flex-wrap gap-1.5">
            {cats.map((c, i) => (
              <span key={i} className="max-w-full truncate rounded-md bg-white/[0.05] px-2 py-1 text-xs text-white/75">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** Mini markdown: **bold**, *italic*, `code`. Input is HTML-escaped first. */
function simpleMarkdownToHtml(s: string): string {
  const esc = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return esc
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code style='background:rgba(255,255,255,0.06);padding:0 4px;border-radius:3px;font-size:0.9em'>$1</code>")
}
