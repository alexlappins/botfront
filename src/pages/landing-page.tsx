import { BOT_INVITE_HREF, countAddClick } from "@/lib/source"
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react"
import { Link, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { MonitorPlay, Twitch, Youtube } from "lucide-react"
import { TikTokIcon } from "@/components/tiktok-icon"
import { useAuth } from "@/contexts/auth-context"
import { PublicShell } from "@/components/public-shell"
import { Starfield } from "@/components/starfield"
import { useSeo } from "@/lib/seo"
import { getStoreTemplates } from "@/lib/api"
import type { StoreTemplateProduct } from "@/lib/api"
import { faqJsonLd, organizationJsonLd, useFaqItems } from "@/pages/landing-sections"

/**
 * Public landing at `/` — Level UP brand-kit design (starry violet sky, gold
 * pill buttons, real bot-rendered cards as product shots). Copy lives under
 * `lb.*` in the locale files; FAQ reuses `landing.faq.items` (also emitted as
 * JSON-LD for SEO).
 */

const ICON = (n: string) => `/brand/icons/${n}.svg`
const BOT = "/brand/apple-touch-icon.png"
const LANGS = ["en", "uk", "ru", "es", "pt"]

const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

function useReveal(dep: unknown) {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>(".lb .rv:not(.in)")
    if (typeof IntersectionObserver === "undefined" || reduceMotion()) {
      els.forEach((el) => el.classList.add("in"))
      return
    }
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in")
            io.unobserve(e.target)
          }
        }),
      { threshold: 0.12 },
    )
    els.forEach((el, i) => {
      el.style.transitionDelay = `${(i % 4) * 70}ms`
      io.observe(el)
    })
    return () => io.disconnect()
  }, [dep])
}

function Check() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

function Arrow() {
  return (
    <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

/** Twinkling, slowly rising stars behind the hero. Pauses off-screen. */
function Hero({ addHref, dashHref }: { addHref: string; dashHref: string | null }) {
  const { t } = useTranslation()
  const win = useRef<HTMLDivElement>(null)
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || reduceMotion() || !win.current) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    win.current.style.transform = `rotateY(${-9 + x * 10}deg) rotateX(${5 - y * 8}deg)`
  }
  const onLeave = () => {
    if (win.current) win.current.style.transform = ""
  }
  const trust = t("lb.hero.trust", { returnObjects: true }) as string[]
  return (
    <section className="hero">
      <div className="hero-bg" />
      <div className="hero-veil" />
      <Starfield />
      <div className="wrap">
        <div className="rv">
          <Link to="/#platforms" className="pill">
            <span className="tag">{t("lb.hero.pillTag")}</span> {t("lb.hero.pill")}
          </Link>
          <h1>
            {t("lb.hero.title1")}
            <br />
            <span className="gold">{t("lb.hero.title2")}</span>
          </h1>
          <p className="lead">{t("lb.hero.sub")}</p>
          <div className="cta">
            <a className="pb-btn" href={addHref} onClick={countAddClick} target="_blank" rel="noopener noreferrer">
              {t("lb.hero.cta")} <Arrow />
            </a>
            <Link className="pb-ghost" to={dashHref ?? "/shop"}>
              {dashHref ? t("common.openDashboard") : t("lb.hero.cta2")}
            </Link>
          </div>
          <div className="trust">
            {Array.isArray(trust) &&
              trust.map((x) => (
                <span key={x}>
                  <Check />
                  {x}
                </span>
              ))}
          </div>
        </div>

        <div className="stage rv" onPointerMove={onMove} onPointerLeave={onLeave}>
          <div className="window" ref={win}>
            <div className="wside" aria-hidden="true">
              <div className="srv">
                <img src={BOT} alt="" />
                Cozy Star Field
              </div>
              <div className="cat">{t("lb.mock.catWelcome")}</div>
              <div className="ch"># welcome</div>
              <div className="ch"># rules</div>
              <div className="cat">{t("lb.mock.catStream")}</div>
              <div className="ch on"># going-live</div>
              <div className="ch"># clips</div>
              <div className="cat">{t("lb.mock.catCommunity")}</div>
              <div className="ch"># general</div>
              <div className="ch"># level-up</div>
              <div className="ch">🔊 Lounge</div>
            </div>
            <div className="wmain">
              <div className="wtop">
                # going-live <span>· {t("lb.mock.alerts")}</span>
              </div>
              <div className="msg">
                <img src={BOT} alt="" />
                <div>
                  <div className="who">
                    Level UP <span className="app">APP</span>
                    <small>{t("lb.mock.today", { time: "20:00" })}</small>
                  </div>
                  <p>
                    <span className="mention">@Stream alerts</span> {t("lb.mock.live", { name: "LunaPlays" })}
                  </p>
                  <img className="card" src="/brand/live-sample.jpg" alt={t("lb.mock.liveAlt")} />
                </div>
              </div>
              <div className="msg">
                <img src={BOT} alt="" />
                <div>
                  <div className="who">
                    Level UP <span className="app">APP</span>
                    <small>{t("lb.mock.today", { time: "20:14" })}</small>
                  </div>
                  <p>
                    ✨ <span className="mention">@nova</span> {t("lb.mock.level", { level: 12 })}
                  </p>
                  <img className="card" src="/brand/levelup-sample.jpg" alt={t("lb.mock.levelAlt")} />
                </div>
              </div>
            </div>
          </div>
          <div className="float f1" aria-hidden="true">
            <img src={ICON("star-goals-timers")} alt="" />
            <div>
              <b>+18 XP</b>
              {t("lb.mock.xpFor")}
            </div>
          </div>
          <div className="float f2" aria-hidden="true">
            <img src={ICON("star-alerts")} alt="" />
            <div>
              <b>{t("lb.mock.raidT")}</b>
              {t("lb.mock.raidD")}
            </div>
          </div>
          <div className="float f3" aria-hidden="true">
            <div className="row">
              <b>{t("lb.mock.goalT")}</b>
              <span className="pct">84%</span>
            </div>
            <div className="mini-xp">
              <i />
            </div>
            <span style={{ fontSize: 12 }}>{t("lb.mock.goalD")}</span>
          </div>
        </div>
      </div>
    </section>
  )
}

function Marquee() {
  const { t } = useTranslation()
  const names = t("lb.marquee", { returnObjects: true }) as string[]
  const icons = [
    "star-new",
    "star-goals-timers",
    "star-stream-scenes",
    "star-new",
    "star-stream-scenes",
    "star-chat",
    "star-alerts",
    "star-reviews",
    "star-chat-games",
    "star-info",
    "star-chat",
    "star-overlays",
    "star-faq",
  ]
  if (!Array.isArray(names)) return null
  const row = (pre: string) =>
    names.map((n, i) => (
      <span key={pre + i}>
        <img src={ICON(icons[i % icons.length])} alt="" />
        {n}
      </span>
    ))
  return (
    <div className="strip" aria-hidden="true">
      <div className="track">
        {row("a")}
        {row("b")}
      </div>
    </div>
  )
}

const PLATFORMS = [
  { id: "twitch", name: "Twitch", icon: Twitch, img: "/brand/twitch-sample.jpg", doc: "stream-alerts" },
  { id: "youtube", name: "YouTube", icon: Youtube, img: "/brand/youtube-sample.jpg", doc: "youtube" },
  { id: "kick", name: "Kick", icon: MonitorPlay, img: "/brand/kick-sample.jpg", doc: "kick" },
  { id: "tiktok", name: "TikTok", icon: TikTokIcon, img: "/brand/tiktok-sample.jpg", doc: "tiktok", soon: true },
]

/** Four platforms, each with a card the bot really draws. TikTok: drop `soon` once the app is approved. */
function Platforms() {
  const { t } = useTranslation()
  return (
    <section id="platforms">
      <div className="wrap">
        <div className="shead rv">
          <div>
            <span className="eyebrow">{t("lb.platforms.eyebrow")}</span>
            <h2>
              {t("lb.platforms.title1")}
              <br />
              <span className="gold">{t("lb.platforms.title2")}</span>
            </h2>
          </div>
          <p className="lead">{t("lb.platforms.sub")}</p>
        </div>
        <div className="plats">
          {PLATFORMS.map((p) => (
            <Link key={p.id} to={`/docs/${p.doc}`} className={`plat rv ${p.id}`}>
              <div className="shotbox">
                <img src={p.img} alt={t("lb.platforms.alt", { name: p.name })} loading="lazy" decoding="async" />
              </div>
              <div className="hd">
                <span className="logo">
                  <p.icon className="ic" aria-hidden="true" />
                </span>
                <h3>{p.name}</h3>
                {p.soon && <span className="soon">{t("lb.platforms.soon")}</span>}
              </div>
              <p>{t(`lb.platforms.items.${p.id}.d`)}</p>
              <div className="ft">
                <span className="free">
                  <Check />
                  {t(`lb.platforms.items.${p.id}.f`)}
                </span>
                <span className="more">
                  {t("lb.platforms.more")} <Arrow />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

function Tile({ cls, icon, title, children }: { cls: string; icon: string; title: string; children: ReactNode }) {
  const onMove = (e: RPointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`)
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`)
  }
  return (
    <article className={`tile rv ${cls}`} onPointerMove={onMove}>
      <div className="hd">
        <img src={ICON(icon)} alt="" />
        <h3>{title}</h3>
      </div>
      {children}
    </article>
  )
}

function Features() {
  const { t } = useTranslation()
  const roles = t("lb.features.roles.chips", { returnObjects: true }) as string[]
  const [on, setOn] = useState<boolean[]>(() => (Array.isArray(roles) ? roles.map((_, i) => i === 1) : []))
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto || reduceMotion()) return
    const id = window.setInterval(() => {
      setOn((cur) => {
        if (!cur.length) return cur
        const k = Math.floor(Math.random() * cur.length)
        return cur.map((v, i) => (i === k ? !v : v))
      })
    }, 1600)
    return () => window.clearInterval(id)
  }, [auto])
  const feed = t("lb.features.logs.feed", { returnObjects: true }) as [string, string][]
  return (
    <section id="features" className="sky">
      <div className="wrap">
        <div className="shead rv">
          <div>
            <span className="eyebrow">{t("lb.features.eyebrow")}</span>
            <h2>
              {t("lb.features.title1")}
              <br />
              <span className="gold">{t("lb.features.title2")}</span>
            </h2>
          </div>
          <p className="lead">{t("lb.features.sub")}</p>
        </div>
        <div className="bento">
          <Tile cls="w3" icon="star-goals-timers" title={t("lb.features.levels.t")}>
            <p>{t("lb.features.levels.d")}</p>
            <img className="shot" src="/brand/levelup-sample.jpg" alt={t("lb.mock.levelAlt")} loading="lazy" />
          </Tile>
          <Tile cls="w3" icon="star-reviews" title={t("lb.features.goals.t")}>
            <p>{t("lb.features.goals.d")}</p>
            <img className="shot" src="/brand/goal-sample-board.jpg" alt={t("lb.features.goals.t")} loading="lazy" />
          </Tile>
          <Tile cls="" icon="star-new" title={t("lb.features.welcome.t")}>
            <p>{t("lb.features.welcome.d")}</p>
            <img className="shot" src="/brand/goal-sample-ticket.jpg" alt={t("lb.features.welcome.t")} loading="lazy" />
          </Tile>
          <Tile cls="" icon="star-chat-games" title={t("lb.features.roles.t")}>
            <p>{t("lb.features.roles.d")}</p>
            <div className="rolebtns">
              {Array.isArray(roles) &&
                roles.map((r, i) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={!!on[i]}
                    onClick={() => {
                      setAuto(false)
                      setOn((cur) => cur.map((v, k) => (k === i ? !v : v)))
                    }}
                  >
                    {r}
                  </button>
                ))}
            </div>
          </Tile>
          <Tile cls="" icon="star-overlays" title={t("lb.features.persona.t")}>
            <p>{t("lb.features.persona.d")}</p>
            <div className="persona">
              <img src="/brand/star-up.svg" alt="" />
              <div>
                <div className="who">
                  Starlight <span className="app">APP</span>
                </div>
                <p>{t("lb.features.persona.msg", { user: "@nova" })}</p>
              </div>
            </div>
          </Tile>
          <Tile cls="w6 split" icon="star-info" title={t("lb.features.logs.t")}>
            <p>{t("lb.features.logs.d")}</p>
            <div className="feed">
              {Array.isArray(feed) &&
                feed.map(([b, rest]) => (
                  <div key={b}>
                    <b>{b}</b> {rest}
                  </div>
                ))}
            </div>
          </Tile>
        </div>
      </div>
    </section>
  )
}

type TlStep = { time: string; t: string; d: string; cap: string }

function Streamers() {
  const { t } = useTranslation()
  const steps = t("lb.streamers.steps", { returnObjects: true }) as TlStep[]
  const events = t("lb.streamers.events", { returnObjects: true }) as { t: string; d: string }[]
  const imgs = ["/brand/live-sample.jpg", "", "/brand/levelup-sample.jpg", "/brand/goal-sample-win.jpg"]
  const icons = ["star-stream-scenes", "star-alerts", "star-goals-timers", "star-new"]
  const [i, setI] = useState(0)
  const [auto, setAuto] = useState(true)
  const n = Array.isArray(steps) ? steps.length : 0
  useEffect(() => {
    if (!auto || !n || reduceMotion()) return
    const id = window.setInterval(() => setI((v) => (v + 1) % n), 3800)
    return () => window.clearInterval(id)
  }, [auto, n])
  if (!n) return null
  const colors = ["#B4A6FF", "#FFDA78", "#8DDAC5"]
  const times = ["20:42", "20:47", "20:51"]
  return (
    <section id="streamers">
      <div className="wrap stream">
        <div className="rv">
          <span className="eyebrow">{t("lb.streamers.eyebrow")}</span>
          <h2>
            {t("lb.streamers.title1")}
            <br />
            <span className="gold">{t("lb.streamers.title2")}</span>
          </h2>
          <p className="lead" style={{ marginTop: 18 }}>
            {t("lb.streamers.sub")}
          </p>
          <div className="timeline">
            {steps.map((s, k) => (
              <button
                type="button"
                key={s.t}
                className={"tl" + (k === i ? " on" : "")}
                aria-pressed={k === i}
                onClick={() => {
                  setAuto(false)
                  setI(k)
                }}
              >
                <span className="dot">
                  <img src={ICON(icons[k % icons.length])} alt="" />
                </span>
                <div>
                  <small>{s.time}</small>
                  <b>{s.t}</b>
                  <span>{s.d}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
        <div className="screen rv">
          <div className="bar">
            <i />
            <i />
            <i />
          </div>
          {imgs[i] ? (
            <img key={i} className="view" src={imgs[i]} alt={steps[i].t} loading="lazy" />
          ) : (
            <div key={i} className="evs view">
              {Array.isArray(events) &&
                events.map((e, k) => (
                  <div className="ev" key={e.t}>
                    <img src={BOT} alt="" />
                    <div>
                      <div className="who">
                        Level UP <span className="app">APP</span>
                        <small>{times[k]}</small>
                      </div>
                      <div className="emb" style={{ ["--c" as string]: colors[k % 3] }}>
                        <b>{e.t}</b>
                        <span>{e.d}</span>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}
          <div className="cap">
            <img src={ICON("star-info")} alt="" />
            <span>{steps[i].cap}</span>
          </div>
        </div>
      </div>
    </section>
  )
}

function Security() {
  const { t } = useTranslation()
  const items = t("lb.security.items", { returnObjects: true }) as { t: string; d: string }[]
  return (
    <section id="security" className="sky">
      <div className="wrap sec">
        <div className="rv">
          <div className="radar" aria-hidden="true">
            <span className="ring" style={{ inset: "16%" }} />
            <span className="ring" style={{ inset: "32%" }} />
            <span className="sweep" />
            <span className="blip" style={{ left: "24%", top: "30%" }} />
            <span className="blip" style={{ left: "70%", top: "62%", animationDelay: ".8s" }} />
            <span className="blip g" style={{ left: "62%", top: "22%", animationDelay: "1.4s" }} />
            <span className="blip" style={{ left: "30%", top: "72%", animationDelay: "2s" }} />
            <div className="core">
              <img src={ICON("star-alerts")} alt="" />
            </div>
          </div>
        </div>
        <div className="rv">
          <span className="eyebrow">{t("lb.security.eyebrow")}</span>
          <h2>
            {t("lb.security.title1")}
            <br />
            <span className="gold">{t("lb.security.title2")}</span>
          </h2>
          <p className="lead" style={{ marginTop: 18 }}>
            {t("lb.security.sub")}
          </p>
          <div className="shield">
            {Array.isArray(items) &&
              items.map((x) => (
                <div className="sh" key={x.t}>
                  <b>
                    <i />
                    {x.t}
                  </b>
                  <span>{x.d}</span>
                </div>
              ))}
          </div>
          <div className="alert">
            <img src={ICON("star-alerts")} alt="" />
            <div>
              <b>{t("lb.security.alertT")}</b>
              <span>{t("lb.security.alertD")}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function Dashboard({ lang }: { lang: string }) {
  const { t } = useTranslation()
  const stats = t("lb.dash.stats", { returnObjects: true }) as string[]
  const nums = [34, 9, 33, 5]
  const shot = LANGS.includes(lang) ? lang : "en"
  return (
    <section className="dash">
      <div className="glow" />
      <div className="wrap">
        <div className="rv">
          <span className="eyebrow">{t("lb.dash.eyebrow")}</span>
          <h2>
            {t("lb.dash.title1")}
            <br />
            <span className="gold">{t("lb.dash.title2")}</span>
          </h2>
          <p className="lead">{t("lb.dash.sub")}</p>
        </div>
        <div className="browser rv">
          <div className="top">
            <i />
            <i />
            <i />
            <span>lvl-up.bot/leveling</span>
          </div>
          <img src={`/brand/landing/panel-${shot}.webp`} alt={t("lb.dash.alt")} loading="lazy" width={1440} height={900} />
        </div>
        <div className="stats">
          {Array.isArray(stats) &&
            stats.map((s, k) => (
              <div className="stat rv" key={s}>
                <b className="gold">{nums[k]}</b>
                <span>{s}</span>
              </div>
            ))}
        </div>
      </div>
    </section>
  )
}

function Steps() {
  const { t } = useTranslation()
  const steps = t("lb.how.steps", { returnObjects: true }) as { t: string; d: string }[]
  const icons = ["star-new", "star-info", "star-goals-timers"]
  return (
    <section>
      <div className="wrap">
        <div className="shead center rv">
          <div>
            <span className="eyebrow">{t("lb.how.eyebrow")}</span>
            <h2>
              {t("lb.how.title1")} <span className="gold">{t("lb.how.title2")}</span>
            </h2>
          </div>
        </div>
        <div className="steps">
          {Array.isArray(steps) &&
            steps.map((s, k) => (
              <div className="step rv" key={s.t}>
                <div className="node">
                  <img src={ICON(icons[k])} alt="" />
                  <i>{k + 1}</i>
                </div>
                <b>{s.t}</b>
                <span>{s.d}</span>
              </div>
            ))}
        </div>
      </div>
    </section>
  )
}

function Shop() {
  const { t } = useTranslation()
  const [items, setItems] = useState<StoreTemplateProduct[]>([])
  useEffect(() => {
    let live = true
    getStoreTemplates({ limit: 7 })
      .then((res) => live && setItems(res.items.slice(0, 7)))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [])
  useReveal(items.length)
  return (
    <section id="shop" className="sky">
      <div className="wrap">
        <div className="shead rv">
          <div>
            <span className="eyebrow">{t("lb.shop.eyebrow")}</span>
            <h2>
              {t("lb.shop.title1")}
              <br />
              <span className="gold">{t("lb.shop.title2")}</span>
            </h2>
          </div>
          <p className="lead">{t("lb.shop.sub")}</p>
        </div>
        <div className="shop">
          {items.map((p) => {
            const cover = p.coverImageUrl ?? p.screenshots?.[0] ?? p.iconUrl ?? null
            return (
              <Link key={p.id ?? p.templateId} to={`/shop/${p.slug ?? p.id}`} className="prod rv">
                <div className="cv">{cover && <img src={cover} alt="" loading="lazy" decoding="async" />}</div>
                <div className="bd">
                  <b>{p.name}</b>
                </div>
              </Link>
            )
          })}
          <Link to="/shop" className="prod all rv">
            <div className="more">
              <div>
                <img src={ICON("star-overlays")} alt="" />
                <b>{t("lb.shop.all")}</b>
                <span>{t("lb.shop.allSub")}</span>
              </div>
            </div>
          </Link>
        </div>
        <Link to="/custom-server" className="custom-cta rv">
          <img src={ICON("star-stream-scenes")} alt="" />
          <div>
            <b>{t("lb.shop.customTitle")}</b>
            <span>{t("lb.shop.customSub")}</span>
          </div>
          <span className="pb-btn sm">{t("lb.shop.customBtn")}</span>
        </Link>
      </div>
    </section>
  )
}

function Plans({ addHref }: { addHref: string }) {
  const { t } = useTranslation()
  const free = t("lb.plans.free", { returnObjects: true }) as string[]
  const pro = t("lb.plans.premium", { returnObjects: true }) as string[]
  return (
    <section id="plans">
      <div className="wrap">
        <div className="shead center rv">
          <div>
            <span className="eyebrow">{t("landing.plans.eyebrow")}</span>
            <h2>
              {t("lb.plans.title1")} <span className="gold">{t("lb.plans.title2")}</span>
            </h2>
          </div>
        </div>
        <div className="plans">
          <div className="plan rv">
            <h3>
              <img src={ICON("star-info")} alt="" />
              Free
            </h3>
            <div className="price">
              <b>$0</b>
              <small>{t("lb.plans.forever")}</small>
            </div>
            <ul>
              {Array.isArray(free) &&
                free.map((x) => (
                  <li key={x}>
                    <Check />
                    {x}
                  </li>
                ))}
            </ul>
            <a className="pb-ghost" href={addHref} onClick={countAddClick} target="_blank" rel="noopener noreferrer">
              {t("common.addToDiscord")}
            </a>
          </div>
          <div className="plan pro rv">
            <h3>
              <img src="/brand/star-up.svg" alt="" />
              Premium
            </h3>
            <div className="price">
              <b>$5.99</b>
              <small>{t("landing.plans.perMonth")}</small>
            </div>
            <ul>
              {Array.isArray(pro) &&
                pro.map((x) => (
                  <li key={x}>
                    <Check />
                    {x}
                  </li>
                ))}
            </ul>
            <Link className="pb-btn" to="/pricing">
              {t("landing.plans.getPremium")}
            </Link>
            <Link className="allf" to="/pricing">
              {t("lb.plans.compare")}
            </Link>
          </div>
        </div>
        <p className="plans-foot">{t("landing.plans.footnote")}</p>
      </div>
    </section>
  )
}

function Faq({ items }: { items: { q: string; a: string }[] }) {
  const { t } = useTranslation()
  return (
    <section id="faq" className="sky">
      <div className="wrap">
        <div className="shead center rv">
          <div>
            <span className="eyebrow">{t("landing.faq.eyebrow")}</span>
            <h2>{t("landing.faq.title")}</h2>
          </div>
        </div>
        <div className="faq">
          {items.map((it, k) => (
            <details key={it.q} open={k === 0}>
              <summary>{it.q}</summary>
              <p>{it.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

export function LandingPage() {
  const { user } = useAuth()
  const { t, i18n } = useTranslation()
  const faqItems = useFaqItems()
  useSeo({
    title: t("landing.seo.title"),
    description: t("landing.seo.description"),
    path: "/",
    jsonLd: [organizationJsonLd(), faqJsonLd(faqItems)],
  })
  const lang = (i18n.resolvedLanguage || i18n.language || "en").slice(0, 2)
  useReveal(lang)

  // Menu links point at "/#section" from every page; scroll there on arrival.
  const { hash } = useLocation()
  useEffect(() => {
    if (!hash) return
    const id = window.setTimeout(() => {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth" })
    }, 60)
    return () => window.clearTimeout(id)
  }, [hash])

  const botInvite = BOT_INVITE_HREF
  const loginHref = "/api/auth/discord"
  const dashboardHref = user?.role === "admin" ? "/server-templates" : "/dashboard"

  return (
    <PublicShell activeNav="home" overlay>
      <div className="lb">
        <Hero addHref={botInvite} dashHref={user ? dashboardHref : null} />
        <Marquee />
        <Platforms />
        <Features />
        <Streamers />
        <Security />
        <Dashboard lang={lang} />
        <Steps />
        <Shop />
        <Plans addHref={botInvite} />
        <Faq items={faqItems} />
        <section className="final">
          <div className="wrap">
            <img className="big" src="/brand/star-up.svg" alt="" />
            <h2>
              {t("lb.final.title1")} <span className="gold">{t("lb.final.title2")}</span>
            </h2>
            <p className="lead">{t("lb.final.sub")}</p>
            <div className="cta">
              <a className="pb-btn" href={botInvite} onClick={countAddClick} target="_blank" rel="noopener noreferrer">
                {t("lb.hero.cta")}
              </a>
              {user ? (
                <Link className="pb-ghost" to={dashboardHref}>
                  {t("common.openDashboard")}
                </Link>
              ) : (
                <a className="pb-ghost" href={loginHref}>
                  {t("lb.final.cta2")}
                </a>
              )}
            </div>
          </div>
        </section>
      </div>
    </PublicShell>
  )
}
