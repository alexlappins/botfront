import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ExternalLink, Menu, MoreHorizontal, Search } from "lucide-react"
import { useAuth } from "@/contexts/auth-context"
import { LanguageSwitcher } from "@/components/language-switcher"
import { PublicTheme, SiteFooter, SiteNavLinks } from "@/components/public-shell"
import type { Block, DocsContent } from "./content/types"
import { buildIndex, norm, search, starSrc, stem, STOP, type Hit } from "./docs-utils"
import "./docs.css"

// ── inline markup ───────────────────────────────────────

const TOKEN = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g

export function Inline({ x }: { x: string }) {
  const parts = x.split(TOKEN)
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null
        if (p.startsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>
        if (p.startsWith("`")) return <code key={i} className="cmd">{p.slice(1, -1)}</code>
        if (p.startsWith("[[")) return <span key={i} className="ui">{p.slice(2, -2)}</span>
        const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p)
        if (m) {
          const [, label, href] = m
          return href.startsWith("/") ? (
            <Link key={i} to={href} className="lnk">{label}</Link>
          ) : (
            <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="lnk">{label}</a>
          )
        }
        return <Fragment key={i}>{p}</Fragment>
      })}
    </>
  )
}

// ── blocks ──────────────────────────────────────────────

const CALL_ICON = { tip: "info", warn: "alerts", prem: "new" } as const

export function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case "p":
      return <p><Inline x={b.x} /></p>
    case "h":
      return <h3 className="bh">{b.x}</h3>
    case "ul":
      return <ul className="bl">{b.items.map((x, i) => <li key={i}><Inline x={x} /></li>)}</ul>
    case "ol":
      return <ol className="bl">{b.items.map((x, i) => <li key={i}><Inline x={x} /></li>)}</ol>
    case "steps":
      return (
        <ol className="steps">
          {b.items.map((s, i) => (
            <li key={i}>
              <span className="sn">{i + 1}</span>
              <div className="card sc"><b>{s.b}</b><Inline x={s.x} /></div>
            </li>
          ))}
        </ol>
      )
    case "call":
      return (
        <div className={`call ${b.k}`}>
          <img src={starSrc(CALL_ICON[b.k])} alt="" />
          <div><b>{b.b}</b><Inline x={b.x} /></div>
        </div>
      )
    case "table":
      return (
        <div className="card tblw">
          <table className="tbl">
            <thead><tr>{b.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>
                      {j === 0 && b.icons?.[i] ? (
                        <span className="src"><img src={starSrc(b.icons[i]!)} alt="" /><Inline x={c} /></span>
                      ) : (
                        <Inline x={c} />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case "cards":
      return (
        <div className="mode">
          {b.items.map((c, i) => (
            <div key={i} className="card">
              <b>{c.b}</b>
              <Inline x={c.x} />
              {c.chips && (
                <div className="chips">
                  {c.chips.map((ch, k) => (
                    <span key={k} className={"rl" + (ch.gone ? " gone" : "")} style={{ ["--c" as string]: ch.c }}>{ch.n}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )
    case "cmds":
      return (
        <div className="cmds">
          {b.items.map((c, i) => (
            <div key={i} className="card">
              <code className="cmd">{c.c}</code>
              <div><Inline x={c.x} /></div>
              <span className="who">{c.who}</span>
            </div>
          ))}
        </div>
      )
    case "vars":
      return <VarsBlock items={b.items} />
    case "faq":
      return (
        <div className="faq">
          {b.items.map((f, i) => (
            <details key={i} className="card">
              <summary><img src={starSrc("faq")} alt="" />{f.q}</summary>
              <ol>{f.a.map((x, k) => <li key={k}><Inline x={x} /></li>)}</ol>
            </details>
          ))}
        </div>
      )
    case "levels": {
      const max = Math.max(...b.rows.map((r) => r[1]))
      return (
        <div className="card lvls">
          {b.rows.map(([l, v]) => (
            <div key={l} className="row">
              <small>{l} → {l + 1}</small>
              <div className="xp"><span style={{ width: `${Math.max(4, (v / max) * 100)}%` }} /></div>
              <b>{v.toLocaleString()}</b>
            </div>
          ))}
          <p className="note"><Inline x={b.note} /></p>
        </div>
      )
    }
    case "where":
      return <WhereBox path={b.path} to={b.to} />
  }
}

function VarsBlock({ items }: { items: { k: string; x: string }[] }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState<string | null>(null)
  function copy(k: string) {
    navigator.clipboard?.writeText(k).then(
      () => {
        setCopied(k)
        window.setTimeout(() => setCopied(null), 1400)
      },
      () => undefined,
    )
  }
  return (
    <div className="vars">
      {items.map((v) => (
        <div key={v.k}>
          <button type="button" className="cmd copy" title={t("docs.copy")} onClick={() => copy(v.k)}>
            {copied === v.k ? t("docs.copied") : v.k}
          </button>
          <span>{v.x}</span>
        </div>
      ))}
    </div>
  )
}

export function WhereBox({ path, to }: { path: string[]; to: string }) {
  const { t } = useTranslation()
  return (
    <div className="where">
      <span>{t("docs.where")}</span>
      <span className="path">
        {path.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <span aria-hidden>›</span>}
            <span className="ui">{p}</span>
          </Fragment>
        ))}
      </span>
      <Link to={to} className="btn sm"><ExternalLink className="ic" />{t("docs.openInPanel")}</Link>
    </div>
  )
}

// ── search palette ──────────────────────────────────────

function Highlight({ text, q }: { text: string; q: string }) {
  const words = norm(q).split(" ").filter((w) => w.length > 1 && !STOP.has(w)).map(stem)
  if (!words.length) return <>{text}</>
  const alt = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
  const re = new RegExp(`(?<![\\p{L}\\p{N}])((?:${alt})[\\p{L}\\p{N}]*)`, "giu")
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}</>
}

export function SearchPalette({ content, initial, onClose }: { content: DocsContent; initial: string; onClose: () => void }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const index = useMemo(() => buildIndex(content), [content])
  const [q, setQ] = useState(initial)
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const hits: Hit[] = useMemo(() => {
    if (q.trim()) return search(index, q)
    const popular = ["add-bot", "leveling", "welcome", "stream-alerts", "security", "bot-permissions", "troubleshooting"]
    return popular
      .map((s) => content.articles[s])
      .filter(Boolean)
      .map((a) => {
        const cat = content.categories.find((c) => c.slugs.includes(a.slug))!
        return { slug: a.slug, title: a.title, context: cat.title, icon: cat.icon, score: 0 }
      })
  }, [q, index, content])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function go(h: Hit | undefined) {
    if (!h) return
    onClose()
    nav(`/docs/${h.slug}${h.section ? `#${h.section}` : ""}`)
  }

  return (
    <div className="pal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pbox" role="dialog" aria-modal="true" aria-label={t("docs.search")}>
        <div className="pin">
          <Search className="ic" />
          <input
            ref={inputRef}
            id="kb-search"
            value={q}
            placeholder={t("docs.palPh")}
            autoComplete="off"
            onChange={(e) => {
              setQ(e.target.value)
              setSel(0)
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setSel((s) => Math.min(s + 1, hits.length - 1))
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                setSel((s) => Math.max(s - 1, 0))
              } else if (e.key === "Enter") {
                go(hits[sel])
              } else if (e.key === "Escape") {
                onClose()
              }
            }}
          />
          <span className="tag plain">Esc</span>
        </div>
        <div className="pres">
          {!q.trim() && <div className="eyebrow" style={{ padding: "6px 14px 8px" }}>{t("docs.popular")}</div>}
          {hits.length ? (
            hits.map((h, i) => (
              <a
                key={`${h.slug}#${h.section ?? ""}`}
                href={`/docs/${h.slug}${h.section ? `#${h.section}` : ""}`}
                className={i === sel ? "sel" : ""}
                onMouseEnter={() => setSel(i)}
                onClick={(e) => {
                  e.preventDefault()
                  go(h)
                }}
              >
                <img src={starSrc(h.icon)} alt="" />
                <span style={{ minWidth: 0 }}>
                  <span className="k">{h.context}</span>
                  <b><Highlight text={h.title} q={q} /></b>
                  {h.snippet && <small><Highlight text={h.snippet} q={q} /></small>}
                </span>
              </a>
            ))
          ) : (
            <div className="none">
              {t("docs.palNone")} <a className="lnk" href="https://discord.gg/c55pxXKAtp" target="_blank" rel="noopener noreferrer">{t("docs.askSupport")}</a>
            </div>
          )}
        </div>
        <div className="pfoot">
          <span>{t("docs.palSelect")}</span>
          <span>{t("docs.palOpen")}</span>
          <span style={{ marginLeft: "auto" }}>{t("docs.palHint")}</span>
        </div>
      </div>
    </div>
  )
}

// ── shell (top bar + palette) ───────────────────────────

export function DocsShell({
  content,
  onMenu,
  children,
  palette,
}: {
  content: DocsContent | null
  /** Kept for callers; the site menu marks "Help" as current on every docs page. */
  active?: "kb" | "commands"
  onMenu?: () => void
  children: ReactNode
  palette: { open: boolean; q: string; set: (o: { open: boolean; q: string }) => void }
}) {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { set } = palette

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        set({ open: true, q: "" })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [set])

  return (
    <div className="kb">
      <header className="top">
        {onMenu && (
          <button type="button" className="menu-btn" aria-label={t("docs.sections")} onClick={onMenu}>
            <Menu className="ic" />
          </button>
        )}
        <Link to="/" className="brand">
          <img src="/brand/star-up.svg" alt="" />
          <span>
            <span className="nm">Level <b>UP</b></span>
            <span className="sub">{t("docs.brandSub")}</span>
          </span>
        </Link>
        <nav className="tnav">
          <SiteNavLinks current="help" className="" />
        </nav>
        <button type="button" className="tsearch" aria-label={t("docs.search")} onClick={() => set({ open: true, q: "" })}>
          <Search className="ic" />
          <span>{t("docs.search")}</span>
          <kbd>Ctrl K</kbd>
        </button>
        <span className="lang-wrap"><LanguageSwitcher /></span>
        <Link to={user ? "/dashboard" : "/login"} className="btn sm open-panel">
          <ExternalLink className="ic" />
          <span>{t("docs.openPanel")}</span>
        </Link>
        <details className="sitemenu">
          <summary aria-label={t("docs.siteMenu")}>
            <MoreHorizontal className="ic" />
          </summary>
          <div className="sitemenu-pop">
            <SiteNavLinks current="help" className="" />
          </div>
        </details>
      </header>
      {children}
      <div className="pb">
        <PublicTheme />
        <SiteFooter />
      </div>
      {palette.open && content && <SearchPalette content={content} initial={palette.q} onClose={() => set({ open: false, q: "" })} />}
    </div>
  )
}
