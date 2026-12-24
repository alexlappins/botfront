import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useSeo } from "@/lib/seo"
import { countAddClick } from "@/lib/source"
import { ArrowLeft, ArrowRight, ExternalLink, Link2, MessageCircle, Plus } from "lucide-react"
import { BlockView, DocsShell, Inline, WhereBox } from "./docs-ui"
import { BOT_INVITE, categoryOf, orderedSlugs, readingMinutes, starSrc, SUPPORT_URL, useDocs } from "./docs-utils"

export default function DocsArticlePage() {
  const { slug = "" } = useParams()
  const { hash } = useLocation()
  const { t } = useTranslation()
  const { content, translated } = useDocs()
  const [pal, setPal] = useState({ open: false, q: "" })
  const [menu, setMenu] = useState(false)
  const [cur, setCur] = useState(0)
  const [progress, setProgress] = useState(0)
  const mainRef = useRef<HTMLElement>(null)

  const article = content?.articles[slug]
  const cat = content && article ? categoryOf(content, slug) : undefined

  useSeo({
    title: article ? `${article.title} · Level UP` : "Level UP",
    description: (article?.lead ?? "").replace(/\[+([^\]]*)\]+(\([^)]*\))?/g, "$1").replace(/[*`]/g, ""),
    path: `/docs/${slug}`,
  })

  // New article: jump to the requested section, or to the top.
  useEffect(() => {
    if (!article) return
    const id = hash.slice(1)
    const el = id ? document.getElementById(id) : null
    if (el) el.scrollIntoView({ block: "start" })
    else window.scrollTo(0, 0)
  }, [article, hash])

  // Reading progress (XP bar) and the current section in the table of contents.
  useEffect(() => {
    if (!article) return
    function onScroll() {
      const main = mainRef.current
      if (!main) return
      const secs = Array.from(main.querySelectorAll<HTMLElement>("section.s"))
      let c = 0
      secs.forEach((s, i) => {
        if (s.getBoundingClientRect().top < 170) c = i
      })
      const end = main.getBoundingClientRect().bottom - window.innerHeight
      const total = main.offsetHeight - window.innerHeight
      const p = total > 0 ? 1 - Math.max(0, end) / total : 1
      setCur(c)
      setProgress(Math.min(1, Math.max(0, p)))
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [article])

  if (content && !article) {
    return (
      <DocsShell content={content} active="kb" palette={{ ...pal, set: setPal }}>
        <div className="card notfound">
          <img className="star" src={starSrc("faq")} alt="" style={{ width: 64, height: 64 }} />
          <h1>{t("docs.notFoundT")}</h1>
          <p style={{ color: "var(--soft)" }}>{t("docs.notFoundD")}</p>
          <p style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginTop: 18 }}>
            <button type="button" className="btn sm" onClick={() => setPal({ open: true, q: slug.replace(/-/g, " ") })}>{t("docs.search")}</button>
            <Link className="ghost" to="/docs">{t("docs.backHome")}</Link>
          </p>
        </div>
      </DocsShell>
    )
  }

  if (!content || !article) {
    return (
      <DocsShell content={content} active="kb" palette={{ ...pal, set: setPal }}>
        <div className="loading">…</div>
      </DocsShell>
    )
  }

  const order = orderedSlugs(content)
  const idx = order.indexOf(slug)
  const prev = idx > 0 ? content.articles[order[idx - 1]] : undefined
  const next = idx >= 0 && idx < order.length - 1 ? content.articles[order[idx + 1]] : undefined
  const nSec = article.sections.length
  const done = progress >= 0.99 ? nSec : Math.min(nSec, cur + 1)

  return (
    <DocsShell content={content} active={slug === "commands" ? "commands" : "kb"} onMenu={() => setMenu(true)} palette={{ ...pal, set: setPal }}>
      <div className="readbar">
        <span>{t("docs.readProgress")}</span>
        <div className="xp"><span style={{ width: `${Math.max(3, progress * 100)}%` }} /></div>
        <b>LVL {done} / {nSec}</b>
      </div>

      <div className="shell">
        {menu && <div className="side-back" onClick={() => setMenu(false)} />}
        <aside className={"side" + (menu ? " open" : "")} aria-label={t("docs.sections")}>
          {content.categories.map((c) => (
            <div key={c.id}>
              <div className="grp"><img src={starSrc(c.icon)} alt="" />{c.title}</div>
              {c.slugs.map((s) => {
                const a = content.articles[s]
                if (!a) return null
                return (
                  <Link key={s} to={`/docs/${s}`} className={s === slug ? "on" : ""} onClick={() => setMenu(false)}>
                    {a.title}
                    {a.plan === "premium" && <span className="pm">Premium</span>}
                  </Link>
                )
              })}
            </div>
          ))}
        </aside>

        <main className="art" ref={mainRef}>
          {!translated && <div className="untr">{t("docs.untranslated")}</div>}
          <div className="card ahead">
            <img className="star" src={starSrc(cat?.icon ?? "info")} alt="" />
            <div style={{ minWidth: 0 }}>
              <div className="crumb">
                <Link to="/docs">{t("docs.navKb")}</Link>
                <span>›</span>
                <span>{cat?.title}</span>
                <span>›</span>
                <b>{article.title}</b>
              </div>
              <h1>{article.title}</h1>
              <p className="lead"><Inline x={article.lead} /></p>
              <div className="tags">
                {article.plan === "free" && <span className="tag mint">{t("docs.free")}</span>}
                {article.plan === "premium" && <span className="tag">Premium</span>}
                {article.plan === "mixed" && (
                  <>
                    <span className="tag mint">{t("docs.free")}</span>
                    <span className="tag">{t("docs.partPremium")}</span>
                  </>
                )}
                <span className="tag plain">{t("docs.minRead", { count: readingMinutes(article) })}</span>
                {article.cta === "invite" && (
                  <a className="btn sm" href={BOT_INVITE} onClick={countAddClick} target="_blank" rel="noopener noreferrer"><Plus className="ic" />{t("docs.addToDiscord")}</a>
                )}
              </div>
            </div>
          </div>
          {article.panel && <WhereBox path={article.panel.path} to={article.panel.to} />}

          {article.sections.map((s, i) => (
            <section key={s.id} id={s.id} className="s">
              <h2 className="sh">
                <span className="n">{i + 1}</span>
                {s.title}
                <a className="anchor" href={`#${s.id}`} aria-label={t("docs.linkToSection")}><Link2 className="ic" /></a>
              </h2>
              {s.blocks.map((b, k) => <BlockView key={k} b={b} />)}
            </section>
          ))}

          <div className="foot">
            <a className="card" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
              <img src={starSrc("chat")} alt="" />
              <span>
                <small>{t("docs.notHelped")}</small>
                <b>{t("docs.askSupport")}</b>
              </span>
              <MessageCircle className="ic" style={{ marginLeft: "auto", color: "var(--gold)" }} />
            </a>
            {next ? (
              <Link className="card next" to={`/docs/${next.slug}`}>
                <span>
                  <small>{t("docs.next")}</small>
                  <b>{next.title}</b>
                </span>
                <ArrowRight className="ic" style={{ color: "var(--gold)" }} />
              </Link>
            ) : prev ? (
              <Link className="card" to={`/docs/${prev.slug}`}>
                <ArrowLeft className="ic" style={{ color: "var(--gold)" }} />
                <span>
                  <small>{t("docs.prev")}</small>
                  <b>{prev.title}</b>
                </span>
              </Link>
            ) : null}
          </div>
        </main>

        <aside className="toc">
          <span className="eyebrow">{t("docs.onPage")}</span>
          {article.sections.map((s, i) => (
            <a key={s.id} href={`#${s.id}`} className={"ti" + (i === cur ? " on" : i < cur ? " done" : "")}>
              <i />
              {s.title}
            </a>
          ))}
          {article.panel && (
            <div className="card">
              <img src="/brand/star-up.svg" alt="" />
              <b>{t("docs.setupNow")}</b>
              <span>{t("docs.setupNowSub")}</span>
              <Link to={article.panel.to} className="btn sm"><ExternalLink className="ic" />{article.panel.path[article.panel.path.length - 1]}</Link>
            </div>
          )}
        </aside>
      </div>
    </DocsShell>
  )
}
