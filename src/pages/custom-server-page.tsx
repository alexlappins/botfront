import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useSeo } from "@/lib/seo"
import { useTranslation } from "react-i18next"
import { Check, Loader2, X } from "lucide-react"
import { PublicShell } from "@/components/public-shell"
import { Starfield } from "@/components/starfield"
import { API_BASE, ApiError, getCustomOrderOffer, startCustomOrderCheckout, type CustomOrderOffer } from "@/lib/api"
import { formatCents } from "@/lib/price"
import "./custom-order.css"

const ICON = (n: string) => `/brand/icons/${n}.svg`
const GFX_ICON = { ours: "star-stream-scenes", mine: "star-reviews", mixed: "star-chat" } as const
/** Real renders of the bot's cards — what a finished server shows its members. */
const SHOTS = [
  { src: "/brand/goal-sample-ticket.jpg", key: "co.offer.shot.welcome" },
  { src: "/brand/levelup-sample.jpg", key: "co.offer.shot.level" },
  { src: "/brand/goal-sample-board.jpg", key: "co.offer.shot.goal" },
  { src: "/brand/live-sample.jpg", key: "co.offer.shot.live" },
]

/**
 * Public offer for a made-to-order server (/custom-server). One fixed price,
 * straight to Stripe Checkout; guests go through Discord login first and come
 * back with ?order=1, which resumes checkout without a second click.
 */
export function CustomServerPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [offer, setOffer] = useState<CustomOrderOffer>({ amount: 9900, currency: "USD", premiumDays: 90, revisions: 1 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useSeo({ title: t("co.offer.metaTitle"), description: t("co.offer.lead"), path: "/custom-server" })
  useEffect(() => {
    getCustomOrderOffer().then(setOffer).catch(() => null)
  }, [t])

  async function order() {
    setBusy(true)
    setError(null)
    try {
      const { url } = await startCustomOrderCheckout()
      window.location.href = url
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        window.location.href = `${API_BASE}/auth/discord?returnTo=${encodeURIComponent("/custom-server?order=1")}`
        return
      }
      setError(e instanceof ApiError ? e.message : t("co.offer.checkoutError"))
      setBusy(false)
    }
  }

  useEffect(() => {
    if (params.get("order") === "1") {
      setParams({}, { replace: true })
      void order()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const price = formatCents(offer.amount, offer.currency).replace(/[.,]00(?=\D*$)/, "")
  const included = t("co.offer.included", { returnObjects: true, days: offer.premiumDays }) as string[]
  const days = offer.premiumDays
  const steps = t("co.land.steps", { returnObjects: true, days }) as { t: string; d: string }[]
  const faq = [
    ...(t("co.offer.faq", { returnObjects: true, days }) as { q: string; a: string }[]),
    ...(t("co.land.faq", { returnObjects: true, days }) as { q: string; a: string }[]),
  ]
  const inc = t("co.land.inc", { returnObjects: true }) as { t: string; d: string; items: string[] }[]
  const aud = t("co.land.aud", { returnObjects: true }) as { t: string; d: string }[]
  const need = t("co.land.need", { returnObjects: true }) as string[]
  const not = t("co.land.not", { returnObjects: true }) as string[]
  const prem = t("co.land.prem", { returnObjects: true }) as string[]
  const cmp = t("co.land.cmp", { returnObjects: true, price }) as { k: string; a: string; b: string }[]
  const stepIcons = ["star-new", "star-info", "star-chat", "star-stream-scenes", "star-reviews", "star-overlays"]
  const incIcons = ["star-info", "star-goals-timers", "star-chat", "star-alerts", "star-stream-scenes", "star-chat-games"]
  const audIcons = ["star-alerts", "star-reviews", "star-chat-games", "star-new"]

  const buyBtn = (
    <button type="button" className="pb-btn" onClick={() => void order()} disabled={busy}>
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
      {t("co.offer.cta", { price })}
    </button>
  )

  return (
    <PublicShell activeNav="custom" overlay>
      <div className="lb co">
        <section className="hero co-hero">
          <div className="hero-bg" />
          <div className="hero-veil" />
          <Starfield />
          <div className="wrap co-hero-grid">
            <div>
              <span className="eyebrow">{t("co.offer.eyebrow")}</span>
              <h1>
                {t("co.offer.h1a")} <span className="gold">{t("co.offer.h1b")}</span>
              </h1>
              <p className="lead">{t("co.offer.lead")}</p>
              <div className="cta" style={{ marginTop: 30 }}>
                {buyBtn}
                <a className="pb-ghost" href="#how">
                  {t("co.offer.how")}
                </a>
              </div>
              {error && (
                <p role="alert" className="co-err">
                  {error}
                </p>
              )}
              <div className="trust">
                <span>
                  <Check className="ic" /> {t("co.offer.trust1", { days: offer.premiumDays })}
                </span>
                <span>
                  <Check className="ic" /> {t("co.offer.trust2", { n: offer.revisions })}
                </span>
                <span>
                  <Check className="ic" /> {t("co.offer.trust3")}
                </span>
              </div>
            </div>
            <div className="co-price plan pro">
              <h3>
                <img src="/brand/star-up.svg" alt="" /> {t("co.offer.cardTitle")}
              </h3>
              <div className="co-amount">
                <b>{price}</b>
                <span>{t("co.offer.once")}</span>
              </div>
              <ul>
                {included.map((x) => (
                  <li key={x}>
                    <Check className="ic" />
                    {x}
                  </li>
                ))}
              </ul>
              {buyBtn}
            </div>
          </div>
        </section>

        <section className="co-show">
          <div className="wrap">
            <div className="shead">
              <div>
                <span className="eyebrow">{t("co.offer.showEyebrow")}</span>
                <h2>{t("co.offer.showTitle")}</h2>
              </div>
              <p className="lead">{t("co.offer.showLead")}</p>
            </div>
            <div className="co-shots">
              {SHOTS.map((sh, i) => (
                <figure key={sh.src} className={`co-shot s${i}`}>
                  <img src={sh.src} alt={t(sh.key)} loading="lazy" />
                  <figcaption>{t(sh.key)}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section id="included" className="sky">
          <div className="wrap">
            <div className="shead">
              <div>
                <span className="eyebrow">{t("co.land.incEyebrow")}</span>
                <h2>{t("co.land.incTitle")}</h2>
              </div>
              <p className="lead">{t("co.land.incLead")}</p>
            </div>
            <div className="co-inc">
              {inc.map((c, i) => (
                <div className="co-inc-card" key={c.t}>
                  <div className="co-inc-head">
                    <img src={ICON(incIcons[i] ?? "star-new")} alt="" />
                    <div>
                      <b>{c.t}</b>
                      <span>{c.d}</span>
                    </div>
                  </div>
                  <ul>
                    {c.items.map((x) => (
                      <li key={x}>
                        <Check className="ic" />
                        {x}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="co-band">
          <div className="wrap">
            <div className="shead center">
              <div>
                <span className="eyebrow">{t("co.land.audEyebrow")}</span>
                <h2>{t("co.land.audTitle")}</h2>
              </div>
            </div>
            <div className="co-aud">
              {aud.map((a, i) => (
                <div className="co-gfx-card" key={a.t}>
                  <img src={ICON(audIcons[i] ?? "star-new")} alt="" />
                  <b>{a.t}</b>
                  <span>{a.d}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how">
          <div className="wrap">
            <div className="shead center">
              <div>
                <span className="eyebrow">{t("co.land.stepsEyebrow")}</span>
                <h2>{t("co.land.stepsTitle")}</h2>
              </div>
            </div>
            <ol className="co-steps6">
              {steps.map((s, i) => (
                <li key={s.t}>
                  <div className="node">
                    <img src={ICON(stepIcons[i] ?? "star-new")} alt="" />
                    <i>{i + 1}</i>
                  </div>
                  <div>
                    <b>{s.t}</b>
                    <span>{s.d}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="sky">
          <div className="wrap co-two">
            <div className="co-list good">
              <h3>{t("co.land.needTitle")}</h3>
              <ul>
                {need.map((x) => (
                  <li key={x}>
                    <Check className="ic" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
            <div className="co-list no">
              <h3>{t("co.land.notTitle")}</h3>
              <ul>
                {not.map((x) => (
                  <li key={x}>
                    <X className="ic" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section>
          <div className="wrap">
            <div className="shead center">
              <div>
                <span className="eyebrow">{t("co.offer.gfxEyebrow")}</span>
                <h2>{t("co.offer.gfxTitle")}</h2>
              </div>
            </div>
            <div className="co-gfx">
              {(["ours", "mine", "mixed"] as const).map((g) => (
                <div className="co-gfx-card" key={g}>
                  <img src={ICON(GFX_ICON[g])} alt="" />
                  <b>{t(`co.gfx.${g}.t`)}</b>
                  <span>{t(`co.gfx.${g}.d`)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="co-band">
          <div className="wrap co-prem">
            <div>
              <span className="eyebrow">{t("co.land.premEyebrow")}</span>
              <h2>{t("co.land.premTitle", { days })}</h2>
              <p className="lead">{t("co.land.premLead")}</p>
              <p className="co-note">{t("co.land.premAfter", { days })}</p>
            </div>
            <ul className="co-prem-list">
              {prem.map((x) => (
                <li key={x}>
                  <img src="/brand/star-plain.svg" alt="" />
                  {x}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section>
          <div className="wrap">
            <div className="shead center">
              <div>
                <span className="eyebrow">{t("co.land.cmpEyebrow")}</span>
                <h2>{t("co.land.cmpTitle")}</h2>
              </div>
            </div>
            <div className="co-cmp-wrap">
              <table className="co-cmp">
                <thead>
                  <tr>
                    <th />
                    <th>{t("co.land.cmpTpl")}</th>
                    <th className="hi">{t("co.land.cmpCustom")}</th>
                  </tr>
                </thead>
                <tbody>
                  {cmp.map((r) => (
                    <tr key={r.k}>
                      <th scope="row">{r.k}</th>
                      <td>{r.a}</td>
                      <td className="hi">{r.b}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th />
                    <td>
                      <Link to="/shop" className="pb-ghost sm">
                        {t("co.land.cmpShop")}
                      </Link>
                    </td>
                    <td className="hi">{buyBtn}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>

        <section className="sky">
          <div className="wrap">
            <div className="shead center">
              <div>
                <span className="eyebrow">FAQ</span>
                <h2>{t("co.offer.faqTitle")}</h2>
              </div>
            </div>
            <div className="faq">
              {faq.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="final">
          <div className="wrap">
            <img className="big" src="/brand/star-up.svg" alt="" />
            <h2>{t("co.offer.finalTitle")}</h2>
            <p className="lead">{t("co.offer.finalLead")}</p>
            <div className="cta" style={{ justifyContent: "center", marginTop: 26 }}>
              {buyBtn}
            </div>
          </div>
        </section>
      </div>
    </PublicShell>
  )
}
