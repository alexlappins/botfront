import { useTranslation } from "react-i18next"
import { Loader2 } from "lucide-react"
import type { StoreTemplateProduct } from "@/lib/api"
import { cn } from "@/lib/utils"
import { coverOf, descOf, discountPct, money, shortName } from "./store-utils"

export function PriceTag({ p, size = "md" }: { p: StoreTemplateProduct; size?: "md" | "lg" }) {
  const pct = discountPct(p)
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <b className={cn("font-bold text-white tabular-nums", size === "lg" ? "text-3xl" : "text-lg")}>
        {money(p.price, p.currency)}
      </b>
      {pct !== null && (
        <>
          <s className={cn("text-white/40 tabular-nums", size === "lg" ? "text-base" : "text-sm")}>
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
    <span className={cn("rounded-md bg-rose-500 px-1.5 py-0.5 text-xs font-bold text-white", className)}>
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
      className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/5 bg-[#11111c] transition-colors hover:border-amber-300/40"
      onClick={onOpen}
    >
      <div className="relative aspect-video overflow-hidden bg-gradient-to-br from-violet-700/40 to-fuchsia-700/30">
        {cover ? (
          <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
        ) : (
          <span className="grid h-full place-items-center text-3xl font-bold text-white/30">
            {p.name[0]?.toUpperCase() ?? "?"}
          </span>
        )}
        {pct !== null && <SaleBadge pct={pct} className="absolute left-2 top-2" />}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="truncate font-semibold text-white" title={p.name}>{shortName(p.name)}</h3>
        {!compact && desc && <p className="line-clamp-2 text-xs text-white/55">{desc}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <PriceTag p={p} />
          {onBuy && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onBuy()
              }}
              disabled={busy}
              className="bg-violet-600 hover:bg-violet-500 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t("store.v2.buy")}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
