import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, Check, ExternalLink, Loader2, Plus, Send, Trash2, Undo2, Wand2, X, Youtube } from "lucide-react"

import {
  ApiError,
  addYouTubeChannel,
  getChannels,
  getGuildRoles,
  getYouTube,
  moveYouTubeChannel,
  removeYouTubeChannel,
  saveYouTube,
  testYouTube,
  youtubePreview,
  type Channel,
  type GuildRole,
  type YouTubeChannelRow,
  type YouTubePreviewKind,
  type YouTubeSettingsWire,
  type YouTubeState,
} from "@/lib/api"
import { BOT_AVATAR } from "@/lib/bot-avatar"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { btnGhost, btnGold, compact, fieldCls } from "@/lib/platform-ui"
import { ChannelPick, Row, Section, Seg, Toggle } from "@/components/platform-bits"
import { HelpLink } from "@/components/help-link"
import { PremiumChip, usePremiumModal } from "@/components/premium"

/**
 * YouTube page: followed channels on top, then posts (what, where, text),
 * streams (the one message that goes "soon → live → ended") and the counter.
 * The preview is the bot's own picture in the server's card colours.
 */

type Tab = "videos" | "streams" | "counter"
const TABS: Tab[] = ["videos", "streams", "counter"]
const HELP_TAB: Record<Tab, string> = { videos: "youtube#setup", streams: "youtube#streams", counter: "youtube#counter" }
const VARS = ["{ping}", "{creator}", "{title}", "{link}"]
const PV_TAB: Record<Tab, YouTubePreviewKind[]> = { videos: ["video", "short", "views", "subscribers"], streams: ["upcoming", "live", "ended"], counter: [] }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")

export function YouTubePage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }
  return <Editor key={guildId} guildId={guildId} />
}

function Editor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation()
  const openPremium = usePremiumModal()
  const [st, setSt] = useState<YouTubeState | null>(null)
  const [s, setS] = useState<YouTubeSettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("videos")
  const [pv, setPv] = useState<YouTubePreviewKind>("video")
  const [img, setImg] = useState<{ key: string; url: string | null; sample: boolean }>({ key: "", url: null, sample: false })
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [adding, setAdding] = useState("")
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 8000)
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([getYouTube(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
      .then(([d, ch, r]) => {
        if (!alive) return
        setSt(d)
        setS(d.settings)
        setChannels(ch)
        setRoles(r.filter((x) => x.id !== guildId))
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : errText(e)))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  const kinds = PV_TAB[tab]
  const kind = kinds.includes(pv) ? pv : kinds[0]
  const imgKey = kind ? `${kind}:${rev}` : ""
  const ready = Boolean(st)
  useEffect(() => {
    if (!kind || !ready) return
    let url: string | null = null
    let alive = true
    youtubePreview(guildId, kind)
      .then(({ blob, sample }) => {
        if (!alive) return
        url = URL.createObjectURL(blob)
        setImg({ key: imgKey, url, sample })
      })
      .catch(() => alive && setImg({ key: imgKey, url: null, sample: false }))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [guildId, kind, imgKey, ready])

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!st || !s) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const premium = st.premium
  const dirty = !same(s, st.settings)
  const set = (p: Partial<YouTubeSettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = (id: string | null) => textCh.find((c) => c.id === id)?.name
  const first = st.channels[0]
  const take = (d: YouTubeState) => {
    setS((x) => (x && !same(x, st.settings) ? x : d.settings))
    setSt(d)
    setRev((n) => n + 1)
  }

  async function run(key: string, fn: () => Promise<YouTubeState | void>, okText?: string) {
    if (busy) return
    setBusy(key)
    try {
      const d = await fn()
      if (d) take(d)
      if (okText) say(true, okText)
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (busy) return
    if (s!.ping === "role" && !s!.pingRoleId) return say(false, t("tiktok.err.role"))
    if (!s!.counterFormat.includes("{count}")) return say(false, t("tiktok.err.count"))
    setBusy("save")
    try {
      const patch: Partial<YouTubeSettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof YouTubeSettingsWire)[]) if (!same(s![k], st!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const d = await saveYouTube(guildId, patch)
      setSt(d)
      setS(d.settings)
      setRev((n) => n + 1)
      say(true, t("tiktok.saved"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  const insert = (key: "videoTemplate" | "liveTemplate", v: string) => {
    const el = area.current
    const cur = s[key]
    const at = el ? el.selectionStart : cur.length
    set({ [key]: `${cur.slice(0, at)}${v}${cur.slice(el ? el.selectionEnd : at)}` })
  }
  const gated = (apply: (v: boolean) => void) => (v: boolean) => (premium ? apply(v) : openPremium())
  const pingLabel = s.ping === "none" ? "" : s.ping === "role" ? `@${roles.find((r) => r.id === s.pingRoleId)?.name ?? "role"}` : `@${s.ping}`

  const pingRow = (
    <Row>
      {t("tiktok.ping")}
      <Seg
        value={s.ping}
        options={[
          { v: "none", label: t("tiktok.nobody") },
          { v: "here", label: "@here" },
          { v: "everyone", label: "@everyone" },
          { v: "role", label: t("tiktok.role") },
        ]}
        onChange={(v) => set({ ping: v })}
      />
      {s.ping === "role" && (
        <select aria-label={t("tiktok.role")} className={cn(fieldCls, "w-48")} value={s.pingRoleId ?? ""} onChange={(e) => set({ pingRoleId: e.target.value || null })}>
          <option value="">{t("tiktok.pickRole")}</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              @{r.name}
            </option>
          ))}
        </select>
      )}
    </Row>
  )
  const textBox = (key: "videoTemplate" | "liveTemplate") => (
    <>
      <textarea ref={area} aria-label={t("tiktok.text")} className={cn(fieldCls, "min-h-[72px] w-full")} maxLength={1500} value={s[key]} onChange={(e) => set({ [key]: e.target.value })} />
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
        {t("giveaways.set.insert")}
        {VARS.map((v) => (
          <button key={v} type="button" onClick={() => insert(key, v)} className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-500/20">
            {v}
          </button>
        ))}
      </div>
    </>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Youtube className="h-7 w-7 text-violet-400" />
            YouTube
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("youtube.sub")}</p>
          <HelpLink to="youtube" />
        </div>
        <Seg
          value={s.enabled ? "on" : "off"}
          options={[
            { v: "off", label: t("common.switchOff") },
            { v: "on", label: t("common.switchOn") },
          ]}
          onChange={(v) => set({ enabled: v === "on" })}
        />
      </div>

      {st.lastError && (
        <p className="flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t("youtube.lastError", { text: st.lastError })}</span>
        </p>
      )}

      <Section title={t("youtube.ch.title")} sub={t("tiktok.acc.sub", { n: st.channels.length, max: st.limit })}>
        {!st.configured ? (
          <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("youtube.ch.soon")}</p>
        ) : (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!adding.trim()) return
              if (st.channels.length >= st.limit && !premium) return openPremium()
              void run(
                "add",
                async () => {
                  const d = await addYouTubeChannel(guildId, adding.trim())
                  setAdding("")
                  return d
                },
                t("youtube.ch.added"),
              )
            }}
          >
            <input aria-label={t("youtube.ch.input")} placeholder={t("youtube.ch.input")} maxLength={200} value={adding} onChange={(e) => setAdding(e.target.value)} className={cn(fieldCls, "flex-1 basis-56")} />
            <button type="submit" disabled={!!busy || !adding.trim()} className={btnGold}>
              {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("youtube.ch.add")}
            </button>
          </form>
        )}
        {st.channels.length > 0 && (
          <ul className="space-y-2">
            {st.channels.map((c) => (
              <ChannelRow
                key={c.id}
                c={c}
                list={textCh}
                busy={busy === c.id}
                confirm={confirmId === c.id}
                onAsk={() => setConfirmId(confirmId === c.id ? null : c.id)}
                onMove={(v) => void run(c.id, () => moveYouTubeChannel(guildId, c.id, v), t("tiktok.saved"))}
                onRemove={() =>
                  void run(
                    c.id,
                    async () => {
                      const d = await removeYouTubeChannel(guildId, c.id)
                      setConfirmId(null)
                      return d
                    },
                    t("youtube.ch.removed"),
                  )
                }
              />
            ))}
          </ul>
        )}
        <p className="text-xs text-white/45">{t("youtube.ch.hint")}</p>
      </Section>

      <div className="lc-tabs flex flex-wrap" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {t(`youtube.tab.${k}`)}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {tab === "videos" && (
            <>
              <Section title={t("youtube.v.title")}>
                <Row>
                  {t("tiktok.channel")}
                  <ChannelPick value={s.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("tiktok.channel")} />
                </Row>
                {pingRow}
                <Toggle checked={s.videos} onChange={(v) => set({ videos: v })} label={t("youtube.v.videos")} />
                <Toggle checked={s.shorts} onChange={(v) => set({ shorts: v })} label="Shorts" hint={t("youtube.v.shortsHint")} />
                {textBox("videoTemplate")}
                <Row>
                  {t("tiktok.look")}
                  <Seg
                    value={s.look}
                    options={[
                      { v: "card", label: t("tiktok.lookCard") },
                      { v: "text", label: t("tiktok.lookText") },
                    ]}
                    onChange={(v) => set({ look: v })}
                  />
                </Row>
                <button
                  type="button"
                  disabled={!!busy || !first || dirty}
                  title={dirty ? t("tiktok.saveFirst") : undefined}
                  onClick={() => void run("test", async () => void (await testYouTube(guildId)), t("tiktok.testOk", { ch: chName(st.settings.channelId) ?? "" }))}
                  className={btnGhost}
                >
                  {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {t("tiktok.test")}
                </button>
              </Section>
              <Section title={t("tiktok.wow.title")}>
                <Toggle checked={s.pulse} disabled={s.look === "text"} onChange={(v) => set({ pulse: v })} label={t("tiktok.wow.pulse")} hint={t("youtube.wow.pulseHint")} />
                <Toggle checked={premium && s.milestones} chip={!premium} onChange={gated((v) => set({ milestones: v }))} label={t("tiktok.wow.miles")} hint={t("youtube.wow.milesHint")} />
              </Section>
            </>
          )}

          {tab === "streams" && (
            <Section title={t("youtube.s.title")}>
              <p className="text-sm text-white/65">{t("youtube.s.why")}</p>
              <ol className="grid gap-2 sm:grid-cols-3">
                {(["upcoming", "live", "ended"] as const).map((k, i) => (
                  <li key={k}>
                    <button type="button" onClick={() => setPv(k)} className={cn("h-full w-full rounded-xl border p-3 text-left text-sm", kind === k ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/10 hover:border-white/25")}>
                      <b className="block text-white">
                        {i + 1}. {t(`youtube.pv.${k}`)}
                      </b>
                      <span className="text-xs text-white/50">{t(`youtube.s.step.${k}`)}</span>
                    </button>
                  </li>
                ))}
              </ol>
              <Row>
                {t("tiktok.channel")}
                <ChannelPick value={s.liveChannelId} onChange={(v) => set({ liveChannelId: v })} list={textCh} none={t("tiktok.live.sameChannel")} label={t("tiktok.channel")} />
              </Row>
              {pingRow}
              <Toggle checked={s.streams} onChange={(v) => set({ streams: v })} label={t("youtube.s.streams")} />
              <Toggle checked={s.premieres} onChange={(v) => set({ premieres: v })} label={t("youtube.s.premieres")} />
              <Toggle checked={s.upcoming} onChange={(v) => set({ upcoming: v })} label={t("youtube.s.upcoming")} hint={t("youtube.s.upcomingHint")} />
              <Toggle checked={premium && s.events} chip={!premium} disabled={!s.upcoming && premium} onChange={gated((v) => set({ events: v }))} label={t("youtube.s.events")} hint={t("youtube.s.eventsHint")} />
              {textBox("liveTemplate")}
              <p className="text-xs text-white/45">{t("youtube.s.hint")}</p>
            </Section>
          )}

          {tab === "counter" && (
            <Section title={t("youtube.c.title")}>
              <Toggle checked={s.counterEnabled} disabled={!first && !s.counterEnabled} onChange={(v) => set({ counterEnabled: v })} label={t("tiktok.c.on")} hint={first ? t("tiktok.c.onHint") : t("youtube.c.need")} />
              <Row>
                {t("tiktok.c.name")}
                <input aria-label={t("tiktok.c.name")} className={cn(fieldCls, "w-64")} maxLength={80} value={s.counterFormat} onChange={(e) => set({ counterFormat: e.target.value })} />
              </Row>
              <p className="text-xs text-white/45">{t("youtube.c.hint")}</p>
            </Section>
          )}

          {tab !== "counter" && st.posts.length > 0 && (
            <Section title={t("youtube.posts")}>
              <ul className="divide-y divide-white/5">
                {st.posts.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className={cn("w-24 shrink-0 rounded-md px-2 py-0.5 text-center text-[11px] font-semibold", p.state === "live" ? "bg-red-500/80 text-white" : p.state === "upcoming" ? "bg-amber-300/20 text-amber-200" : "bg-white/10 text-white/60")}>
                      {t(`youtube.kind.${p.state === "done" ? p.kind : p.state}`)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-white/85">{p.title}</span>
                      <span className="text-xs text-white/40">{new Date(p.startsAt ?? p.publishedAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}</span>
                    </span>
                    {p.state !== "upcoming" && <span className="w-14 text-right font-semibold tabular-nums text-white">{compact(p.state === "live" ? p.viewers : p.views)}</span>}
                    <a href={p.url} target="_blank" rel="noreferrer" aria-label={t("youtube.open")} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          {kinds.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {kinds.map((k) => (
                <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", kind === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
                  {t(`youtube.pv.${k}`)}
                </button>
              ))}
            </div>
          )}
          <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
            {tab === "counter" ? (
              <div className="space-y-1 text-[15px]" style={{ color: "#949ba4" }}>
                <p className="px-2 text-[12px] font-semibold"># {chName(s.channelId) ?? "general"}</p>
                <p className={cn("truncate rounded px-2 py-1.5 font-medium", !s.counterEnabled && "opacity-40")} style={{ background: "#404249", color: "#f2f3f5" }}>
                  🔊 {s.counterFormat.replace("{count}", compact(first?.subscribers ?? 12800))}
                </p>
              </div>
            ) : (
              <>
                <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
                  # {chName(tab === "streams" ? (s.liveChannelId ?? s.channelId) : s.channelId) ?? "youtube"}
                </div>
                <div className="flex gap-3">
                  <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
                      Level UP
                      <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                        APP
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[14px]" style={{ color: "#dbdee1" }}>
                      <Message kind={kind} s={s} who={first?.title ?? "Your channel"} ping={pingLabel} />
                    </p>
                    {s.look === "text" && kind !== "views" && kind !== "subscribers" ? (
                      <p className="break-all text-[14px]" style={{ color: "#00a8fc" }}>
                        https://www.youtube.com/watch?v=…
                      </p>
                    ) : img.key === imgKey ? (
                      img.url ? (
                        <img src={img.url} alt={t(`youtube.pv.${kind}`)} className="w-full rounded-lg" />
                      ) : (
                        <p className="text-xs text-white/50">{t("tiktok.pv.fail")}</p>
                      )
                    ) : (
                      <div className="grid aspect-[2/1] w-full place-items-center rounded-lg bg-black/20">
                        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
                      </div>
                    )}
                    {kind !== "views" && kind !== "subscribers" && (
                      <div className="flex flex-wrap gap-2">
                        {kind === "upcoming" && (
                          <span className="rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#5865f2", color: "#fff" }}>
                            🔔 Remind me · 14
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                          {kind === "upcoming" ? "Open on YouTube" : kind === "live" ? "Watch LIVE" : kind === "ended" ? "Watch the replay" : "Watch on YouTube"} <ExternalLink className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="text-xs leading-relaxed text-white/45">
            {tab !== "counter" && img.sample ? `${t("tiktok.pv.sample")} ` : ""}
            {t(`youtube.hint.${tab === "counter" ? "counter" : kind}`)}
          </p>
        </aside>
      </div>

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : "text-amber-300")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
              <span className="min-w-0">{flash ? flash.text : t("giveaways.dirty")}</span>
            </span>
            {dirty && (
              <>
                <button type="button" onClick={() => setS(st.settings)} disabled={!!busy} className={btnGhost}>
                  <Undo2 className="h-4 w-4" />
                  {t("giveaways.undo")}
                </button>
                <button type="button" onClick={() => void save()} disabled={!!busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
                  {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  {t("giveaways.save")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ChannelRow({ c, list, busy, confirm, onAsk, onMove, onRemove }: { c: YouTubeChannelRow; list: Channel[]; busy: boolean; confirm: boolean; onAsk: () => void; onMove: (v: string | null) => void; onRemove: () => void }) {
  const { t } = useTranslation()
  const [broken, setBroken] = useState(false)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/10 bg-black/20 px-4 py-2.5">
      {c.avatarUrl && !broken ? (
        <img src={c.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-10 w-10 rounded-full object-cover" />
      ) : (
        <span className="grid h-10 w-10 place-items-center rounded-full bg-violet-500/40 font-bold text-white">{(c.title || "Y").slice(0, 1).toUpperCase()}</span>
      )}
      <span className="min-w-0 flex-1 basis-36">
        <b className="block truncate text-white">{c.title}</b>
        <span className="text-xs text-white/45">
          {c.handle}
          {c.subscribers !== null && ` · ${t("youtube.ch.subs", { n: compact(c.subscribers) })}`}
        </span>
      </span>
      <ChannelPick value={c.discordChannelId} onChange={onMove} list={list} none={t("youtube.ch.common")} label={t("youtube.ch.where", { name: c.title })} />
      {confirm ? (
        <span className="flex gap-2">
          <button type="button" onClick={onRemove} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-red-500/80 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("youtube.ch.removeYes")}
          </button>
          <button type="button" onClick={onAsk} className={btnGhost}>
            {t("common.cancel")}
          </button>
        </span>
      ) : (
        <button type="button" onClick={onAsk} aria-label={t("youtube.ch.remove", { name: c.title })} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
      {c.paused && (
        <p className="basis-full text-xs text-amber-200">
          {t("youtube.ch.paused")} <PremiumChip />
        </p>
      )}
    </li>
  )
}

/** The message text as Discord shows it (bot messages are in English, like everywhere else). */
function Message({ kind, s, who, ping }: { kind: YouTubePreviewKind; s: YouTubeSettingsWire; who: string; ping: string }) {
  const tpl = {
    video: s.videoTemplate,
    short: s.videoTemplate,
    live: s.liveTemplate,
    upcoming: "📅 **{creator}** goes live on YouTube **in 2 hours**\n{title}",
    ended: "⚫ **{creator}** was live on YouTube for 3 h 12 min. Missed it? The replay is below.",
    views: "🚀 **{creator}**'s video just passed **100K views** on YouTube!",
    subscribers: "🎉 **{creator}** just reached **10K subscribers** on YouTube!",
  }[kind]
  const parts = tpl
    .replaceAll("{creator}", who)
    .replaceAll("{title}", "Your title")
    .replaceAll("{link}", "https://youtu.be/…")
    .replaceAll("{ping}", ping ? "[[ping]]" : "")
    .trim()
    .split(/(\*\*[^*]+\*\*|\[\[ping\]\])/g)
  return (
    <>
      {parts.map((p, i) =>
        p === "[[ping]]" ? (
          <span key={i} className="rounded px-0.5" style={{ background: "#5865f24d", color: "#c9cdfb" }}>
            {ping}
          </span>
        ) : p.startsWith("**") ? (
          <b key={i} style={{ color: "#f2f3f5" }}>
            {p.slice(2, -2)}
          </b>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}
