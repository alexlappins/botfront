import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  ArrowLeft,
  BookOpen,
  Bot,
  ChevronRight,
  Check,
  ExternalLink,
  Hash,
  Info,
  LayoutGrid,
  Loader2,
  MessageSquare,
  RefreshCw,
  Settings2,
  Shield,
  Smile,
  Star,
} from "lucide-react"
import {
  ApiError,
  getMyPurchases,
  getPurchaseInstall,
  getStoreProduct,
  MISSING_PERMISSIONS_PREFIX,
  reauthLink,
  setInstallRemind,
  startPurchaseInstall,
  triggerPurchaseInstall,
  type PendingInstallInfo,
  type ShopPurchase,
  type StoreContents,
  type StoreStructure,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { useActiveGuildOptional } from "@/contexts/active-guild-context"
import { shortName } from "./store-utils"

/** Deploy stages in the order the bot reports them (install-flow + template-install). */
const NEXT_STEPS: { k: string; to?: string }[] = [
  { k: "links", to: "/server-messages" },
  { k: "roles" },
  { k: "twitch", to: "/twitch" },
  { k: "welcome", to: "/welcome" },
  { k: "levels", to: "/leveling" },
  { k: "invite" },
]

const STAGES = [
  { code: "preparing", icon: Settings2 },
  { code: "roles", icon: Shield },
  { code: "channels", icon: Hash },
  { code: "messages", icon: MessageSquare },
  { code: "emojis", icon: Smile },
  { code: "features", icon: Bot },
  { code: "finishing", icon: Star },
] as const

const DISP = "[font-family:Fredoka,Nunito,system-ui,sans-serif]"
const GOLD_BTN =
  "inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[#241F45] bg-gradient-to-b from-[#FFE59A] to-[#FFC94F] px-6 py-3 text-base font-bold text-[#241F45] shadow-[inset_0_-3px_0_#E8A63E] transition hover:-translate-y-px hover:brightness-105 disabled:opacity-60 " + DISP
const GHOST_BTN =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-50"

type Sub = 1 | 2 | 3

/**
 * Install Flow for a purchased server: /install/:purchaseId (standalone page).
 * 1 create the server from the Discord template → 2 add the bot → 3 the bot
 * is detected (guildCreate) or the manual trigger starts the deploy → live
 * "level bar" over the 7 real stages → LEVEL UP screen. The deploy runs on the
 * server; closing the tab doesn't stop it. One purchase = one install.
 */
export function PurchaseInstallPage() {
  const { purchaseId } = useParams<{ purchaseId: string }>()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const guildCtx = useActiveGuildOptional()

  const [info, setInfo] = useState<PendingInstallInfo | null>(null)
  const [purchase, setPurchase] = useState<ShopPurchase | null>(null)
  const [contents, setContents] = useState<StoreContents | null>(null)
  const [structure, setStructure] = useState<StoreStructure | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [alreadyDone, setAlreadyDone] = useState(false)
  const [starting, setStarting] = useState(true)
  const [triggering, setTriggering] = useState(false)
  const [triggerError, setTriggerError] = useState<string | null>(null)
  const [sub, setSub] = useState<Sub>(1)
  const [showManual, setShowManual] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Purchase row (cover, slug, deployed server) + product contents for the live mock.
  useEffect(() => {
    if (!purchaseId) return
    let alive = true
    getMyPurchases()
      .then((rows) => {
        const row = rows.find((r) => r.id === purchaseId) ?? null
        if (!alive || !row) return
        setPurchase(row)
        const key = row.product.slug || row.product.id
        if (key)
          getStoreProduct(key)
            .then((p) => {
              if (!alive) return
              setContents(p.contents)
              setStructure(p.structure)
            })
            .catch(() => {})
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [purchaseId])

  const begin = useCallback(async () => {
    if (!purchaseId) return
    setStarting(true)
    setError(null)
    setTriggerError(null)
    try {
      const p = await startPurchaseInstall(purchaseId)
      setInfo(p)
      setSub(1)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
      const msg = e instanceof Error ? e.message : ""
      if (/already installed/i.test(msg)) setAlreadyDone(true)
      else setError(msg || t("install.v2.errStart"))
    } finally {
      setStarting(false)
    }
  }, [purchaseId, navigate, t])

  useEffect(() => {
    const h = setTimeout(() => void begin(), 0)
    return () => clearTimeout(h)
  }, [begin])

  // Poll while live — autodetect (bot joined) can flip the state at any time.
  useEffect(() => {
    if (!info || info.status === "completed" || info.status === "failed") {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
      return
    }
    if (pollRef.current) return
    pollRef.current = setInterval(() => {
      getPurchaseInstall(info.id)
        .then(setInfo)
        .catch(() => null)
    }, 2500)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [info])

  // Manual "I've added the bot" appears after 40 s of waiting on step 3.
  useEffect(() => {
    if (sub !== 3 || info?.status !== "waiting_server") return
    const h = setTimeout(() => setShowManual(true), 40000)
    return () => clearTimeout(h)
  }, [sub, info?.status])

  async function manualTrigger() {
    if (!info || triggering) return
    setTriggering(true)
    setTriggerError(null)
    try {
      setInfo(await triggerPurchaseInstall(info.id))
    } catch (e) {
      setTriggerError(e instanceof Error ? e.message : t("install.v2.errTrigger"))
    } finally {
      setTriggering(false)
    }
  }

  function manage(guildId: string, path = "/dashboard") {
    try {
      localStorage.setItem("activeGuildId", guildId)
    } catch {
      /* storage blocked — the dashboard falls back to the first server */
    }
    guildCtx?.setActiveGuildId(guildId)
    navigate(path)
  }

  const name = shortName(info?.productName ?? purchase?.product.name ?? "")
  const cover = purchase?.product.coverImageUrl || purchase?.product.screenshots?.[0] || null
  // The server preview's banner strip is very wide: a product can give its own banner for it.
  const banner = purchase?.product.bannerImageUrl || cover
  const status = alreadyDone ? "completed" : (info?.status ?? null)
  const guildId = info?.guildId ?? purchase?.deployedGuildId ?? null
  const guildName = info?.guildName ?? purchase?.deployedGuildName ?? null
  const stageIdx = status === "completed" ? STAGES.length : Math.max(0, STAGES.findIndex((s) => s.code === (info?.progress ?? "preparing")))
  const pathStep = status === "completed" ? 3 : status === "deploying" || status === "failed" ? 2 : sub - 1

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#18134a] text-[#E6DEFF]">
      {cover && <div aria-hidden className="pointer-events-none absolute -inset-10 bg-cover bg-center opacity-20 blur-[38px] saturate-150" style={{ backgroundImage: `url(${cover})` }} />}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(1000px_600px_at_70%_-10%,rgba(255,218,120,0.12),transparent_60%),radial-gradient(900px_700px_at_0%_100%,rgba(180,166,255,0.16),transparent_60%)]" />

      <header className="relative flex items-center gap-3 border-b border-white/10 px-5 py-3 sm:px-7">
        <img src="/brand/mark.svg" alt="" className="h-9 w-9" />
        <span className={cn("text-xl font-bold text-[#FFF6E6]", DISP)}>
          Level <b className="text-[#FFDA78]">UP</b>
        </span>
        <span className="flex-1" />
        <Link to="/purchases" className={GHOST_BTN}>
          <ArrowLeft className="h-4 w-4" /> {t("install.v2.back")}
        </Link>
      </header>

      <main className="relative mx-auto grid max-w-[1280px] grid-cols-1 items-start gap-6 px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <div className="flex items-center gap-4">
            {cover && (
              <div className="hidden aspect-video w-[120px] shrink-0 overflow-hidden rounded-xl border-2 border-[#241F45] shadow-[-3px_3px_0_#FFB58A,3px_2px_0_#B4A6FF] sm:block">
                <img src={cover} alt="" className="h-full w-full object-cover" />
              </div>
            )}
            <div className="min-w-0">
              <h1 className={cn("text-2xl font-bold leading-tight text-[#FFF6E6] sm:text-3xl", DISP)}>
                {status === "completed" ? t("install.v2.titleDone", { name }) : t("install.v2.title", { name })}
              </h1>
              <p className="mt-1 text-sm text-[#a69fd6]">
                {status === "completed" ? t("install.v2.subDone") : status === "deploying" ? t("install.v2.subRun") : t("install.v2.sub")}
              </p>
            </div>
          </div>

          <ol className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map((n, k) => {
              const st = k < pathStep ? "done" : k === pathStep ? "cur" : ""
              return (
                <li key={n} className="flex min-w-0 items-center gap-2.5 py-1">
                  <span
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 text-sm font-bold",
                      DISP,
                      st === "done" && "border-[#241F45] bg-[#8DDAC5] text-[#241F45]",
                      st === "cur" && "border-[#241F45] bg-gradient-to-b from-[#FFE59A] to-[#FFC94F] text-[#241F45] shadow-[0_0_0_5px_rgba(255,218,120,0.18)]",
                      !st && "border-white/25 bg-[#1d1752] text-[#a69fd6]",
                    )}
                  >
                    {st === "done" ? <Check className="h-4 w-4" /> : n}
                  </span>
                  <span className="min-w-0 leading-tight">
                    <b className="block truncate text-[13px] text-[#FFF6E6]">{t(`install.v2.p${n}`)}</b>
                    <span className="hidden truncate text-[11px] text-[#a69fd6] sm:block">{t(`install.v2.p${n}d`)}</span>
                  </span>
                </li>
              )
            })}
          </ol>

          {starting && (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-white/50" />
            </div>
          )}

          {error && !starting && (
            <Card tone="red">
              <h2 className={cn("mb-1 text-xl font-bold text-rose-200", DISP)}>{t("install.v2.errTitle")}</h2>
              <p className="mb-4 text-sm text-white/75">{error}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void begin()} className={GOLD_BTN}>
                  <RefreshCw className="h-4 w-4" /> {t("install.v2.retry")}
                </button>
                <Link to="/purchases" className={GHOST_BTN}>{t("install.v2.back")}</Link>
              </div>
            </Card>
          )}

          {!starting && !error && status === "waiting_server" && info && (
            <>
              {sub === 1 && (
                <Card active>
                  <H2>{t("install.v2.s1Title")}</H2>
                  <P>{t("install.v2.s1Text", { name })}</P>
                  {info.discordTemplateUrl ? (
                    <a href={info.discordTemplateUrl} target="_blank" rel="noopener noreferrer" onClick={() => setSub(2)} className={GOLD_BTN}>
                      <ExternalLink className="h-5 w-5" /> {t("install.v2.s1Btn")}
                    </a>
                  ) : (
                    <p className="text-sm text-amber-200">{t("install.v2.noTemplate")}</p>
                  )}
                  <Hint>
                    <b className="text-white/85">{t("install.v2.s1HintB")}</b> {t("install.v2.s1Hint")}
                  </Hint>
                  <button type="button" onClick={() => setSub(2)} className="mt-3 text-xs font-semibold text-amber-200 hover:underline">
                    {t("install.v2.s1Skip")}
                  </button>
                </Card>
              )}
              {sub === 2 && (
                <Card active>
                  <H2>{t("install.v2.s2Title")}</H2>
                  <P>{t("install.v2.s2Text")}</P>
                  <div className="flex flex-wrap gap-2">
                    {info.botInviteUrl && (
                      <a href={info.botInviteUrl} target="_blank" rel="noopener noreferrer" onClick={() => setSub(3)} className={GOLD_BTN}>
                        <Bot className="h-5 w-5" /> {t("install.v2.s2Btn")}
                      </a>
                    )}
                    <button type="button" onClick={() => setSub(1)} className={GHOST_BTN}>
                      <ArrowLeft className="h-4 w-4" /> {t("install.v2.s2Back")}
                    </button>
                  </div>
                  <Hint>
                    <b className="text-white/85">{t("install.v2.s2HintB")}</b> {t("install.v2.s2Hint")}
                  </Hint>
                  <button type="button" onClick={() => setSub(3)} className="mt-3 text-xs font-semibold text-amber-200 hover:underline">
                    {t("install.v2.s2Skip")}
                  </button>
                </Card>
              )}
              {sub === 3 && (
                <Card active>
                  <H2>{t("install.v2.s3Title")}</H2>
                  <div className="flex items-center gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/[0.08] px-4 py-3 text-sm text-[#FFF6E6]">
                    <span className="relative grid h-5 w-5 shrink-0 place-items-center">
                      <span className="absolute inset-0 animate-ping rounded-full bg-amber-300/60" />
                      <span className="relative h-3.5 w-3.5 rounded-full bg-[#FFDA78]" />
                    </span>
                    {t("install.v2.s3Wait")}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-black/20 px-3 py-2.5 text-xs text-white/70">
                    <Info className="h-4 w-4 shrink-0 text-amber-200" />
                    <span className="min-w-0 flex-1">{showManual ? t("install.v2.s3Slow") : t("install.v2.s3Note")}</span>
                    <button type="button" onClick={() => void manualTrigger()} disabled={triggering} className={GHOST_BTN}>
                      {triggering ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                      {t("install.v2.s3Manual")}
                    </button>
                  </div>
                  {triggerError && <p className="mt-2 text-xs text-rose-300">{triggerError}</p>}
                  <button type="button" onClick={() => setSub(2)} className="mt-3 text-xs font-semibold text-amber-200 hover:underline">
                    {t("install.v2.s3Back")}
                  </button>
                </Card>
              )}
            </>
          )}

          {!starting && !error && status === "deploying" && (
            <Card active>
              <LevelBar idx={stageIdx} />
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STAGES.map((s, i) => {
                  const Icon = s.icon
                  const st = i < stageIdx ? "done" : i === stageIdx ? "cur" : ""
                  return (
                    <div
                      key={s.code}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition",
                        st === "cur" ? "border-amber-300/50 bg-amber-300/[0.08] text-[#FFF6E6]" : "border-transparent bg-black/20",
                        st === "done" ? "text-[#FFF6E6]" : st ? "" : "text-white/45",
                      )}
                    >
                      <span
                        className={cn(
                          "grid h-7 w-7 shrink-0 place-items-center rounded-lg",
                          st === "done" ? "bg-[#8DDAC5] text-[#241F45]" : st === "cur" ? "bg-[#FFDA78] text-[#241F45]" : "bg-white/[0.06]",
                        )}
                      >
                        {st === "done" ? <Check className="h-4 w-4" /> : st === "cur" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                      </span>
                      {t(`install.v2.st.${s.code}`)}
                    </div>
                  )
                })}
              </div>
              <p className="mt-4 flex items-start gap-2 text-xs text-white/55">
                <Info className="mt-0.5 h-4 w-4 shrink-0" /> {t("install.v2.closeOk")}
              </p>
            </Card>
          )}

          {!starting && !error && status === "completed" && (
            <Card active className="relative overflow-hidden text-center">
              <Confetti />
              <div className={cn("animate-[lvlboom_.7s_cubic-bezier(.3,1.6,.4,1)] text-5xl font-bold text-[#FFDA78] [text-shadow:0_4px_0_#241F45] sm:text-6xl", DISP)}>
                LEVEL UP!
              </div>
              <h2 className={cn("mt-3 text-xl font-bold text-[#FFF6E6]", DISP)}>
                {guildName ? t("install.v2.readyNamed", { server: guildName }) : t("install.v2.ready")}
              </h2>
              <p className="mt-1 text-sm text-white/65">{t("install.v2.readyText")}</p>
              {contents && <Stats contents={contents} />}
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {guildId && (
                  <a href={`https://discord.com/channels/${guildId}`} target="_blank" rel="noopener noreferrer" className={GOLD_BTN}>
                    <ExternalLink className="h-5 w-5" /> {t("install.v2.openDiscord")}
                  </a>
                )}
                {guildId && (
                  <button type="button" onClick={() => manage(guildId)} className={GHOST_BTN}>
                    <LayoutGrid className="h-4 w-4" /> {t("install.v2.setup")}
                  </button>
                )}
              </div>
            </Card>
          )}

          {!starting && !error && status === "completed" && guildId && (
            <Card>
              <h3 className={cn("text-lg font-bold text-[#FFF6E6]", DISP)}>{t("install.v2.nextTitle")}</h3>
              <p className="mt-1 text-sm text-white/65">{t("install.v2.nextSub")}</p>
              <ol className="mt-4 space-y-2">
                {NEXT_STEPS.map((n, i) => {
                  const body = (
                    <>
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#FFDA78] text-sm font-bold text-[#241F45]">{i + 1}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <b className="block text-sm text-[#FFF6E6]">{t(`install.v2.next.${n.k}.b`)}</b>
                        <span className="block text-xs text-white/60">{t(`install.v2.next.${n.k}.x`)}</span>
                      </span>
                      {n.to && <ChevronRight className="h-4 w-4 shrink-0 text-white/40" />}
                    </>
                  )
                  return (
                    <li key={n.k}>
                      {n.to ? (
                        <button
                          type="button"
                          onClick={() => manage(guildId, n.to)}
                          className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[.04] px-3 py-2.5 transition hover:border-[#FFDA78]/50 hover:bg-white/[.07] focus-visible:outline-2 focus-visible:outline-[#FFDA78]"
                        >
                          {body}
                        </button>
                      ) : (
                        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.02] px-3 py-2.5">{body}</div>
                      )}
                    </li>
                  )
                })}
              </ol>
              <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/55">
                <span className="flex items-center gap-1.5"><Hash className="h-3.5 w-3.5" /> {t("install.v2.nextDiscord")}</span>
                <Link to="/docs/after-install" className="flex items-center gap-1.5 font-semibold text-[#FFDA78] hover:underline">
                  <BookOpen className="h-3.5 w-3.5" /> {t("install.v2.nextGuide")}
                </Link>
              </p>
            </Card>
          )}

          {!starting && !error && info && info.giftEligible && !alreadyDone && (status === "waiting_server" || status === "deploying" || (status === "completed" && !!info.giftDays)) && (
            <GiftCard info={info} onChange={setInfo} />
          )}

          {!starting && !error && status === "failed" && info && (
            <Card tone="red">
              <h2 className={cn("mb-1 text-xl font-bold text-rose-200", DISP)}>
                {info.guildId && info.progress && STAGES.some((s) => s.code === info.progress)
                  ? t("install.v2.failAt", { stage: t(`install.v2.st.${info.progress}`) })
                  : t("install.v2.failTitle")}
              </h2>
              {info.error?.startsWith(MISSING_PERMISSIONS_PREFIX) ? (
                <div className="mb-4">
                  <p className="mb-3 text-sm text-white/75">{t("botPerms.installStopped")}</p>
                  {info.botInviteUrl && info.guildId && (
                    <a
                      href={reauthLink(info.botInviteUrl, info.guildId)}
                      target="_blank"
                      rel="noreferrer"
                      className={GOLD_BTN}
                    >
                      {t("botPerms.fix")}
                    </a>
                  )}
                  <p className="mt-2 text-xs text-white/55">{t("botPerms.thenRetry")}</p>
                </div>
              ) : (
                info.error && (
                  <p className="mb-3 text-sm text-white/75">
                    {t("install.v2.failReason")} <b className="text-white">{info.error}</b>
                  </p>
                )
              )}
              <p className="mb-1 text-sm font-semibold text-[#FFF6E6]">{t("install.v2.failWhat")}</p>
              <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-white/75">
                <li>{t("install.v2.fail1")}</li>
                <li>{t("install.v2.fail2")}</li>
                <li>{t("install.v2.fail3")}</li>
              </ul>
              <button type="button" onClick={() => void begin()} className={GOLD_BTN}>
                <RefreshCw className="h-5 w-5" /> {t("install.v2.retry")}
              </button>
            </Card>
          )}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-6">
          <ServerMock
            name={guildName ?? (status && status !== "waiting_server" ? name : null)}
            cover={banner}
            structure={structure}
            reveal={status === "completed" ? 99 : status === "deploying" || status === "failed" ? stageIdx : -1}
            done={status === "completed"}
          />
          <p className="mt-2 text-center text-xs text-[#a69fd6]">
            {status === "deploying" || status === "completed" ? t("install.v2.mockLive") : t("install.v2.mockWait")}
          </p>
        </aside>
      </main>
      <style>{`@keyframes lvlboom{from{transform:scale(.3) rotate(-8deg);opacity:0}}@keyframes lvlfall{to{transform:translateY(520px) rotate(720deg);opacity:.15}}@keyframes lvlshine{from{transform:translateX(-100%)}to{transform:translateX(100%)}}@media (prefers-reduced-motion:reduce){.lvl-anim{animation:none!important}}`}</style>
    </div>
  )
}

/** The 30-day Premium gift + the opt-in DM reminder (off unless ticked — Discord Developer Policy). */
function GiftCard({ info, onChange }: { info: PendingInstallInfo; onChange: (i: PendingInstallInfo) => void }) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  async function toggle(on: boolean) {
    setSaving(true)
    try {
      onChange(await setInstallRemind(info.id, on))
    } catch {
      /* keep the old value */
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card>
      <h3 className={cn("text-base font-bold text-[#FFF6E6]", DISP)}>{t("install.v2.giftTitle")}</h3>
      <p className="mt-1 text-sm text-white/65">{info.giftDays ? `${t("install.v2.giftOn", { count: info.giftDays })} ` : ""}{t("install.v2.giftText")}</p>
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm text-white/80">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#FFDA78]" checked={!!info.remindDm} disabled={saving} onChange={(e) => void toggle(e.target.checked)} />
        <span>
          {t("install.v2.giftDm")}
          <span className="block text-xs text-white/45">{t("install.v2.giftDmHint")}</span>
        </span>
      </label>
    </Card>
  )
}

function Card({ active, tone, className, children }: { active?: boolean; tone?: "red"; className?: string; children: React.ReactNode }) {
  return (
    <section
      className={cn(
        "rounded-3xl border bg-[#262064]/85 p-5 backdrop-blur sm:p-6",
        tone === "red" ? "border-2 border-rose-400/50" : active ? "border-2 border-amber-300/60 shadow-[0_16px_40px_rgba(8,5,30,0.35)]" : "border-white/15",
        className,
      )}
    >
      {children}
    </section>
  )
}
function H2({ children }: { children: React.ReactNode }) {
  return <h2 className={cn("mb-1.5 text-xl font-bold text-[#FFF6E6]", DISP)}>{children}</h2>
}
function P({ children }: { children: React.ReactNode }) {
  return <p className="mb-4 max-w-[62ch] text-sm leading-relaxed text-white/75">{children}</p>
}
function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-white/55">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

function LevelBar({ idx }: { idx: number }) {
  const { t } = useTranslation()
  const i = Math.min(idx, STAGES.length - 1)
  const pct = Math.round(((i + 1) / STAGES.length) * 100)
  return (
    <div className="flex items-center gap-4">
      <div className={cn("grid h-16 w-16 shrink-0 place-items-center rounded-2xl border-[3px] border-[#241F45] bg-gradient-to-b from-[#FFE59A] to-[#FFC94F] text-center leading-none text-[#241F45] shadow-[inset_0_-4px_0_#E8A63E,-3px_3px_0_#FFB58A,3px_2px_0_#B4A6FF]", DISP)}>
        <div>
          <small className="block text-[10px] font-bold tracking-widest">LVL</small>
          <b key={i} className="lvl-anim block animate-[lvlboom_.5s_cubic-bezier(.3,1.6,.4,1)] text-2xl">{i + 1}</b>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("mb-2 flex items-baseline justify-between gap-2 text-[15px] font-semibold text-[#FFF6E6]", DISP)}>
          <span className="truncate">{t(`install.v2.stLong.${STAGES[i].code}`)}…</span>
          <span className="shrink-0 tabular-nums text-[#FFDA78]">{pct}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-[26px] overflow-hidden rounded-full border-[3px] border-[#241F45] bg-[#1d1752] shadow-[-3px_3px_0_#FFB58A,3px_1px_0_#B4A6FF]"
        >
          <div
            className="relative h-full overflow-hidden rounded-full bg-gradient-to-b from-[#FFDA78] to-[#FFC94F] shadow-[inset_0_-5px_0_#E8A63E] transition-[width] duration-[900ms] ease-[cubic-bezier(.3,1.2,.4,1)]"
            style={{ width: `${pct}%` }}
          >
            <span className="lvl-anim absolute inset-0 animate-[lvlshine_1.6s_linear_infinite] bg-[linear-gradient(100deg,transparent_30%,rgba(255,255,255,0.55)_50%,transparent_70%)]" />
          </div>
        </div>
      </div>
    </div>
  )
}

function Stats({ contents }: { contents: StoreContents }) {
  const { t } = useTranslation()
  const items = [
    { k: "roles", n: contents.roles },
    { k: "categories", n: contents.categories },
    { k: "messages", n: contents.messages },
    { k: "emojis", n: contents.emojis },
  ].filter((x) => x.n > 0)
  if (!items.length) return null
  return (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {items.map((x) => (
        <div key={x.k} className="rounded-xl bg-black/20 px-4 py-2 text-xs text-[#a69fd6]">
          <b className={cn("block text-xl text-[#FFF6E6]", DISP)}>{x.n}</b>
          {t(`store.v2.cnt.${x.k}`, { count: x.n })}
        </div>
      ))}
    </div>
  )
}

const CONF = ["#FFDA78", "#FFB58A", "#B4A6FF", "#8DDAC5", "#ff9ec0", "#FFF6E6"]
function Confetti() {
  // Deterministic layout (no Math.random in render).
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0">
      {Array.from({ length: 48 }, (_, i) => (
        <i
          key={i}
          className="lvl-anim absolute -top-3 block h-3.5 w-2 rounded-sm"
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONF[i % CONF.length],
            animation: `lvlfall ${2 + ((i * 7) % 15) / 10}s linear ${((i * 13) % 9) / 10}s forwards`,
          }}
        />
      ))}
    </div>
  )
}

function roleColor(c: number): string {
  return c ? `#${c.toString(16).padStart(6, "0")}` : "#a69fd6"
}
function cleanCat(n: string): string {
  return n.replace(/^[\s:·•|─-]+|[\s:·•|─-]+$/g, "").trim()
}

function ServerMock({
  name,
  cover,
  structure,
  reveal,
  done,
}: {
  name: string | null
  cover: string | null
  structure: StoreStructure | null
  reveal: number
  done: boolean
}) {
  const { t } = useTranslation()
  const roles = (structure?.roles ?? []).filter((r) => r.name && r.name !== "@everyone").slice(0, 18)
  const cats = (structure?.categories ?? []).map((c) => cleanCat(c.name)).filter(Boolean).slice(0, 8)
  const showRoles = reveal >= 2
  const showCats = reveal >= 3
  const showMsgs = reveal >= 4
  return (
    <div className="overflow-hidden rounded-2xl border-2 border-[#241F45] bg-[#2b2d31] text-[#dbdee1] shadow-[-4px_4px_0_#FFB58A,4px_3px_0_#B4A6FF]">
      <div className="relative h-28 bg-[#1e1f22] bg-cover bg-center" style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#2b2d31]" />
      </div>
      <div className="relative z-10 -mt-7 flex items-center gap-2 px-3.5 pb-1 text-base font-bold text-white">
        <span className="truncate">{name ?? t("install.v2.mockName")}</span>
        {done && <span className="shrink-0 rounded bg-[#5865f2] px-1.5 py-0.5 text-[10px]">LEVEL UP</span>}
      </div>
      {reveal < 0 ? (
        <div className="space-y-2 px-3.5 pb-5 pt-3">
          {[70, 45, 60, 38, 55, 42].map((w, i) => (
            <div key={i} className="h-3 animate-pulse rounded bg-white/[0.06]" style={{ width: `${w}%` }} />
          ))}
        </div>
      ) : (
        <div className="px-2.5 pb-4">
          <div className="flex flex-wrap gap-1.5 px-1 pt-2">
            {roles.map((r, i) => (
              <span
                key={r.name + i}
                className={cn("flex items-center gap-1.5 rounded-full bg-[#1e1f22] px-2 py-0.5 text-[11.5px] transition-all duration-500", showRoles ? "scale-100 opacity-100" : "scale-75 opacity-0")}
                style={{ transitionDelay: `${i * 45}ms` }}
              >
                <i className="h-2 w-2 rounded-full" style={{ background: roleColor(r.color) }} />
                {r.name}
              </span>
            ))}
          </div>
          <div className="mt-2 space-y-0.5">
            {cats.map((c, i) => (
              <div key={c + i} className={cn("transition-all duration-500", showCats ? "translate-y-0 opacity-100" : "translate-y-1.5 opacity-0")} style={{ transitionDelay: `${i * 70}ms` }}>
                <div className="mt-2 flex items-center px-1 text-[11px] font-bold uppercase tracking-wide text-[#949ba4]">
                  <span className="min-w-0 flex-1 truncate">{c}</span>
                  {showMsgs && <span className="ml-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />}
                </div>
              </div>
            ))}
            {!roles.length && !cats.length && <p className="px-1 py-6 text-center text-xs text-[#949ba4]">{t("install.v2.mockBuilding")}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
