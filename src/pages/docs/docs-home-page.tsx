import { useState } from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useSeo } from "@/lib/seo"
import { ArrowRight, MessageCircle, Search } from "lucide-react"
import { DocsShell } from "./docs-ui"
import { starSrc, SUPPORT_URL, useDocs } from "./docs-utils"

const QUEST = [
  { slug: "add-bot", icon: "new", t: "q1t", d: "q1d" },
  { slug: "dashboard", icon: "info", t: "q2t", d: "q2d" },
  { slug: "first-setup", icon: "goals-timers", t: "q3t", d: "q3d" },
] as const

const POPS = ["pop1", "pop2", "pop3", "pop4", "pop5"] as const

export default function DocsHomePage() {
  const { t } = useTranslation()
  const { content } = useDocs()
  const [pal, setPal] = useState({ open: false, q: "" })

  useSeo({ title: `${t("docs.navKb")} · Level UP`, description: t("docs.heroSub"), path: "/docs" })

  const total = content ? Object.keys(content.articles).length : 0

  return (
    <DocsShell content={content} active="kb" palette={{ ...pal, set: setPal }}>
      <section className="hero">
        <span className="eyebrow">{t("docs.heroEyebrow")}</span>
        <h1>
          {t("docs.heroTitle1")} <span className="goldt">{t("docs.heroTitle2")}</span>
        </h1>
        <p>{t("docs.heroSub")}</p>
        <button type="button" className="bigsearch" onClick={() => setPal({ open: true, q: "" })}>
          <Search className="ic" />
          <span>{t("docs.searchPh")}</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="pops">
          {POPS.map((k) => (
            <button key={k} type="button" className="tag soft" onClick={() => setPal({ open: true, q: t(`docs.${k}q`) })}>
              {t(`docs.${k}`)}
            </button>
          ))}
        </div>
        <svg className="horizon" viewBox="0 0 1180 120" aria-hidden="true" preserveAspectRatio="none">
          <defs>
            <linearGradient id="kbHz" x1="0" x2="1">
              <stop offset="0" stopColor="#FFDA78" stopOpacity="0" />
              <stop offset=".5" stopColor="#FFDA78" />
              <stop offset="1" stopColor="#FFDA78" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M10 110 Q590 -10 1170 110" stroke="url(#kbHz)" strokeWidth="2.5" opacity=".75" />
          <path d="M60 116 Q590 20 1120 116" stroke="#B4A6FF" strokeWidth="1.5" strokeDasharray="2 9" opacity=".5" />
          <path className="sp" d="M590 42l4 9 9 4-9 4-4 9-4-9-9-4 9-4z" />
          <path className="sp" d="M300 70l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" />
          <path className="sp" d="M880 70l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" />
        </svg>
      </section>

      <div className="wrap">
        <div className="questwrap">
          <div className="card quest">
            <div className="qhead">
              <img src={starSrc("new")} alt="" />
              <div>
                <span className="eyebrow">{t("docs.questEyebrow")}</span>
                <h2>{t("docs.questTitle")}</h2>
              </div>
              <div className="r">
                <span className="tag plain">{t("docs.questTime")}</span>
                <Link to="/docs/add-bot" className="btn sm">{t("docs.questStart")} <ArrowRight className="ic" /></Link>
              </div>
            </div>
            <div className="qtrack">
              <div className="qline xp"><span style={{ width: "0%" }} /></div>
              {QUEST.map((q, i) => (
                <div key={q.slug} className="qstep">
                  <div className="qnode">
                    <img src={starSrc(q.icon)} alt="" />
                    <span className="n">{i + 1}</span>
                  </div>
                  <b>{t(`docs.${q.t}`)}</b>
                  <span>{t(`docs.${q.d}`)}</span>
                  <Link to={`/docs/${q.slug}`} className="ghost">{t("docs.read")} <ArrowRight className="ic" /></Link>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="st">
          <div>
            <span className="eyebrow">{t("docs.catsEyebrow")}</span>
            <h2>{t("docs.catsTitle")}</h2>
          </div>
          {total > 0 && <span className="r tag plain">{t("docs.articles", { count: total })}</span>}
        </div>

        {content ? (
          <div className="cats">
            {content.categories.map((c) => (
              <div key={c.id} className="card cat">
                <div className="hd">
                  <img className="star" src={starSrc(c.icon)} alt="" />
                  <div>
                    <h3>{c.title}</h3>
                    <span className="cnt">{t("docs.articles", { count: c.slugs.length })}</span>
                  </div>
                </div>
                <p>{c.desc}</p>
                <ul>
                  {c.slugs.map((s) => {
                    const a = content.articles[s]
                    if (!a) return null
                    return (
                      <li key={s}>
                        <Link to={`/docs/${s}`}>
                          <ArrowRight className="ic" />
                          {a.title}
                          {a.plan === "premium" && <span className="pm">Premium</span>}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <div className="loading">…</div>
        )}

        <div className="help">
          <div className="card gold-card">
            <img className="star" src={starSrc("chat")} alt="" />
            <div>
              <b>{t("docs.helpSupportT")}</b>
              <span>{t("docs.helpSupportD")}</span>
              <a className="btn sm" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="ic" />
                {t("docs.helpSupportBtn")}
              </a>
            </div>
          </div>
          <div className="card">
            <img className="star" src={starSrc("info")} alt="" />
            <div>
              <b>{t("docs.helpCmdsT")}</b>
              <span>{t("docs.helpCmdsD")}</span>
              <Link className="ghost" to="/docs/commands">{t("docs.helpCmdsBtn")} <ArrowRight className="ic" /></Link>
            </div>
          </div>
          <div className="card">
            <img className="star" src={starSrc("faq")} alt="" />
            <div>
              <b>{t("docs.helpSilentT")}</b>
              <span>{t("docs.helpSilentD")}</span>
              <Link className="ghost" to="/docs/troubleshooting">{t("docs.helpSilentBtn")} <ArrowRight className="ic" /></Link>
            </div>
          </div>
        </div>
      </div>
    </DocsShell>
  )
}
