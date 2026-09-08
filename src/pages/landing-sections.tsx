import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { getPublicStats, siteUrl } from "@/lib/api-seo-bridge"

/**
 * Landing content sections (SEO/clarity redesign). Kept out of landing-page.tsx
 * so the hero/pricing code stays untouched; all copy lives in i18n so the five
 * locales stay in sync. Semantics: the hero owns the single <h1>, every
 * section here is an <h2>, cards are <h3>.
 */

// ── Real numbers under the hero ───────────────────────────

export function StatsStrip() {
  const { t } = useTranslation()
  const [stats, setStats] = useState<{ guilds: number; reach: number } | null>(null)

  useEffect(() => {
    getPublicStats()
      .then((s) => setStats({ guilds: s.guilds, reach: s.reach }))
      .catch(() => setStats(null))
  }, [])

  // Below ten servers a counter reads as a confession, not proof — hide it.
  if (!stats || stats.guilds < 10) return null

  return (
    <section className="ls-stats" aria-label={t("landing.statsStrip.aria")}>
      <div className="public-wrap ls-stats-in">
        <Stat value={stats.guilds.toLocaleString("en-US")} label={t("landing.statsStrip.servers")} />
        <Stat value={compact(stats.reach)} label={t("landing.statsStrip.members")} />
        <Stat value="10+" label={t("landing.statsStrip.modules")} />
        <Stat value="5" label={t("landing.statsStrip.languages")} />
      </div>
    </section>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="ls-stat">
      <span className="ls-stat-v">{value}</span>
      <span className="ls-stat-l">{label}</span>
    </div>
  )
}

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`
  return String(n)
}

// ── Features with real descriptions ───────────────────────

const FEATURE_KEYS = [
  "templates",
  "reactionRoles",
  "leveling",
  "welcome",
  "logs",
  "security",
  "twitch",
  "serverStats",
  "personalization",
  "shop",
] as const

export function FeaturesGrid() {
  const { t } = useTranslation()
  return (
    <section id="features" className="public-section">
      <div className="public-wrap">
        <div className="public-head" data-reveal>
          <span className="eyebrow">{t("landing.what.eyebrow")}</span>
          <div className="row">
            <h2>{t("landing.what.title")}</h2>
            <span className="fl" />
            <span className="fl-end">✦</span>
          </div>
          <p className="public-sub">{t("landing.what.sub")}</p>
        </div>

        <div className="ls-grid">
          {FEATURE_KEYS.map((key, i) => {
            const bullets = t(`landing.what.items.${key}.bullets`, { returnObjects: true }) as string[]
            return (
              <article
                key={key}
                className="ls-card"
                data-reveal
                style={{ ["--reveal-delay" as string]: `${i * 50}ms` }}
              >
                <span className="ls-cat">{t(`landing.what.items.${key}.cat`)}</span>
                <h3>{t(`landing.what.items.${key}.title`)}</h3>
                <p>{t(`landing.what.items.${key}.desc`)}</p>
                {Array.isArray(bullets) && (
                  <ul>
                    {bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
                <span className={`ls-tier ls-tier-${t(`landing.what.items.${key}.tier`)}`}>
                  {t(`landing.tiers.${t(`landing.what.items.${key}.tier`)}`)}
                </span>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

// ── How it works ──────────────────────────────────────────

export function HowItWorks({ botInvite }: { botInvite: string }) {
  const { t } = useTranslation()
  const steps = t("landing.how.steps", { returnObjects: true }) as { title: string; desc: string }[]
  return (
    <section id="how" className="public-section ls-how">
      <div className="public-wrap">
        <div className="public-head center" data-reveal>
          <span className="eyebrow">{t("landing.how.eyebrow")}</span>
          <div className="row">
            <span className="fl" />
            <h2>{t("landing.how.title")}</h2>
            <span className="fl" />
          </div>
        </div>
        <ol className="ls-steps">
          {steps.map((s, i) => (
            <li key={s.title} className="ls-step" data-reveal style={{ ["--reveal-delay" as string]: `${i * 90}ms` }}>
              <span className="ls-step-n">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </li>
          ))}
        </ol>
        <div className="ls-center" data-reveal>
          <a href={botInvite} target="_blank" rel="noopener noreferrer" className="public-btn public-btn-fill">
            {t("common.addToDiscord")}
          </a>
          <span className="ls-muted">{t("landing.how.note")}</span>
        </div>
      </div>
    </section>
  )
}

// ── Security ──────────────────────────────────────────────

const SECURITY_KEYS = ["antiraid", "antinuke", "panic", "quarantine", "age", "whitelist", "shield", "snapshot"] as const

export function SecuritySection() {
  const { t } = useTranslation()
  return (
    <section id="security" className="public-section">
      <div className="public-wrap">
        <div className="public-head" data-reveal>
          <span className="eyebrow">{t("landing.security.eyebrow")}</span>
          <div className="row">
            <h2>{t("landing.security.title")}</h2>
            <span className="fl" />
            <span className="fl-end">✦</span>
          </div>
          <p className="public-sub">{t("landing.security.sub")}</p>
        </div>
        <div className="ls-grid ls-grid-4">
          {SECURITY_KEYS.map((k, i) => (
            <article key={k} className="ls-card ls-card-sm" data-reveal style={{ ["--reveal-delay" as string]: `${i * 40}ms` }}>
              <h3>{t(`landing.security.items.${k}`)}</h3>
              {/* Reuses the module explainers already shipped in the dashboard —
                  one source of truth for what each protection does. */}
              <p>{t(`security.mod.${k}`)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

// ── Streamers ─────────────────────────────────────────────

export function StreamersSection() {
  const { t } = useTranslation()
  const items = t("landing.streamers.items", { returnObjects: true }) as { title: string; desc: string }[]
  return (
    <section id="streamers" className="public-section ls-streamers">
      <div className="public-wrap">
        <div className="public-head" data-reveal>
          <span className="eyebrow">{t("landing.streamers.eyebrow")}</span>
          <div className="row">
            <h2>{t("landing.streamers.title")}</h2>
            <span className="fl" />
            <span className="fl-end">✦</span>
          </div>
          <p className="public-sub">{t("landing.streamers.sub")}</p>
        </div>
        <div className="ls-grid ls-grid-3">
          {items.map((it, i) => (
            <article key={it.title} className="ls-card ls-card-sm" data-reveal style={{ ["--reveal-delay" as string]: `${i * 50}ms` }}>
              <h3>{it.title}</h3>
              <p>{it.desc}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

// ── FAQ (also feeds FAQPage JSON-LD) ──────────────────────

export type FaqItem = { q: string; a: string }

export function useFaqItems(): FaqItem[] {
  const { t } = useTranslation()
  const items = t("landing.faq.items", { returnObjects: true })
  return Array.isArray(items) ? (items as FaqItem[]) : []
}

export function FaqSection({ items }: { items: FaqItem[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<number | null>(0)
  return (
    <section id="faq" className="public-section">
      <div className="public-wrap ls-faq-wrap">
        <div className="public-head center" data-reveal>
          <span className="eyebrow">{t("landing.faq.eyebrow")}</span>
          <div className="row">
            <span className="fl" />
            <h2>{t("landing.faq.title")}</h2>
            <span className="fl" />
          </div>
        </div>
        <div className="ls-faq" data-reveal>
          {items.map((it, i) => (
            <div key={it.q} className={`ls-faq-item ${open === i ? "open" : ""}`}>
              <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                <h3>{it.q}</h3>
                <span className="ls-faq-x" aria-hidden="true">+</span>
              </button>
              {/* Answers stay in the DOM (just collapsed) so crawlers and
                  screen readers get the full text, matching the JSON-LD. */}
              <p>{it.a}</p>
            </div>
          ))}
        </div>
        <p className="ls-center ls-muted" data-reveal>
          {t("landing.faq.more")} <Link to="/shop">{t("nav.store")}</Link>
        </p>
      </div>
    </section>
  )
}

/** schema.org FAQPage block built from the same translated items. */
export function faqJsonLd(items: FaqItem[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  }
}

export function organizationJsonLd(): Record<string, unknown> {
  const origin = siteUrl()
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Level Up",
    url: `${origin}/`,
    logo: `${origin}/mascot.webp`,
  }
}

// ── Styles ────────────────────────────────────────────────

export function LandingSectionStyles() {
  return (
    <style>{`
      .ls-stats { padding: 18px 0 6px; }
      .ls-stats-in { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
      .ls-stat {
        display: flex; flex-direction: column; align-items: center; gap: 2px;
        padding: 14px 10px; border-radius: 14px;
        border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03);
      }
      .ls-stat-v { font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 24px; color: #fff; }
      .ls-stat-l { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: rgba(255,255,255,.45); }
      @media (max-width: 640px) { .ls-stats-in { grid-template-columns: repeat(2, 1fr); } }

      .ls-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; }
      .ls-grid-3 { grid-template-columns: repeat(3, 1fr); }
      .ls-grid-4 { grid-template-columns: repeat(4, 1fr); }
      @media (max-width: 1000px) { .ls-grid-4 { grid-template-columns: repeat(2, 1fr); } .ls-grid-3 { grid-template-columns: repeat(2, 1fr); } }
      @media (max-width: 640px) { .ls-grid, .ls-grid-3, .ls-grid-4 { grid-template-columns: 1fr; } }

      .ls-card {
        position: relative; padding: 20px 20px 18px; border-radius: 18px;
        border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03);
        transition: border-color .2s ease, transform .2s ease;
      }
      .ls-card:hover { border-color: rgba(124,131,247,.35); transform: translateY(-2px); }
      .ls-card h3 { margin: 6px 0 6px; font-family: 'Space Grotesk', sans-serif; font-size: 18px; color: #fff; }
      .ls-card p { margin: 0; font-size: 14px; line-height: 1.55; color: rgba(255,255,255,.62); }
      .ls-card ul { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
      .ls-card li { font-size: 13px; color: rgba(255,255,255,.72); padding-left: 16px; position: relative; }
      .ls-card li::before { content: '✦'; position: absolute; left: 0; top: 0; color: #7c83f7; font-size: 10px; line-height: 1.8; }
      .ls-card-sm { padding: 16px; }
      .ls-card-sm h3 { font-size: 15px; margin-top: 0; }
      .ls-card-sm p { font-size: 13px; }
      .ls-cat { font-size: 10px; letter-spacing: .18em; text-transform: uppercase; color: #22d3ee; }
      .ls-tier {
        position: absolute; top: 16px; right: 16px; font-size: 10px; letter-spacing: .1em;
        text-transform: uppercase; padding: 3px 8px; border-radius: 999px;
      }
      .ls-tier-free { background: rgba(52,211,153,.15); color: #6ee7b7; }
      .ls-tier-premium { background: rgba(251,191,36,.15); color: #fcd34d; }
      .ls-tier-mixed { background: rgba(124,131,247,.15); color: #b3b8fb; }

      .ls-steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
      @media (max-width: 800px) { .ls-steps { grid-template-columns: 1fr; } }
      .ls-step {
        padding: 22px 20px; border-radius: 18px; text-align: center;
        border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.03);
      }
      .ls-step-n {
        display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 50%;
        background: linear-gradient(135deg, #7c83f7, #22d3ee); color: #0b0b14;
        font-family: 'Space Grotesk', sans-serif; font-weight: 700; margin-bottom: 10px;
      }
      .ls-step h3 { margin: 0 0 6px; font-size: 17px; color: #fff; font-family: 'Space Grotesk', sans-serif; }
      .ls-step p { margin: 0; font-size: 14px; line-height: 1.55; color: rgba(255,255,255,.62); }
      .ls-center { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; margin-top: 22px; }
      .ls-muted { font-size: 13px; color: rgba(255,255,255,.45); }
      .ls-muted a { color: #b3b8fb; }

      .ls-faq-wrap { max-width: 820px; }
      .ls-faq { display: grid; gap: 8px; }
      .ls-faq-item { border: 1px solid rgba(255,255,255,.08); border-radius: 14px; background: rgba(255,255,255,.03); overflow: hidden; }
      .ls-faq-item button {
        width: 100%; display: flex; align-items: center; gap: 12px; padding: 14px 16px;
        background: none; border: 0; color: #fff; text-align: left; cursor: pointer;
      }
      .ls-faq-item h3 { margin: 0; font-size: 15px; font-weight: 600; font-family: 'Space Grotesk', sans-serif; flex: 1; }
      .ls-faq-x { color: #7c83f7; font-size: 20px; line-height: 1; transition: transform .2s ease; }
      .ls-faq-item.open .ls-faq-x { transform: rotate(45deg); }
      .ls-faq-item p {
        margin: 0; padding: 0 16px; max-height: 0; overflow: hidden; font-size: 14px; line-height: 1.6;
        color: rgba(255,255,255,.65); transition: max-height .25s ease, padding .25s ease;
      }
      .ls-faq-item.open p { max-height: 400px; padding: 0 16px 14px; }

      .ls-hero-sub { max-width: 560px; margin: 12px 0 18px; font-size: 16px; line-height: 1.6; color: rgba(255,255,255,.68); }
      @media (prefers-reduced-motion: reduce) { .ls-card, .ls-faq-x, .ls-faq-item p { transition: none !important; } }
    `}</style>
  )
}
