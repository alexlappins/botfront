import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import i18n from "@/i18n"
import {
  Ban,
  Check,
  HandHeart,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Settings2,
  Ticket,
  Trash2,
  Undo2,
  Wand2,
  X,
} from "lucide-react"
import {
  ApiError,
  getChannels,
  getGoodbyeConfig,
  getServerGoal,
  getWelcomeConfig,
  saveServerGoal,
  testGoodbyeMessage,
  testWelcomeMessage,
  updateGoodbyeConfig,
  updateWelcomeConfig,
  uploadFile,
  type Channel,
  type GoodbyeConfig,
  type GoodbyeVariant,
  type ServerGoal,
  type ServerGoalResponse,
  type TicketState,
  type WelcomeButton,
  type WelcomeConfig,
  type WelcomeVariant,
  type WelcomeVariantRole,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { useAuth } from "@/contexts/auth-context"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, PremiumGate, usePremiumModal } from "@/components/premium"
import { WordSwitch } from "@/components/word-switch"
import { ImageControls } from "@/components/welcome/image-controls"
import { DiscordPreview, drawsTicket } from "@/components/welcome/discord-preview"
import { emptyVariant, type VariantState } from "@/components/welcome/variant-editor"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

type Tab = "new" | "returning" | "goodbye"
const HELP_TAB: Record<Tab, string> = { new: "welcome#setup", returning: "welcome#tabs", goodbye: "welcome#tabs" }
const TABS: Tab[] = ["new", "returning", "goodbye"]
const MAX_VARIANTS = 5
const MAX_FILE_BYTES = 8 * 1024 * 1024
const FILE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"]

/** Variables the bot fills in. The keys are code, the descriptions are translated. */
const VARIABLES: { key: string; i18nKey: string }[] = [
  { key: "{user}", i18nKey: "user" },
  { key: "{user.name}", i18nKey: "userName" },
  { key: "{server.name}", i18nKey: "serverName" },
  { key: "{server.memberCount}", i18nKey: "serverMemberCount" },
  { key: "{user.tag}", i18nKey: "userTag" },
  { key: "{user.id}", i18nKey: "userId" },
]

const DEFAULT_TEXT: Record<Tab, () => string> = {
  new: () => i18n.t("welcome.defaults.welcome"),
  returning: () => i18n.t("welcome.defaults.returning"),
  goodbye: () => i18n.t("welcome.defaults.goodbye"),
}

type WState = {
  enabled: boolean
  sendMode: "channel" | "dm"
  channelId: string | null
  returningEnabled: boolean
  news: VariantState[]
  rets: VariantState[]
}
type GState = { enabled: boolean; channelId: string | null; variants: VariantState[] }

function welcomeVariantToState(v: WelcomeVariant): VariantState {
  return {
    id: v.id,
    text: v.text,
    imageEnabled: v.imageEnabled,
    imageSendMode: v.imageSendMode,
    backgroundImageUrl: v.backgroundImageUrl,
    attachmentUrl: v.attachmentUrl ?? null,
    backgroundFill: v.backgroundFill,
    avatarConfig: v.avatarConfig,
    usernameConfig: v.usernameConfig,
    imageTextConfig: v.imageTextConfig,
    buttonsConfig: v.buttonsConfig,
  }
}

function goodbyeVariantToState(v: GoodbyeVariant): VariantState {
  return {
    id: v.id,
    text: v.text,
    imageEnabled: v.imageEnabled,
    imageSendMode: v.imageSendMode,
    backgroundImageUrl: v.backgroundImageUrl,
    attachmentUrl: v.attachmentUrl ?? null,
    backgroundFill: v.backgroundFill,
    avatarConfig: v.avatarConfig,
    usernameConfig: v.usernameConfig,
    imageTextConfig: v.imageTextConfig,
  }
}

function toW(c: WelcomeConfig): WState {
  const pick = (role: WelcomeVariantRole) =>
    c.templates
      .filter((x) => x.role === role)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map(welcomeVariantToState)
  const news = pick("new_member")
  return {
    enabled: c.enabled,
    sendMode: c.sendMode,
    channelId: c.channelId,
    returningEnabled: c.returningMemberEnabled,
    news: news.length ? news : [emptyVariant(DEFAULT_TEXT.new())],
    rets: pick("returning_member"),
  }
}

function toG(c: GoodbyeConfig): GState {
  const variants = [...c.templates].sort((a, b) => a.orderIndex - b.orderIndex).map(goodbyeVariantToState)
  return {
    enabled: c.enabled,
    channelId: c.channelId,
    variants: variants.length ? variants : [emptyVariant(DEFAULT_TEXT.goodbye())],
  }
}

function stripButtons(v: VariantState): VariantState {
  const { buttonsConfig: _b, ...rest } = v
  void _b
  return rest
}

export function WelcomePage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  const { user } = useAuth()
  const { premium } = usePremium()
  const openPremiumModal = usePremiumModal()

  const [tab, setTab] = useState<Tab>("new")
  const [vi, setVi] = useState(0)
  const [channels, setChannels] = useState<Channel[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [w, setW] = useState<WState | null>(null)
  const [g, setG] = useState<GState | null>(null)
  const [goalData, setGoalData] = useState<ServerGoalResponse | null>(null)
  const [goal, setGoal] = useState<ServerGoal | null>(null)
  // What the server has: JSON of each part, to tell whether something changed.
  const [snap, setSnap] = useState<{ w: string; g: string; goal: string }>({ w: "", g: "", goal: "" })

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [tState, setTState] = useState<TicketState>("normal")
  const [cardOpen, setCardOpen] = useState(false)
  const [fileOpen, setFileOpen] = useState<Record<string, boolean>>({})
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!guildId) return
    let alive = true
    setLoading(true)
    setError(null)
    setW(null)
    setG(null)
    setGoal(null)
    setGoalData(null)
    setVi(0)
    Promise.all([
      getChannels(guildId),
      getWelcomeConfig(guildId),
      getGoodbyeConfig(guildId),
      // The ticket settings are a bonus: the page works without them.
      getServerGoal(guildId).catch(() => null),
    ])
      .then(([c, wc, gc, sg]) => {
        if (!alive) return
        const nw = toW(wc)
        const ng = toG(gc)
        setChannels(c)
        setW(nw)
        setG(ng)
        setGoalData(sg)
        setGoal(sg?.goal ?? null)
        setSnap({ w: JSON.stringify(nw), g: JSON.stringify(ng), goal: JSON.stringify(sg?.goal ?? null) })
      })
      .catch((e) => {
        if (!alive) return
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(t("common.noAccess"))
        else setError(e instanceof Error ? e.message : t("welcome.loadError"))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  const wDirty = !!w && JSON.stringify(w) !== snap.w
  const gDirty = !!g && JSON.stringify(g) !== snap.g
  const goalDirty = !!goal && JSON.stringify(goal) !== snap.goal
  const dirty = wDirty || gDirty || goalDirty

  const textChannels = useMemo(() => channels.filter((c) => c.type === 0 || c.type === 5), [channels])

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 4500)
  }

  function selectTab(next: Tab) {
    setTab(next)
    setVi(0)
    setTState(next === "returning" ? "back" : next === "goodbye" ? "bye" : "normal")
  }

  // ── The list being edited on the current tab ─────────────
  const list: VariantState[] = !w || !g ? [] : tab === "new" ? w.news : tab === "returning" ? w.rets : g.variants
  const idx = Math.min(vi, Math.max(0, list.length - 1))
  const cur: VariantState | null = list[idx] ?? null
  const locked = !premium && tab !== "new"

  function setList(next: VariantState[]) {
    if (!w || !g) return
    if (tab === "new") setW({ ...w, news: next })
    else if (tab === "returning") setW({ ...w, rets: next })
    else setG({ ...g, variants: next })
  }
  function patch(p: Partial<VariantState>) {
    if (!cur) return
    setList(list.map((row, i) => (i === idx ? { ...row, ...p } : row)))
  }

  function addVariant() {
    if (!premium && list.length >= 1) return openPremiumModal()
    setList([...list, emptyVariant(DEFAULT_TEXT[tab]())])
    setVi(list.length)
  }
  function removeVariant(i: number) {
    setList(list.filter((_, n) => n !== i))
    setVi(Math.max(0, i - 1))
  }

  function insertVar(key: string) {
    if (!cur) return
    const ta = taRef.current
    const at = ta?.selectionStart ?? cur.text.length
    const end = ta?.selectionEnd ?? at
    patch({ text: cur.text.slice(0, at) + key + cur.text.slice(end) })
    requestAnimationFrame(() => {
      if (!ta) return
      ta.focus()
      ta.selectionStart = ta.selectionEnd = at + key.length
    })
  }

  // ── Enabled switch of the current tab ────────────────────
  const tabEnabled = (tb: Tab) => (!w || !g ? false : tb === "new" ? w.enabled : tb === "returning" ? w.returningEnabled : g.enabled)
  function setTabEnabled(v: boolean) {
    if (!w || !g) return
    if (tab === "new") setW({ ...w, enabled: v })
    else if (tab === "returning") setW({ ...w, returningEnabled: v })
    else setG({ ...g, enabled: v })
  }

  // ── Save / undo / test ───────────────────────────────────
  /** Saves every changed part. Returns the fresh state, or null when something failed. */
  async function saveAll(forceWelcome = false, forceGoodbye = false): Promise<{ w: WState; g: GState } | null> {
    if (!w || !g || !guildId) return null
    setSaving(true)
    let nw = w
    let ng = g
    try {
      if (wDirty || forceWelcome) {
        const res = await updateWelcomeConfig(guildId, {
          enabled: w.enabled,
          sendMode: w.sendMode,
          channelId: w.channelId,
          // Free servers cannot change this flag (the tab is locked) and the API
          // refuses `true` from them, so leave the stored value alone.
          returningMemberEnabled: premium ? w.returningEnabled : undefined,
          variants: [
            ...w.news.map((v) => ({ ...v, role: "new_member" as WelcomeVariantRole })),
            ...w.rets.map((v) => ({ ...v, role: "returning_member" as WelcomeVariantRole })),
          ],
        })
        nw = toW(res)
        setW(nw)
        setSnap((s) => ({ ...s, w: JSON.stringify(nw) }))
      }
      if (gDirty || forceGoodbye) {
        const res = await updateGoodbyeConfig(guildId, {
          enabled: g.enabled,
          channelId: g.channelId,
          variants: g.variants.map(stripButtons),
        })
        ng = toG(res)
        setG(ng)
        setSnap((s) => ({ ...s, g: JSON.stringify(ng) }))
      }
      if (goalDirty && goal) {
        const res = await saveServerGoal(guildId, goal)
        setGoalData(res)
        setGoal(res.goal)
        setSnap((s) => ({ ...s, goal: JSON.stringify(res.goal) }))
      }
      return { w: nw, g: ng }
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("welcome.saveError"))
      return null
    } finally {
      setSaving(false)
    }
  }

  async function handleSave() {
    const res = await saveAll()
    if (res) say(true, t("common.saved"))
  }

  function handleUndo() {
    if (snap.w) setW(JSON.parse(snap.w) as WState)
    if (snap.g) setG(JSON.parse(snap.g) as GState)
    setGoal(JSON.parse(snap.goal || "null") as ServerGoal | null)
    setVi(0)
    setFileOpen({})
  }

  const needSaveBeforeTest = dirty || (!!cur && !cur.id)

  async function handleTest() {
    if (!w || !g || !cur || !guildId) return
    if (!cur.text.trim()) return say(false, t("welcome.v2.testEmpty"))
    setTesting(true)
    try {
      let id = cur.id
      let sendMode = w.sendMode
      let channelId = tab === "goodbye" ? g.channelId : w.channelId
      if (needSaveBeforeTest) {
        // The bot drops variants without text, so the position is counted among the non-empty ones.
        const pos = list.slice(0, idx).filter((v) => v.text.trim()).length
        const res = await saveAll(tab !== "goodbye" && !cur.id, tab === "goodbye" && !cur.id)
        if (!res) return
        const fresh = tab === "new" ? res.w.news : tab === "returning" ? res.w.rets : res.g.variants
        id = fresh[pos]?.id
        setVi(Math.min(pos, Math.max(0, fresh.length - 1)))
        sendMode = res.w.sendMode
        channelId = tab === "goodbye" ? res.g.channelId : res.w.channelId
      }
      if (!id) return say(false, t("welcome.testFailed"))
      if (tab === "goodbye") await testGoodbyeMessage(guildId, { variantId: id })
      else await testWelcomeMessage(guildId, { variantId: id, returning: tab === "returning" })
      const ch = textChannels.find((c) => c.id === channelId)
      const where = tab !== "goodbye" && sendMode === "dm" ? t("welcome.v2.whereDm") : ch ? `#${ch.name}` : ""
      say(true, where ? t("welcome.v2.testSentTo", { where }) : t("welcome.testSent"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("welcome.testFailed"))
    } finally {
      setTesting(false)
    }
  }

  // ── File picture (attachment) ────────────────────────────
  const fileKey = `${tab}:${idx}`
  const fileOn = !!cur && (cur.attachmentUrl !== null || !!fileOpen[fileKey])

  // ── Preview inputs ───────────────────────────────────────
  const kind = tab === "goodbye" ? "goodbye" : "welcome"
  const ticket = !!cur && drawsTicket(cur, goal?.welcomeCardStyle, tab === "goodbye" ? true : premium)
  const states: TicketState[] = tab === "new" ? ["normal", "last_step", "gold", "lucky"] : tab === "returning" ? ["back"] : ["bye"]
  const destChannel = textChannels.find((c) => c.id === (tab === "goodbye" ? g?.channelId : w?.channelId))
  const destLabel =
    tab !== "goodbye" && w?.sendMode === "dm"
      ? t("welcome.v2.whereDm")
      : destChannel
        ? `# ${destChannel.name}`
        : t("welcome.v2.noChannel")
  const sample = {
    userName: user?.username ?? "member",
    userId: user?.id ?? "0",
    serverName: goalData?.current.name ?? "Server",
    memberCount: goalData?.current.members ?? 0,
  }

  const ready = !loading && !error && w && g

  const body = ready && (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,440px)]">
      {/* ── Editor ── */}
      <div className="min-w-0 space-y-3">
        <Block n={1} title={t("welcome.sendTo")}>
          {tab === "returning" ? (
            <p className="text-sm text-white/60">{t("welcome.v2.destSame", { where: destLabel })}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {tab === "new" && (
                <div className="flex rounded-xl border border-white/10 bg-black/30 p-0.5">
                  {(["channel", "dm"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setW({ ...w, sendMode: m })}
                      className={cn(
                        "rounded-[10px] px-3 py-1.5 text-sm font-medium transition-colors",
                        w.sendMode === m ? "bg-violet-500/25 text-white" : "text-white/55 hover:text-white/85",
                      )}
                    >
                      {m === "channel" ? t("welcome.sendMode.channel") : t("welcome.v2.dmShort")}
                    </button>
                  ))}
                </div>
              )}
              {(tab === "goodbye" || w.sendMode === "channel") && (
                <select
                  value={(tab === "goodbye" ? g.channelId : w.channelId) ?? ""}
                  onChange={(e) =>
                    tab === "goodbye"
                      ? setG({ ...g, channelId: e.target.value || null })
                      : setW({ ...w, channelId: e.target.value || null })
                  }
                  className="min-w-[220px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
                >
                  <option value="">{t("welcome.channelPlaceholder")}</option>
                  {textChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      # {c.name}
                    </option>
                  ))}
                </select>
              )}
              {tab === "new" && w.sendMode === "dm" && <p className="basis-full text-xs text-white/50">{t("welcome.dmHint")}</p>}
            </div>
          )}
        </Block>

        <Block
          n={2}
          title={t("welcome.v2.text")}
          aside={
            <div className="flex flex-wrap items-center gap-1.5">
              {list.map((v, i) => (
                <span
                  key={v.id ?? `new-${i}`}
                  className={cn(
                    "inline-flex items-center rounded-lg border text-sm font-medium",
                    i === idx ? "border-violet-500 bg-violet-500/20 text-white" : "border-white/10 text-white/60 hover:text-white/90",
                  )}
                >
                  <button type="button" onClick={() => setVi(i)} className="px-3 py-1.5">
                    {t("welcome.variants.label", { n: i + 1 })}
                  </button>
                  {i === idx && list.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeVariant(i)}
                      title={t("welcome.editor.removeVariant")}
                      aria-label={t("welcome.editor.removeVariant")}
                      className="-ml-1.5 grid h-7 w-7 place-items-center rounded-md text-white/50 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              ))}
              {list.length > 0 && list.length < MAX_VARIANTS && (
                <button
                  type="button"
                  onClick={addVariant}
                  title={!premium && list.length >= 1 ? t("premium.lockTooltip") : t("welcome.variants.subtitle")}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-white/15 px-2.5 py-1.5 text-sm text-white/55 hover:text-white/90"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("welcome.v2.addVariant")}
                  {!premium && list.length >= 1 && <PremiumChip />}
                </button>
              )}
            </div>
          }
        >
          {!cur ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-white/50">{t("welcome.variants.empty")}</p>
              <button
                type="button"
                onClick={addVariant}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-600/20 px-3 py-1.5 text-sm text-violet-100 hover:bg-violet-600/30"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("welcome.variants.add")}
              </button>
            </div>
          ) : (
            <>
              <textarea
                ref={taRef}
                value={cur.text}
                onChange={(e) => patch({ text: e.target.value })}
                placeholder={t("welcome.editor.textPlaceholder", { user: "{user}" })}
                rows={8}
                className="lc-grow lc-grow-lg w-full resize-y rounded-xl border border-white/10 bg-black/40 p-3 text-sm text-white outline-none focus:border-violet-500/60"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-white/45">{t("welcome.v2.insert")}</span>
                {VARIABLES.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => insertVar(v.key)}
                    title={t(`welcome.variables.${v.i18nKey}`)}
                    className="rounded-full border border-white/10 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[11.5px] text-violet-200 hover:bg-violet-500/25"
                  >
                    {v.key}
                  </button>
                ))}
              </div>
              {!cur.text.trim() && <p className="mt-2 text-xs text-amber-300">{t("welcome.v2.emptyDrop")}</p>}
              {list.length > 1 && <p className="mt-2 text-xs text-white/40">{t("welcome.v2.randomHint")}</p>}
            </>
          )}
        </Block>

        {cur && (
          <Block n={3} title={t("welcome.v2.image")}>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <OptionCard
                active={!cur.imageEnabled && !fileOn}
                icon={<Ban className="h-4 w-4" />}
                title={t("welcome.v2.imgNone")}
                sub={t("welcome.v2.imgNoneSub")}
                onClick={() => {
                  patch({ imageEnabled: false, attachmentUrl: null })
                  setFileOpen((m) => ({ ...m, [fileKey]: false }))
                }}
              />
              <OptionCard
                active={cur.imageEnabled}
                icon={<Ticket className="h-4 w-4" />}
                title={t("welcome.v2.imgBot")}
                sub={ticket ? (tab === "goodbye" ? t("welcome.v2.imgBotGoodbye") : t("welcome.v2.imgBotTicket")) : t("welcome.v2.imgBotClassic")}
                onClick={() => patch({ imageEnabled: !cur.imageEnabled })}
              />
              <OptionCard
                active={fileOn}
                icon={<ImagePlus className="h-4 w-4" />}
                title={t("welcome.v2.imgFile")}
                sub={t("welcome.v2.imgFileSub")}
                onClick={() => {
                  if (fileOn) {
                    patch({ attachmentUrl: null })
                    setFileOpen((m) => ({ ...m, [fileKey]: false }))
                  } else {
                    setFileOpen((m) => ({ ...m, [fileKey]: true }))
                  }
                }}
              />
            </div>

            {cur.imageEnabled && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-white/15 bg-black/20 px-3 py-2">
                <span className="text-xs text-white/55">
                  {ticket ? t("welcome.v2.botTicketNote") : t("welcome.v2.botClassicNote")}
                </span>
                <button
                  type="button"
                  onClick={() => setCardOpen(true)}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {t("welcome.v2.configure")}
                </button>
              </div>
            )}

            {fileOn && (
              <FileRow value={cur.attachmentUrl} onChange={(attachmentUrl) => patch({ attachmentUrl })} />
            )}
            {cur.imageEnabled && !!cur.attachmentUrl && <p className="mt-2 text-xs text-white/45">{t("welcome.v2.imgBoth")}</p>}
          </Block>
        )}

        {cur && tab !== "goodbye" && (
          <ButtonsBlock buttons={cur.buttonsConfig ?? []} onChange={(next) => patch({ buttonsConfig: next.length ? next : null })} />
        )}
      </div>

      {/* ── Preview ── */}
      <aside className="min-w-0 space-y-3 xl:sticky xl:top-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-white">{t("welcome.v2.preview")}</p>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || saving || !cur}
            className="ml-auto inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-50"
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {needSaveBeforeTest ? t("welcome.v2.saveAndTest") : t("welcome.v2.test")}
          </button>
        </div>
        <DiscordPreview
          guildId={guildId}
          variant={cur}
          kind={kind}
          showButtons={tab !== "goodbye"}
          ticket={ticket}
          goal={goal}
          states={states}
          state={states.includes(tState) ? tState : states[0]}
          onState={setTState}
          where={destLabel}
          sample={sample}
        />
      </aside>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <HandHeart className="h-7 w-7 text-violet-400" />
            {t("welcome.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("welcome.v2.sub")}</p>
          <HelpLink to="welcome" />
        </div>
        {ready && <WordSwitch checked={tabEnabled(tab)} onChange={setTabEnabled} disabled={locked} />}
      </div>

      <div className="lc-tabs" role="tablist">
        {TABS.map((tk) => (
          <button
            key={tk}
            type="button"
            role="tab"
            aria-selected={tab === tk}
            onClick={() => selectTab(tk)}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === tk ? "border-violet-500 text-white" : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {ready && (
              <span
                className={cn("h-2 w-2 rounded-full", tabEnabled(tk) && (premium || tk === "new") ? "bg-emerald-400" : "border border-white/30")}
                aria-hidden="true"
              />
            )}
            {t(`welcome.v2.tabs.${tk}`)}
            <span className="hidden text-xs font-normal text-white/35 sm:inline">{t(`welcome.v2.tabHint.${tk}`)}</span>
            {!premium && tk !== "new" && <PremiumChip />}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      {ready && (locked ? <PremiumGate>{body}</PremiumGate> : body)}

      {ready && (
        <div className="sticky bottom-[-24px] z-20 pb-6 pt-3" style={{ background: "linear-gradient(to top, #1c1846 72%, rgba(28,24,70,0))" }}>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
          <span
            className={cn(
              "flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0",
              flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50",
            )}
            role="status"
          >
            {flash ? (
              flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />
            ) : (
              <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />
            )}
            <span className="min-w-0 sm:truncate">{flash ? flash.text : dirty ? t("welcome.v2.dirty") : t("welcome.v2.clean")}</span>
          </span>
          <button
            type="button"
            onClick={handleUndo}
            disabled={!dirty || saving}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" />
            {t("welcome.v2.undo")}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty || saving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {t("welcome.actions.save")}
          </button>
        </div>
        </div>
      )}

      {cardOpen && cur && (
        <CardModal
          guildId={guildId}
          kind={kind}
          variant={cur}
          onVariant={patch}
          goal={goal}
          goalData={goalData}
          onGoal={setGoal}
          startClassic={!ticket}
          onClose={() => setCardOpen(false)}
        />
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────
// Pieces
// ─────────────────────────────────────────────────────────

function Block({
  n,
  title,
  aside,
  children,
}: {
  n: number
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-violet-500/20 text-[11px] text-violet-200">{n}</span>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function OptionCard({
  active,
  icon,
  title,
  sub,
  onClick,
}: {
  active: boolean
  icon: React.ReactNode
  title: string
  sub: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
        active ? "border-amber-300/70 bg-amber-300/10" : "border-white/10 bg-black/20 hover:border-white/25",
      )}
    >
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", active ? "bg-amber-300/20 text-amber-200" : "bg-white/5 text-white/50")}>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-white">{title}</span>
        <span className="block text-xs text-white/50">{sub}</span>
      </span>
    </button>
  )
}

/** Upload or paste a link: the picture goes out as a file, so a GIF keeps moving. */
function FileRow({ value, onChange }: { value: string | null; onChange: (url: string | null) => void }) {
  const { t } = useTranslation()
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleFile(file: File) {
    setError(null)
    if (!FILE_TYPES.includes(file.type)) return setError(t("welcome.editor.attachment.badType"))
    if (file.size > MAX_FILE_BYTES) return setError(t("welcome.editor.attachment.tooLarge"))
    setUploading(true)
    try {
      const { url } = await uploadFile(file, "welcome")
      onChange(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : t("welcome.editor.attachment.uploadError"))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="mt-2 rounded-xl border border-dashed border-white/15 bg-black/20 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept={FILE_TYPES.join(",")}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleFile(f)
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          {value ? t("welcome.editor.attachment.replace") : t("welcome.editor.attachment.upload")}
        </button>
        <input
          type="url"
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          placeholder="https://…/welcome.gif"
          className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white outline-none focus:border-violet-500/60"
        />
      </div>
      <p className="mt-1.5 text-[11px] text-white/40">{t("welcome.editor.attachment.formats")}</p>
      {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
    </div>
  )
}

function ButtonsBlock({ buttons, onChange }: { buttons: WelcomeButton[]; onChange: (next: WelcomeButton[]) => void }) {
  const { t } = useTranslation()
  return (
    <Block
      n={4}
      title={t("welcome.editor.buttons.title")}
      aside={
        <>
          <span className="text-xs text-white/45">
            {buttons.length ? t("welcome.v2.buttonsCount", { n: buttons.length }) : t("welcome.v2.buttonsHint")}
          </span>
          {buttons.length < 3 && (
            <button
              type="button"
              onClick={() => onChange([...buttons, { label: "", url: "", emoji: null }])}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("welcome.editor.buttons.add")}
            </button>
          )}
        </>
      }
    >
      {buttons.length > 0 && (
        <div className="space-y-2">
          {buttons.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_2fr_auto] gap-2">
              <input
                value={b.label}
                onChange={(e) => onChange(buttons.map((row, n) => (n === i ? { ...row, label: e.target.value } : row)))}
                placeholder={t("welcome.editor.buttons.labelPlaceholder")}
                className="min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
              />
              <input
                value={b.url}
                onChange={(e) => onChange(buttons.map((row, n) => (n === i ? { ...row, url: e.target.value } : row)))}
                placeholder="https://..."
                className="min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
              />
              <button
                type="button"
                onClick={() => onChange(buttons.filter((_, n) => n !== i))}
                className="grid w-9 place-items-center rounded-lg border border-white/10 text-white/40 hover:bg-white/5 hover:text-red-400"
                aria-label={t("welcome.editor.buttons.remove")}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Block>
  )
}

const inputCls =
  "w-full rounded-lg border border-white/10 bg-[#0e0e18] px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"

/** Settings of the picture the bot draws: the ticket with its goal, and the owner's own banner. */
function CardModal({
  guildId,
  kind,
  variant,
  onVariant,
  goal,
  goalData,
  onGoal,
  startClassic,
  onClose,
}: {
  guildId: string
  kind: "welcome" | "goodbye"
  variant: VariantState
  onVariant: (p: Partial<VariantState>) => void
  goal: ServerGoal | null
  goalData: ServerGoalResponse | null
  onGoal: (g: ServerGoal) => void
  startClassic: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [pane, setPane] = useState<"ticket" | "classic">(startClassic || !goal ? "classic" : "ticket")

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const set = (p: Partial<ServerGoal>) => goal && onGoal({ ...goal, ...p })
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
  const now = goal && goalData ? (goal.type === "boosts" ? goalData.current.boosts : goalData.current.members) : 0

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("welcome.v2.modal.title")} className="flex max-h-[88vh] w-full max-w-[620px] flex-col rounded-2xl border border-white/10 bg-[#15151f] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
          <h2 className="text-base font-semibold text-white">{t("welcome.v2.modal.title")}</h2>
          <div className="ml-auto flex rounded-xl border border-white/10 bg-black/30 p-0.5">
            {(["ticket", "classic"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPane(p)}
                className={cn(
                  "rounded-[10px] px-3 py-1.5 text-sm font-medium",
                  pane === p ? "bg-violet-500/25 text-white" : "text-white/55 hover:text-white/85",
                )}
              >
                {t(`welcome.v2.modal.${p}`)}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label={t("welcome.v2.modal.done")} className="grid h-8 w-8 place-items-center rounded-lg text-white/50 hover:bg-white/5 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {pane === "ticket" && !goal && <p className="text-sm text-red-300">{t("welcome.goal.loadError")}</p>}
          {pane === "ticket" && goal && (
            <>
              <p className="text-sm text-white/50">{t("welcome.goal.desc")}</p>
              <ToggleRow label={t("welcome.goal.enabled")} checked={goal.enabled} onChange={(v) => set({ enabled: v })} />
              <div className={cn("grid grid-cols-2 gap-3", !goal.enabled && "opacity-50")}>
                <Field label={t("welcome.goal.type")}>
                  <select value={goal.type} onChange={(e) => set({ type: e.target.value === "boosts" ? "boosts" : "members" })} className={inputCls}>
                    <option value="members">{t("welcome.goal.members")}</option>
                    <option value="boosts">{t("welcome.goal.boosts")}</option>
                  </select>
                </Field>
                <Field label={t("welcome.goal.target")} hint={t("welcome.goal.now", { n: now.toLocaleString() })}>
                  <input type="number" min={0} value={goal.target} onChange={(e) => set({ target: num(e.target.value) })} className={inputCls} />
                </Field>
                <Field label={t("welcome.goal.caption")} hint={t("welcome.goal.captionHint", { n: goal.target.toLocaleString() })}>
                  <input type="text" maxLength={40} value={goal.title ?? ""} onChange={(e) => set({ title: e.target.value || null })} className={inputCls} />
                </Field>
                <Field label={t("welcome.goal.autoStep")} hint={t("welcome.goal.autoStepHint")}>
                  <input type="number" min={0} value={goal.autoStep} onChange={(e) => set({ autoStep: num(e.target.value) })} className={inputCls} />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 border-t border-white/5 pt-4 sm:grid-cols-2">
                <Field label={t("welcome.goal.jubilee")} hint={t("welcome.goal.jubileeHint")}>
                  <input type="number" min={0} value={goal.jubileeStep} onChange={(e) => set({ jubileeStep: num(e.target.value) })} className={inputCls} />
                </Field>
                <Field label={t("welcome.goal.style")} hint={t("welcome.goal.styleHint")}>
                  <select value={goal.welcomeCardStyle} onChange={(e) => set({ welcomeCardStyle: e.target.value as ServerGoal["welcomeCardStyle"] })} className={inputCls}>
                    <option value="auto">{t("welcome.goal.styleAuto")}</option>
                    <option value="ticket">{t("welcome.goal.styleTicket")}</option>
                    <option value="classic">{t("welcome.goal.styleClassic")}</option>
                  </select>
                </Field>
              </div>
              <div className="border-t border-white/5 pt-4">
                <ToggleRow label={t("welcome.goal.animated")} checked={goal.animated} onChange={(v) => set({ animated: v })} />
                <span className="mt-1.5 block text-[11px] leading-snug text-white/40">{t("welcome.goal.animatedHint")}</span>
              </div>
            </>
          )}

          {pane === "classic" && (
            <>
              <p className="text-sm text-white/50">{t("welcome.v2.modal.classicNote")}</p>
              <ImageControls
                previewGuildId={guildId}
                previewKind={kind}
                value={{
                  imageEnabled: variant.imageEnabled,
                  imageSendMode: variant.imageSendMode,
                  attachmentUrl: variant.attachmentUrl ?? null,
                  backgroundImageUrl: variant.backgroundImageUrl,
                  backgroundFill: variant.backgroundFill,
                  avatarConfig: variant.avatarConfig,
                  usernameConfig: variant.usernameConfig,
                  imageTextConfig: variant.imageTextConfig,
                }}
                onChange={(next) => onVariant(next)}
              />
            </>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-white/5 px-5 py-3">
          <p className="min-w-0 flex-1 text-xs text-white/45">{t("welcome.v2.modal.saveNote")}</p>
          <button type="button" onClick={onClose} className="rounded-xl bg-violet-600 hover:bg-violet-500 px-5 py-2 text-sm font-semibold text-white">
            {t("welcome.v2.modal.done")}
          </button>
        </div>
      </div>
    </div>
  )
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span className="text-sm text-white/80">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors", checked ? "bg-violet-500" : "bg-white/15")}
      >
        <span className={cn("inline-block h-5 w-5 transform rounded-full bg-white transition-transform", checked ? "translate-x-5" : "translate-x-0.5")} />
      </button>
    </label>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-white/70">{label}</span>
      {children}
      {hint && <span className="block text-[11px] leading-snug text-white/40">{hint}</span>}
    </label>
  )
}
