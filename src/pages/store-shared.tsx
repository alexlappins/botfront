import { useTranslation } from "react-i18next"
import { Loader2, ShoppingCart } from "lucide-react"
import type { StoreTemplateProduct } from "@/lib/api"
import { cn } from "@/lib/utils"
import { coverOf, descOf, discountPct, money, shortName } from "./store-utils"

export function PriceTag({ p, size = "md" }: { p: StoreTemplateProduct; size?: "md" | "lg" }) {
  const pct = discountPct(p)
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <b className={cn("lvl-display font-bold text-white tabular-nums", size === "lg" ? "text-3xl" : "text-lg")}>
        {money(p.price, p.currency)}
      </b>
      {pct !== null && (
        <>
          <s className={cn("text-white/40 tabular-nums", size === "lg" ? "text-base" : "text-xs")}>
            {money(p.oldPrice!, p.currency)}
          </s>
          {size === "lg" && <SaleBadge pct={pct} />}
        </>
      )}
    </span>
  )
}

export function SaleBadge({ pct, className }: { pct: number; className?: string }) {
  return (
    <span className={cn("rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-[0_2px_8px_rgba(0,0,0,0.35)]", className)}>
      −{pct}%
    </span>
  )
}

export function ProductCard({
  p,
  onOpen,
  onBuy,
  busy,
  compact,
}: {
  p: StoreTemplateProduct
  onOpen: () => void
  onBuy?: () => void
  busy?: boolean
  compact?: boolean
}) {
  const { t } = useTranslation()
  const cover = coverOf(p)
  const pct = discountPct(p)
  const desc = descOf(p)
  return (
    <article
      className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/5 bg-[#11111c] transition hover:-translate-y-0.5 hover:border-amber-300/40"
      onClick={onOpen}
    >
      <div className="relative aspect-video overflow-hidden bg-black/30">
        {cover ? (
          <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
        ) : (
          <span className="grid h-full place-items-center text-3xl font-bold text-white/30">
            {p.name[0]?.toUpperCase() ?? "?"}
          </span>
        )}
        {pct !== null && <SaleBadge pct={pct} className="absolute left-3 top-3 px-2 text-xs" />}
      </div>
      <div className={cn("flex flex-1 flex-col", compact ? "gap-1 p-3" : "gap-1.5 p-4")}>
        <h3 className={cn("truncate font-semibold text-white", compact ? "text-sm" : "text-[17px]")} title={p.name}>{shortName(p.name)}</h3>
        {!compact && desc && <p className="line-clamp-2 text-[13px] leading-relaxed text-white/55">{desc}</p>}
        <div className={cn("mt-auto flex items-center justify-between gap-2", compact ? "pt-1.5" : "pt-3")}>
          <PriceTag p={p} />
          {onBuy && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onBuy()
              }}
              disabled={busy}
              className="bg-violet-600 hover:bg-violet-500 inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShoppingCart className="h-3.5 w-3.5" />}
              {t("store.v2.buy")}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
