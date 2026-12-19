import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Check, ChevronDown, Loader2, Sparkles, X } from "lucide-react"
import { ApiError, getCustomOrderOffer, startCustomOrderCheckout, type CustomOrderOffer } from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const ICON = (n: string) => `/brand/icons/${n}.svg`
const INC_ICONS = ["star-info", "star-goals-timers", "star-chat", "star-alerts", "star-stream-scenes", "star-chat-games"]
const STEP_ICONS = ["star-new", "star-info", "star-chat", "star-stream-scenes", "star-reviews", "star-overlays"]

/**
 * The made-to-order offer inside the dashboard (/custom-orders): what's
 * included, how it works, what we need from the client and what isn't
 * included, so most questions are answered before ordering. Same texts as
 * the public page (/custom-server). `compact` shows only the order card —
 * used once the client already has orders.
 */
export function CustomServerInfo({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  const [offer, setOffer] = useState<CustomOrderOffer>({ amount: 9900, currency: "USD", premiumDays: 90, revisions: 1 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getCustomOrderOffer().then(setOffer).catch(() => null)
  }, [])

  const price = formatCents(offer.amount, offer.currency).replace(/[.,]00(?=\D*$)/, "")
  const days = offer.premiumDays

  async function order() {
    setBusy(true)
    setError(null)
    try {
      const { url } = await startCustomOrderCheckout()
      window.location.href = url
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("co.offer.checkoutError"))
      setBusy(false)
    }
  }

  const orderBtn = (
    <button
      type="button"
      onClick={() => void order()}
      disabled={busy}
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-300 px-5 py-2.5 text-sm font-bold text-[#241F45] shadow-[-3px_4px_0_#FFB58A,3px_3px_0_#B4A6FF] hover:bg-amber-200 disabled:opacity-60"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      {t("co.land.panelOrder", { price })}
    </button>
  )

  const hero = (
    <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[radial-gradient(120%_140%_at_100%_0%,rgba(180,166,255,.22),transparent_55%),radial-gradient(90%_120%_at_0%_100%,rgba(255,181,138,.14),transparent_60%)] p-6">
      <div className="flex flex-wrap items-center gap-6">
        <img src="/brand/star-up.svg" alt="" className="h-20 w-20 shrink-0" />
        <div className="min-w-[240px] flex-1">
          <h2 className="text-2xl font-bold text-white">{t("co.land.panelTitle")}</h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-white/65">{t("co.land.panelLead", { days })}</p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/60">
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-emerald-300" />
              {t("co.offer.trust1", { days })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-emerald-300" />
              {t("co.offer.trust2", { n: offer.revisions })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-emerald-300" />
              {t("co.offer.trust3")}
            </span>
          </div>
        </div>
        <div className="flex flex-col items-stretch gap-2">
          <div className="text-center">
            <span className="text-3xl font-bold text-white">{price}</span>
            <span className="ml-1.5 text-xs text-white/50">{t("co.offer.once")}</span>
          </div>
          {orderBtn}
          <Link to="/custom-server" className="text-center text-xs text-white/55 underline-offset-2 hover:text-white hover:underline">
            {t("co.land.panelMore")}
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}
    </section>
  )

  if (compact) return hero

  const inc = t("co.land.inc", { returnObjects: true }) as { t: string; d: string; items: string[] }[]
  const steps = t("co.land.steps", { returnObjects: true, days }) as { t: string; d: string }[]
  const need = t("co.land.need", { returnObjects: true }) as string[]
  const not = t("co.land.not", { returnObjects: true }) as string[]
  const prem = t("co.land.prem", { returnObjects: true }) as string[]
  const faq = [
    ...(t("co.offer.faq", { returnObjects: true, days }) as { q: string; a: string }[]),
    ...(t("co.land.faq", { returnObjects: true, days }) as { q: string; a: string }[]),
  ]

  const h = "mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200/90"
  const card = "rounded-2xl border border-white/10 bg-white/[0.03] p-5"

  return (
    <div className="space-y-6">
      {hero}

      <section>
        <h3 className={h}>{t("co.land.incEyebrow")}</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {inc.map((c, i) => (
            <div key={c.t} className={card}>
              <div className="flex items-start gap-3">
                <img src={ICON(INC_ICONS[i] ?? "star-new")} alt="" className="h-10 w-10 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-white">{c.t}</div>
                  <div className="mt-0.5 text-xs leading-relaxed text-white/55">{c.d}</div>
                </div>
              </div>
              <ul className="mt-3 grid gap-1.5">
                {c.items.map((x) => (
                  <li key={x} className="flex items-start gap-2 text-sm text-white/80">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className={h}>{t("co.land.stepsTitle")}</h3>
        <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.t} className={cn(card, "flex items-start gap-3")}>
              <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/[0.06]">
                <img src={ICON(STEP_ICONS[i] ?? "star-new")} alt="" className="h-7 w-7" />
                <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-amber-300 text-[11px] font-bold text-[#241F45]">
                  {i + 1}
                </span>
              </span>
              <div className="min-w-0">
                <div className="font-semibold text-white">{s.t}</div>
                <div className="mt-0.5 text-sm leading-relaxed text-white/60">{s.d}</div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <div className={card}>
          <h3 className="mb-3 font-semibold text-white">{t("co.land.needTitle")}</h3>
          <ul className="grid gap-2">
            {need.map((x) => (
              <li key={x} className="flex items-start gap-2 text-sm text-white/80">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                {x}
              </li>
            ))}
          </ul>
        </div>
        <div className={card}>
          <h3 className="mb-3 font-semibold text-white">{t("co.land.notTitle")}</h3>
          <ul className="grid gap-2">
            {not.map((x) => (
              <li key={x} className="flex items-start gap-2 text-sm text-white/65">
                <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                {x}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={cn(card, "border-amber-300/25 bg-amber-300/[0.05]")}>
        <h3 className="font-semibold text-white">{t("co.land.premTitle", { days })}</h3>
        <p className="mt-1 text-sm text-white/60">{t("co.land.premLead")}</p>
        <ul className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {prem.map((x) => (
            <li key={x} className="flex items-start gap-2 text-sm text-white/80">
              <img src="/brand/star-plain.svg" alt="" className="mt-0.5 h-4 w-4 shrink-0" />
              {x}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-white/45">{t("co.land.premAfter", { days })}</p>
      </section>

      <section>
        <h3 className={h}>FAQ</h3>
        <div className="grid gap-2">
          {faq.map((f) => (
            <details key={f.q} className="group rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 open:border-amber-300/30">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-white">
                {f.q}
                <ChevronDown className="h-4 w-4 shrink-0 text-white/50 transition group-open:rotate-180" />
              </summary>
              <p className="mt-2 text-sm leading-relaxed text-white/65">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="flex justify-center pb-4">{orderBtn}</div>
    </div>
  )
}
