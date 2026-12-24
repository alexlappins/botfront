import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Check, Gem, Loader2 } from "lucide-react"
import { createPremiumCheckout, createPremiumPortal, LOGIN_URL } from "@/lib/api"
import { useSeo } from "@/lib/seo"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { useActiveGuildOptional } from "@/contexts/active-guild-context"
import { usePremium } from "@/contexts/premium-context"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

/**
 * /pricing — Free vs Premium comparison + Stripe checkout entry point.
 * The "Premium feature" modal's "Learn more" button lands here (TZ v2.1 §1.2).
 * Checkout goes through POST /premium/checkout → redirect to Stripe-hosted page;
 * activation happens via the Stripe webhook, no client-side confirmation logic.
 */
export function PricingPage({ guest = false }: { guest?: boolean }) {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()
  const status = usePremium()
  const { premium, refresh, trial, until } = status
  const yearly = guest || status.yearly
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [params] = useSearchParams()
  const active = useActiveGuildOptional()
  const wantPlan = params.get("plan") === "year" ? "year" : "month"

  // Links from the bot's messages carry ?guild= — open the page for that server.
  useEffect(() => {
    const g = params.get("guild")
    if (g && /^\d{17,20}$/.test(g) && active && active.activeGuildId !== g) active.setActiveGuildId(g)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  useSeo({ title: t("pricing.seoTitle"), description: t("pricing.seoDesc"), path: "/pricing" })

  async function upgrade(plan: "month" | "year") {
    if (guest) {
      window.location.href = `${LOGIN_URL}?returnTo=${encodeURIComponent(`/pricing?plan=${plan}`)}`
      return
    }
    if (!guildId) {
      setErr(t("pricing.selectServer"))
      return
    }
    setBusy(true)
    setErr(null)
    try {
      const { url } = await createPremiumCheckout(guildId, plan)
      window.location.href = url // Stripe-hosted checkout
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  async function manage() {
    if (!guildId) return
    setBusy(true)
    setErr(null)
    try {
      const { url } = await createPremiumPortal(guildId)
      window.location.href = url // Stripe customer portal
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  void refresh // context refreshes on guild change; nothing extra needed here

  return (
    <div className={cn("space-y-8 max-w-4xl", guest && "mx-auto")}>
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <Gem className="h-7 w-7 text-amber-400" />
          {t("pricing.title")}
        </h1>
        <p className="text-sm text-white/50 mt-1">{t("pricing.sub")}</p>
        <HelpLink to="free-premium" />
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {/* Free */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6 space-y-4">
          <p className="text-lg font-semibold text-white">{t("pricing.free")}</p>
          <p className="text-3xl font-bold text-white">$0</p>
          <ul className="space-y-2 text-sm text-white/70">
            {t("pricing.features.freeList")
              .split("·")
              .map((f, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-white/40 mt-0.5 shrink-0" />
                  {f.trim()}
                </li>
              ))}
          </ul>
          <Soon text={t("pricing.features.soonFree")} />
        </div>

        {/* Premium */}
        <div className="rounded-2xl border border-amber-400/40 bg-amber-400/[0.05] p-6 space-y-4 relative">
          <p className="text-lg font-semibold text-amber-300 flex items-center gap-2">
            <Gem className="h-4 w-4" />
            {t("pricing.premium")}
          </p>
          {/* Keep in sync with the landing plans block and the Stripe prices (STRIPE_PRICE_ID / STRIPE_PRICE_ID_YEARLY). */}
          <p className="text-3xl font-bold text-white flex items-baseline gap-2 flex-wrap">
            <span>$5.99</span>
            <span className="text-sm font-normal text-white/50">{t("pricing.period")}</span>
          </p>
          {yearly && (
            <p className="-mt-2 text-sm text-white/70">
              <b className="text-white">$49</b> {t("pricing.perYear")} · <span className="text-amber-200/90">{t("pricing.yearNote")}</span>
            </p>
          )}
          {trial && until && <p className="rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-3 py-2 text-xs text-amber-100/90">{t("pricing.gift", { date: new Date(until).toLocaleDateString() })}</p>}
          <ul className="space-y-2 text-sm text-white/80">
            {t("pricing.features.premiumList")
              .split("·")
              .map((f, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-amber-300 mt-0.5 shrink-0" />
                  {f.trim()}
                </li>
              ))}
          </ul>

          <Soon text={t("pricing.features.soonPremium")} />
          {premium && !trial ? (
            <div className="space-y-2">
              <p className="text-sm text-emerald-400">{t("pricing.alreadyPremium")}</p>
              <button
                type="button"
                onClick={() => void manage()}
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white/80 hover:bg-white/5 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("pricing.manage")}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {(yearly ? (["year", "month"] as const) : (["month"] as const)).map((plan) => {
                const main = plan === (yearly ? wantPlan : "month")
                return (
                  <button
                    key={plan}
                    type="button"
                    onClick={() => void upgrade(plan)}
                    disabled={busy}
                    className={cn(
                      "w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60",
                      main ? "bg-gradient-to-r from-amber-400 to-amber-500 text-black hover:opacity-90" : "border border-amber-300/40 text-amber-100 hover:bg-amber-300/10",
                    )}
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gem className="h-4 w-4" />}
                    {busy ? t("pricing.processing") : plan === "year" ? t("pricing.ctaYear") : t("pricing.ctaMonth")}
                  </button>
                )
              })}
            </div>
          )}
          {guest && <p className="text-xs text-white/60">{t("pricing.guestNote")}</p>}
          {!guest && <p className="text-[11px] text-white/40">{t("pricing.legacy")}</p>}
          {err && <p className="text-xs text-red-400">{err}</p>}
        </div>
      </div>
    </div>
  )
}

/** Platforms that are built but still wait for their keys: named apart, so nobody pays for them by mistake. */
function Soon({ text }: { text: string }) {
  const { t } = useTranslation()
  return (
    <div className="rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-xs text-white/60">
      <p className="mb-1 font-semibold text-white/80">{t("pricing.soon")}</p>
      <ul className="space-y-1">
        {text.split("·").map((f) => (
          <li key={f}>{f.trim()}</li>
        ))}
      </ul>
    </div>
  )
}

/** Landing after a successful Stripe checkout (success_url). */
export function PremiumSuccessPage() {
  const { t } = useTranslation()
  return (
    <div className="grid place-items-center py-24">
      <div className="max-w-md text-center space-y-4">
        <Gem className="h-12 w-12 text-amber-400 mx-auto" />
        <h1 className="text-2xl font-bold text-white">{t("pricing.successTitle")}</h1>
        <p className="text-sm text-white/60">{t("pricing.successBody")}</p>
        <Link
          to="/server-messages"
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2.5 text-sm font-medium text-white"
        >
          {t("pricing.backToDashboard")}
        </Link>
      </div>
    </div>
  )
}
