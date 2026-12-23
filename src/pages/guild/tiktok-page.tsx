import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"
import { AlertTriangle, Check, Copy, ExternalLink, Loader2, Radio, Send, Trash2, Undo2, UserPlus, Wand2, X } from "lucide-react"

import {
  ApiError,
  disconnectTikTok,
  endTikTokLive,
  getChannels,
  getGuildRoles,
  getTikTok,
  inviteTikTok,
  saveTikTok,
  startTikTokLive,
  testTikTok,
  tiktokConnectUrl,
  tiktokPreview,
  type Channel,
  type GuildRole,
  type TikTokAccountRow,
  type TikTokPreviewKind,
  type TikTokSettingsWire,
  type TikTokState,
} from "@/lib/api"
import { BOT_AVATAR } from "@/lib/bot-avatar"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { PremiumChip, usePremiumModal } from "@/components/premium"
import { TikTokIcon } from "@/components/tiktok-icon"

/**
 * TikTok page. The connected accounts are always on top; below, one tab per
 * job: new videos, "I'm live", follower counter. The preview on the right is
 * the bot's own picture, drawn with the server's card colours.
 */

type Tab = "videos" | "live" | "counter"
const TABS: Tab[] = ["videos", "live", "counter"]
const VARS = ["{ping}", "{creator}", "{title}", "{link}"]
const HOURS = [1, 2, 3, 4, 6, 8, 12]
const PV_TAB: Record<Tab, TikTokPreviewKind[]> = { videos: ["video", "views", "followers", "recap"], live: ["live"], counter: [] }
const fieldCls = "min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")

/** 12 840 → 12.8K, the same rounding the bot uses (always down). */
function compact(n: number): string {
  const cut = (d: number, s: string) => {
    const x = Math.floor((n / d) * 10) / 10
    return `${x >= 100 ? Math.floor(x) : x}${s}`
  }
  return n >= 1e6 ? cut(1e6, "M") : n >= 1e3 ? cut(1e3, "K") : String(n)
}

export function TikTokPage() {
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
  const [params, setParams] = useSearchParams()
  const [st, setSt] = useState<TikTokState | null>(null)
  const [s, setS] = useState<TikTokSettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("videos")
  const [pv, setPv] = useState<TikTokPreviewKind>("video")
  const [img, setImg] = useState<{ key: string; url: string | null; sample: boolean }>({ key: "", url: null, sample: false })
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [invite, setInvite] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [liveTitle, setLiveTitle] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 8000)
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([getTikTok(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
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

  // Result of the trip to TikTok (?tt=ok|cancelled|scopes|limit|expired|off|error).
  const back = params.get("tt")
  useEffect(() => {
    if (!back) return
    const known = ["ok", "cancelled", "scopes", "limit", "expired", "off", "error"]
    say(back === "ok", t(`tiktok.back.${known.includes(back) ? back : "error"}`))
    setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back])

  const kinds = PV_TAB[tab]
  const kind = kinds.includes(pv) ? pv : kinds[0]
  const imgKey = kind ? `${kind}:${rev}` : ""
  useEffect(() => {
    if (!kind || !st) return
    let url: string | null = null
    let alive = true
    tiktokPreview(guildId, kind)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, imgKey, Boolean(st)])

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
  const set = (p: Partial<TikTokSettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = (id: string | null) => textCh.find((c) => c.id === id)?.name
  const acc = st.accounts[0]
  const take = (d: TikTokState) => {
    setSt(d)
    // Unsaved edits stay; everything else follows the server.
    setS((x) => (x && !same(x, st.settings) ? x : d.settings))
    setRev((n) => n + 1)
  }

  async function run(key: string, fn: () => Promise<TikTokState | void>, okText?: string) {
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
      const patch: Partial<TikTokSettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof TikTokSettingsWire)[]) if (!same(s![k], st!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const d = await saveTikTok(guildId, patch)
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

  const insert = (key: "template" | "liveTemplate", v: string) => {
    const el = area.current
    const cur = s[key]
    const at = el ? el.selectionStart : cur.length
    set({ [key]: `${cur.slice(0, at)}${v}${cur.slice(el ? el.selectionEnd : at)}` })
  }
  /** Premium switches: on the free plan a click opens the Premium sheet instead. */
  const gated = (apply: (v: boolean) => void) => (v: boolean) => (premium ? apply(v) : openPremium())

  const pingLabel = s.ping === "none" ? "" : s.ping === "role" ? `@${roles.find((r) => r.id === s.pingRoleId)?.name ?? "role"}` : `@${s.ping}`
  const who = acc?.displayName || (s.liveUsername ? s.liveUsername.replace(/^@/, "") : "Your TikTok")
  const live = st.lives

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <TikTokIcon className="h-7 w-7 text-violet-400" />
            TikTok
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("tiktok.sub")}</p>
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
          <span>{t("tiktok.lastError", { text: st.lastError })}</span>
        </p>
      )}

      <Section title={t("tiktok.acc.title")} sub={t("tiktok.acc.sub", { n: st.accounts.length, max: st.limit })}>
        {st.accounts.map((a) => (
          <Account
            key={a.id}
            a={a}
            confirm={confirmId === a.id}
            busy={busy === a.id}
            onAsk={() => setConfirmId(confirmId === a.id ? null : a.id)}
            onRemove={() =>
              void run(
                a.id,
                async () => {
                  const d = await disconnectTikTok(guildId, a.id)
                  setConfirmId(null)
                  return d
                },
                t("tiktok.acc.removed"),
              )
            }
            connectUrl={tiktokConnectUrl(guildId)}
          />
        ))}
        {!st.configured ? (
          <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("tiktok.acc.soon")}</p>
        ) : (
          <>
            {st.accounts.length === 0 && <p className="text-sm text-white/60">{t("tiktok.acc.why")}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {st.accounts.length < st.limit ? (
                <a href={tiktokConnectUrl(guildId)} className={btnGold}>
                  <TikTokIcon className="h-4 w-4" />
                  {st.accounts.length ? t("tiktok.acc.more") : t("tiktok.acc.connect")}
                </a>
              ) : (
                !premium && (
                  <button type="button" onClick={openPremium} className={btnGhost}>
                    <TikTokIcon className="h-4 w-4" />
                    {t("tiktok.acc.more")} <PremiumChip />
                  </button>
                )
              )}
              {st.accounts.length < st.limit && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() =>
                    void run("invite", async () => {
                      setInvite((await inviteTikTok(guildId)).url)
                    })
                  }
                  className={btnGhost}
                >
                  {busy === "invite" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  {t("tiktok.acc.invite")}
                </button>
              )}
            </div>
            {invite && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-2">
                  <input readOnly aria-label={t("tiktok.acc.invite")} value={invite} onFocus={(e) => e.target.select()} className={cn(fieldCls, "flex-1 basis-64")} />
                  <button
                    type="button"
                    className={btnGhost}
                    onClick={() =>
                      navigator.clipboard.writeText(invite).then(
                        () => say(true, t("tiktok.acc.copied")),
                        () => say(false, t("tiktok.acc.copyFail")),
                      )
                    }
                  >
                    <Copy className="h-4 w-4" />
                    {t("tiktok.acc.copy")}
                  </button>
                </div>
                <p className="text-xs text-white/45">{t("tiktok.acc.inviteHint")}</p>
              </div>
            )}
          </>
        )}
      </Section>

      <div className="lc-tabs flex flex-wrap" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {t(`tiktok.tab.${k}`)}
            {k === "live" && live.length > 0 && <span className="h-2 w-2 rounded-full bg-red-400" />}
          </button>
        ))}
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {tab === "videos" && (
            <>
              <Section title={t("tiktok.v.title")}>
                <Row>
                  {t("tiktok.channel")}
                  <ChannelPick value={s.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("tiktok.channel")} />
                </Row>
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
                <textarea ref={area} aria-label={t("tiktok.text")} className={cn(fieldCls, "min-h-[72px] w-full")} maxLength={1500} value={s.template} onChange={(e) => set({ template: e.target.value })} />
                <Vars onPick={(v) => insert("template", v)} t={t} />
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
                <p className="text-xs text-white/45">{t("tiktok.v.hint")}</p>
                <button
                  type="button"
                  disabled={!!busy || !acc || dirty}
                  title={dirty ? t("tiktok.saveFirst") : undefined}
                  onClick={() => void run("test", async () => void (await testTikTok(guildId)), t("tiktok.testOk", { ch: chName(st.settings.channelId) ?? "" }))}
                  className={btnGhost}
                >
                  {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {t("tiktok.test")}
                </button>
              </Section>
              <Section title={t("tiktok.wow.title")}>
                <Toggle checked={s.pulse} disabled={s.look === "text"} onChange={(v) => set({ pulse: v })} label={t("tiktok.wow.pulse")} hint={t("tiktok.wow.pulseHint")} />
                <Toggle checked={premium && s.milestones} onChange={gated((v) => set({ milestones: v }))} chip={!premium} label={t("tiktok.wow.miles")} hint={t("tiktok.wow.milesHint")} />
                <Toggle checked={premium && s.recap} onChange={gated((v) => set({ recap: v }))} chip={!premium} label={t("tiktok.wow.recap")} hint={t("tiktok.wow.recapHint")} />
              </Section>
              {st.posts.length > 0 && (
                <Section title={t("tiktok.posts")}>
                  <ul className="divide-y divide-white/5">
                    {st.posts.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-white/85">{p.title || t("tiktok.noTitle")}</span>
                          <span className="text-xs text-white/40">{new Date(p.publishedAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}</span>
                        </span>
                        <Spark h={p.history} />
                        <span className="w-14 text-right font-semibold tabular-nums text-white">{compact(p.views)}</span>
                        <a href={p.url} target="_blank" rel="noreferrer" aria-label={t("tiktok.open")} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </>
          )}

          {tab === "live" && (
            <>
              <Section title={t("tiktok.live.title")}>
                <p className="text-sm text-white/65">{t("tiktok.live.why")}</p>
                {live.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-sm text-white">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" />
                    <span className="min-w-0 flex-1">
                      <b>@{l.username}</b> <span className="text-white/60">{t("tiktok.live.until", { time: new Date(l.endsAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" }) })}</span>
                    </span>
                    <button type="button" disabled={!!busy} onClick={() => void run(l.id, () => endTikTokLive(guildId, l.id), t("tiktok.live.ended"))} className={btnGhost}>
                      {busy === l.id && <Loader2 className="h-4 w-4 animate-spin" />}
                      {t("tiktok.live.end")}
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <input aria-label={t("tiktok.live.streamTitle")} placeholder={t("tiktok.live.streamTitle")} maxLength={150} value={liveTitle} onChange={(e) => setLiveTitle(e.target.value)} className={cn(fieldCls, "flex-1 basis-56")} />
                  <button
                    type="button"
                    disabled={!!busy || dirty}
                    title={dirty ? t("tiktok.saveFirst") : undefined}
                    onClick={() =>
                      void run(
                        "live",
                        async () => {
                          const d = await startTikTokLive(guildId, liveTitle.trim())
                          setLiveTitle("")
                          return d
                        },
                        t("tiktok.live.started"),
                      )
                    }
                    className={btnGold}
                  >
                    {busy === "live" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                    {t("tiktok.live.go")}
                  </button>
                </div>
                <p className="text-xs text-white/45">{t("tiktok.live.cmd")}</p>
              </Section>
              <Section title={t("tiktok.live.setup")}>
                <Row>
                  {t("tiktok.live.user")}
                  <input
                    aria-label={t("tiktok.live.user")}
                    className={cn(fieldCls, "w-56")}
                    placeholder={acc ? `@${acc.username}` : "@yourname"}
                    maxLength={100}
                    value={s.liveUsername}
                    onChange={(e) => set({ liveUsername: e.target.value })}
                  />
                </Row>
                <Row>
                  {t("tiktok.channel")}
                  <ChannelPick value={s.liveChannelId} onChange={(v) => set({ liveChannelId: v })} list={textCh} none={t("tiktok.live.sameChannel")} label={t("tiktok.channel")} />
                </Row>
                <textarea ref={area} aria-label={t("tiktok.text")} className={cn(fieldCls, "min-h-[72px] w-full")} maxLength={1500} value={s.liveTemplate} onChange={(e) => set({ liveTemplate: e.target.value })} />
                <Vars onPick={(v) => insert("liveTemplate", v)} t={t} />
                <Row>
                  {t("tiktok.live.auto")}
                  <select aria-label={t("tiktok.live.auto")} className={cn(fieldCls, "w-28")} value={s.liveHours} onChange={(e) => set({ liveHours: Number(e.target.value) })}>
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {t("tiktok.live.hours", { n: h })}
                      </option>
                    ))}
                  </select>
                </Row>
                <p className="text-xs text-white/45">{t("tiktok.live.pingHint")}</p>
              </Section>
            </>
          )}

          {tab === "counter" && (
            <>
              <Section title={t("tiktok.c.title")}>
                <Toggle checked={s.counterEnabled} disabled={!acc && !s.counterEnabled} onChange={(v) => set({ counterEnabled: v })} label={t("tiktok.c.on")} hint={acc ? t("tiktok.c.onHint") : t("tiktok.c.needAcc")} />
                <Row>
                  {t("tiktok.c.name")}
                  <input aria-label={t("tiktok.c.name")} className={cn(fieldCls, "w-64")} maxLength={80} value={s.counterFormat} onChange={(e) => set({ counterFormat: e.target.value })} />
                </Row>
                <p className="text-xs text-white/45">{t("tiktok.c.hint")}</p>
              </Section>
              <Section title={t("tiktok.g.title")} chip={!premium}>
                <p className="text-sm text-white/65">{t("tiktok.g.text")}</p>
                <Link to="/goals" className={btnGhost}>
                  {t("tiktok.g.open")}
                </Link>
              </Section>
            </>
          )}
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          {kinds.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {kinds.map((k) => (
                <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", kind === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
                  {t(`tiktok.pv.${k}`)}
                </button>
              ))}
            </div>
          )}
          <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
            {tab === "counter" ? (
              <div className="space-y-1 text-[15px]" style={{ color: "#949ba4" }}>
                <p className="px-2 text-[12px] font-semibold"># {chName(s.channelId) ?? "general"}</p>
                <p className={cn("truncate rounded px-2 py-1.5 font-medium", !s.counterEnabled && "opacity-40")} style={{ background: "#404249", color: "#f2f3f5" }}>
                  🔊 {s.counterFormat.replace("{count}", compact(acc?.followers ?? 12840))}
                </p>
              </div>
            ) : (
              <>
                <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
                  # {chName(tab === "live" ? (s.liveChannelId ?? s.channelId) : s.channelId) ?? "tiktok"}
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
                      <Message kind={kind} s={s} who={who} ping={pingLabel} />
                    </p>
                    {kind === "video" && s.look === "text" ? (
                      <p className="break-all text-[14px]" style={{ color: "#00a8fc" }}>
                        https://www.tiktok.com/@{acc?.username || "yourname"}/video/…
                      </p>
                    ) : img.key === imgKey ? (
                      img.url ? (
                        <img src={img.url} alt={t(`tiktok.pv.${kind}`)} className="w-full rounded-lg" />
                      ) : (
                        <p className="text-xs text-white/50">{t("tiktok.pv.fail")}</p>
                      )
                    ) : (
                      <div className="grid aspect-[16/9] w-full place-items-center rounded-lg bg-black/20">
                        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
                      </div>
                    )}
                    {kind !== "recap" && !(kind === "video" && s.look === "text") && (
                      <span className="inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                        {kind === "live" ? "Watch LIVE" : kind === "followers" ? "Open the profile" : "Watch on TikTok"} <ExternalLink className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="text-xs leading-relaxed text-white/45">
            {tab !== "counter" && img.sample && kind !== "live" ? `${t("tiktok.pv.sample")} ` : ""}
            {t(`tiktok.pv.hint.${tab === "counter" ? "counter" : kind}`)}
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

// ── bits ──────────────────────────────────────────────────

const btnGhost = "inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
const btnGold = "inline-flex items-center gap-2 rounded-xl bg-amber-300 px-4 py-2 text-sm font-semibold text-[#241f45] hover:bg-amber-200 disabled:opacity-40"

function Account({ a, confirm, busy, onAsk, onRemove, connectUrl }: { a: TikTokAccountRow; confirm: boolean; busy: boolean; onAsk: () => void; onRemove: () => void; connectUrl: string }) {
  const { t } = useTranslation()
  const [broken, setBroken] = useState(false)
  const stat = (n: number, k: string) => (
    <span className="text-center">
      <b className="block text-base tabular-nums text-white">{compact(n)}</b>
      <span className="text-[11px] text-white/45">{t(`tiktok.acc.${k}`)}</span>
    </span>
  )
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-white/10 bg-black/20 px-4 py-3">
      {a.avatarUrl && !broken ? (
        <img src={a.avatarUrl} alt="" onError={() => setBroken(true)} className="h-11 w-11 rounded-full object-cover" />
      ) : (
        <span className="grid h-11 w-11 place-items-center rounded-full bg-violet-500/40 font-bold text-white">{(a.displayName || "T").slice(0, 1).toUpperCase()}</span>
      )}
      <span className="min-w-0 flex-1 basis-40">
        <b className="block truncate text-white">{a.displayName}</b>
        <span className="text-xs text-white/45">@{a.username}</span>
      </span>
      {stat(a.followers, "followers")}
      {stat(a.likes, "likes")}
      {stat(a.videoCount, "videos")}
      {confirm ? (
        <span className="flex gap-2">
          <button type="button" onClick={onRemove} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-red-500/80 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("tiktok.acc.removeYes")}
          </button>
          <button type="button" onClick={onAsk} className={btnGhost}>
            {t("common.cancel")}
          </button>
        </span>
      ) : (
        <button type="button" onClick={onAsk} aria-label={t("tiktok.acc.remove")} title={t("tiktok.acc.remove")} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
      {confirm && <p className="basis-full text-xs text-white/50">{t("tiktok.acc.removeHint")}</p>}
      {a.status === "revoked" && (
        <p className="flex basis-full flex-wrap items-center gap-2 text-sm text-amber-200">
          <AlertTriangle className="h-4 w-4" />
          {t("tiktok.acc.revoked")}
          <a href={connectUrl} className="font-semibold underline underline-offset-2">
            {t("tiktok.acc.again")}
          </a>
        </p>
      )}
      {a.paused && a.status === "active" && (
        <p className="basis-full text-xs text-amber-200">
          {t("tiktok.acc.paused")} <PremiumChip />
        </p>
      )}
    </div>
  )
}

function Section({ title, sub, chip, children }: { title: string; sub?: string; chip?: boolean; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="flex flex-wrap items-center gap-x-2 text-base font-semibold text-white">
        {title}
        {chip && <PremiumChip />}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">{children}</div>
}

function Seg<V extends string>({ value, options, onChange }: { value: V; options: { v: V; label: ReactNode }[]; onChange: (v: V) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ checked, onChange, label, hint, disabled, chip }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; chip?: boolean }) {
  return (
    <div className={cn("flex items-start gap-3 text-sm text-white/80", disabled && "opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-amber-300" : "bg-white/15")}
      >
        <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
      </button>
      <span>
        {label} {chip && <PremiumChip />}
        {hint && <span className="block text-xs text-white/40">{hint}</span>}
      </span>
    </div>
  )
}

function ChannelPick({ value, onChange, list, none, label }: { value: string | null; onChange: (v: string | null) => void; list: Channel[]; none: string; label: string }) {
  return (
    <select aria-label={label} className={cn(fieldCls, "w-56")} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{none}</option>
      {list.map((c) => (
        <option key={c.id} value={c.id}>
          # {c.name}
        </option>
      ))}
    </select>
  )
}

function Vars({ onPick, t }: { onPick: (v: string) => void; t: (k: string) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
      {t("giveaways.set.insert")}
      {VARS.map((v) => (
        <button key={v} type="button" title={t(`tiktok.var.${v.slice(1, -1)}`)} onClick={() => onPick(v)} className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-500/20">
          {v}
        </button>
      ))}
    </div>
  )
}

function Spark({ h }: { h: [number, number][] }) {
  if (h.length < 2) return <span className="w-16" />
  const mx = h[h.length - 1][0] || 1
  const my = Math.max(...h.map((p) => p[1]), 1)
  return (
    <svg viewBox="0 0 64 24" className="h-6 w-16 shrink-0" aria-hidden="true">
      <polyline points={["0,22", ...h.map(([x, y]) => `${(x / mx) * 62 + 1},${22 - (y / my) * 20}`)].join(" ")} fill="none" stroke="#ffda78" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** The message text as Discord shows it: bold, mention highlight, variables filled in. */
function Message({ kind, s, who, ping }: { kind: TikTokPreviewKind; s: TikTokSettingsWire; who: string; ping: string }) {
  const tpl =
    kind === "video"
      ? s.template
      : kind === "live"
        ? s.liveTemplate
        : kind === "views"
          ? "🚀 **{creator}**'s TikTok just passed **100K views**!"
          : kind === "followers"
            ? "🎉 **{creator}** just reached a new follower milestone on TikTok!"
            : "📅 **{creator}**'s week on TikTok"
  const parts = tpl
    .replaceAll("{creator}", who)
    .replaceAll("{title}", "your video caption")
    .replaceAll("{link}", "https://www.tiktok.com/…")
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
