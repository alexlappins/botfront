import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, Check, ExternalLink, Loader2, Plus, Send, MonitorPlay, Trash2, Undo2, Wand2, X } from "lucide-react"

import {
  ApiError,
  addKickChannel,
  editKickChannel,
  getChannels,
  getGuildRoles,
  getKick,
  kickPreview,
  removeKickChannel,
  saveKick,
  testKick,
  type Channel,
  type GuildRole,
  type KickChannelRow,
  type KickPreviewKind,
  type KickSettingsWire,
  type KickState,
} from "@/lib/api"
import { BOT_AVATAR } from "@/lib/bot-avatar"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { btnGhost, btnGold, compact, fieldCls } from "@/lib/platform-ui"
import { ChannelPick, Row, Section, Seg, Toggle } from "@/components/platform-bits"
import { HelpLink } from "@/components/help-link"
import { PremiumChip, usePremiumModal } from "@/components/premium"

/**
 * Kick page: streamers on top (each may have an own channel and, with Premium,
 * a list of games), then the one message that goes "live → games → story",
 * and the subscriber counter.
 */

type Tab = "streams" | "counter"
const TABS: Tab[] = ["streams", "counter"]
const HELP_TAB: Record<Tab, string> = { streams: "kick#message", counter: "kick#counter" }
const KINDS: KickPreviewKind[] = ["live", "ended"]
const VARS = ["{ping}", "{creator}", "{game}", "{title}", "{link}"]
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")

export function KickPage() {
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
  const { t } = useTranslation()
  const openPremium = usePremiumModal()
  const [st, setSt] = useState<KickState | null>(null)
  const [s, setS] = useState<KickSettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("streams")
  const [pv, setPv] = useState<KickPreviewKind>("live")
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
    Promise.all([getKick(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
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

  const kind = pv
  const imgKey = `${kind}:${rev}`
  const ready = Boolean(st)
  useEffect(() => {
    if (!ready) return
    let url: string | null = null
    let alive = true
    kickPreview(guildId, kind)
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
  const set = (p: Partial<KickSettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = (id: string | null) => textCh.find((c) => c.id === id)?.name
  const first = st.channels[0]
  const take = (d: KickState) => {
    setS((x) => (x && !same(x, st.settings) ? x : d.settings))
    setSt(d)
    setRev((n) => n + 1)
  }

  async function run(key: string, fn: () => Promise<KickState | void>, okText?: string) {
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
      const patch: Partial<KickSettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof KickSettingsWire)[]) if (!same(s![k], st!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const d = await saveKick(guildId, patch)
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

  const insert = (v: string) => {
    const el = area.current
    const cur = s.template
    const at = el ? el.selectionStart : cur.length
    set({ template: `${cur.slice(0, at)}${v}${cur.slice(el ? el.selectionEnd : at)}` })
  }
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
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <MonitorPlay className="h-7 w-7 text-violet-400" />
            Kick
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("kick.sub")}</p>
          <HelpLink to="kick" />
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
          <span>{t("kick.lastError", { text: st.lastError })}</span>
        </p>
      )}

      <Section title={t("kick.ch.title")} sub={t("tiktok.acc.sub", { n: st.channels.length, max: st.limit })}>
        {!st.configured ? (
          <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("kick.ch.soon")}</p>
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
                  const d = await addKickChannel(guildId, adding.trim())
                  setAdding("")
                  return d
                },
                t("kick.ch.added"),
              )
            }}
          >
            <input aria-label={t("kick.ch.input")} placeholder={t("kick.ch.input")} maxLength={200} value={adding} onChange={(e) => setAdding(e.target.value)} className={cn(fieldCls, "flex-1 basis-56")} />
            <button type="submit" disabled={!!busy || !adding.trim()} className={btnGold}>
              {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("kick.ch.add")}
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
                premium={premium}
                openPremium={openPremium}
                onEdit={(p) => void run(c.id, () => editKickChannel(guildId, c.id, p), t("tiktok.saved"))}
                onRemove={() =>
                  void run(
                    c.id,
                    async () => {
                      const d = await removeKickChannel(guildId, c.id)
                      setConfirmId(null)
                      return d
                    },
                    t("kick.ch.removed"),
                  )
                }
              />
            ))}
          </ul>
        )}
        <p className="text-xs text-white/45">{t("kick.ch.hint")}</p>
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
            {t(`kick.tab.${k}`)}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {tab === "streams" && (
            <Section title={t("kick.s.title")}>
              <p className="text-sm text-white/65">{t("kick.s.why")}</p>
              <ol className="grid gap-2 sm:grid-cols-3">
                {(["live", "game", "ended"] as const).map((k, i) => (
                  <li key={k} className="rounded-xl border border-white/10 p-3 text-sm">
                    <b className="block text-white">
                      {i + 1}. {t(`kick.s.step.${k}.name`)}
                    </b>
                    <span className="text-xs text-white/50">{t(`kick.s.step.${k}.text`)}</span>
                  </li>
                ))}
              </ol>
              <Row>
                {t("tiktok.channel")}
                <ChannelPick value={s.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("tiktok.channel")} />
              </Row>
              {pingRow}
              <textarea ref={area} aria-label={t("tiktok.text")} className={cn(fieldCls, "min-h-[72px] w-full")} maxLength={1500} value={s.template} onChange={(e) => set({ template: e.target.value })} />
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
                {t("giveaways.set.insert")}
                {VARS.map((v) => (
                  <button key={v} type="button" onClick={() => insert(v)} className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-500/20">
                    {v}
                  </button>
                ))}
              </div>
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
              <Toggle checked={s.bell} onChange={(v) => set({ bell: v })} label={t("kick.s.bell")} hint={t("kick.s.bellHint")} />
              <Toggle checked={s.pulse && s.look === "card"} disabled={s.look === "text"} onChange={(v) => set({ pulse: v })} label={t("kick.s.pulse")} hint={t("kick.s.pulseHint")} />
              <Toggle checked={s.story} onChange={(v) => set({ story: v })} label={t("kick.s.story")} hint={t("kick.s.storyHint")} />
              <p className="text-xs text-white/45">{t("kick.s.hint")}</p>
              <button
                type="button"
                disabled={!!busy || !first || dirty}
                title={dirty ? t("tiktok.saveFirst") : undefined}
                onClick={() => void run("test", async () => void (await testKick(guildId)), t("tiktok.testOk", { ch: chName(st.settings.channelId) ?? "" }))}
                className={btnGhost}
              >
                {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {t("tiktok.test")}
              </button>
            </Section>
          )}

          {tab === "counter" && (
            <Section title={t("kick.c.title")}>
              <Toggle checked={s.counterEnabled} disabled={!first && !s.counterEnabled} onChange={(v) => set({ counterEnabled: v })} label={t("tiktok.c.on")} hint={first ? t("tiktok.c.onHint") : t("kick.c.need")} />
              <Row>
                {t("tiktok.c.name")}
                <input aria-label={t("tiktok.c.name")} className={cn(fieldCls, "w-64")} maxLength={80} value={s.counterFormat} onChange={(e) => set({ counterFormat: e.target.value })} />
              </Row>
              <p className="text-xs text-white/45">{t("kick.c.hint")}</p>
            </Section>
          )}
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          {tab !== "counter" && (
            <div className="flex flex-wrap gap-1.5">
              {KINDS.map((k) => (
                <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", kind === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
                  {t(`kick.pv.${k}`)}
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
                  # {chName(s.channelId) ?? "live"}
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
<Message kind={kind} s={s} who={first?.name ?? "Your channel"} ping={pingLabel} />
                    </p>
                    {s.look === "text" ? (
                      <p className="break-all text-[14px]" style={{ color: "#00a8fc" }}>
                        {kind === "live" ? "https://kick.com/…" : "Just Chatting · 35 min, Minecraft · 2 h 15 min"}
                      </p>
                    ) : img.key === imgKey ? (
                      img.url ? (
                        <img src={img.url} alt={t(`kick.pv.${kind}`)} className="w-full rounded-lg" />
                      ) : (
                        <p className="text-xs text-white/50">{t("tiktok.pv.fail")}</p>
                      )
                    ) : (
                      <div className="grid aspect-[2/1] w-full place-items-center rounded-lg bg-black/20">
                        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                        {kind === "live" ? "Watch on Kick" : "Past streams"} <ExternalLink className="h-3.5 w-3.5" />
                      </span>
                      {s.bell && (
                        <span className="rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                          🔔 Ping me next time · 14
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="text-xs leading-relaxed text-white/45">
            {tab !== "counter" && img.sample ? `${t("tiktok.pv.sample")} ` : ""}
            {t(`kick.hint.${tab === "counter" ? "counter" : kind}`)}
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

function ChannelRow({
  c,
  list,
  busy,
  confirm,
  premium,
  openPremium,
  onAsk,
  onEdit,
  onRemove,
}: {
  c: KickChannelRow
  list: Channel[]
  busy: boolean
  confirm: boolean
  premium: boolean
  openPremium: () => void
  onAsk: () => void
  onEdit: (p: { discordChannelId?: string | null; games?: string[] }) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [broken, setBroken] = useState(false)
  const [open, setOpen] = useState(false)
  const [games, setGames] = useState(c.games.join(", "))
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/10 bg-black/20 px-4 py-2.5">
      {c.avatarUrl && !broken ? (
        <img src={c.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-10 w-10 rounded-full object-cover" />
      ) : (
        <span className="grid h-10 w-10 place-items-center rounded-full bg-violet-500/40 font-bold text-white">{(c.name || "K").slice(0, 1).toUpperCase()}</span>
      )}
      <span className="min-w-0 flex-1 basis-36">
        <span className="flex items-center gap-2">
          <b className="truncate text-white">{c.name}</b>
          {c.live && <span className="shrink-0 rounded bg-emerald-400 px-1.5 py-px text-[10px] font-bold text-black">LIVE</span>}
        </span>
        <span className="block truncate text-xs text-white/45">
          {c.live ? [c.live.category, t("kick.ch.watching", { n: compact(c.live.viewers) })].filter(Boolean).join(" · ") : `kick.com/${c.slug}`}
        </span>
      </span>
      <ChannelPick value={c.discordChannelId} onChange={(v) => onEdit({ discordChannelId: v })} list={list} none={t("youtube.ch.common")} label={t("youtube.ch.where", { name: c.name })} />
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
        <button type="button" onClick={onAsk} aria-label={t("youtube.ch.remove", { name: c.name })} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
      <div className="flex min-w-0 basis-full flex-wrap items-center gap-2 text-xs text-white/60">
        {open ? (
          <form
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              onEdit({ games: games.split(",").map((x) => x.trim()).filter(Boolean) })
              setOpen(false)
            }}
          >
            <input autoFocus aria-label={t("kick.ch.games")} placeholder={t("kick.ch.gamesPh")} maxLength={400} value={games} onChange={(e) => setGames(e.target.value)} className={cn(fieldCls, "flex-1 basis-56")} />
            <button type="submit" disabled={busy} className={btnGhost}>
              <Check className="h-4 w-4" />
              {t("kick.ch.gamesOk")}
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => (premium ? setOpen(true) : openPremium())} className="min-w-0 text-left underline decoration-white/20 underline-offset-4 hover:text-white">
            {c.games.length ? t("kick.ch.gamesOnly", { list: c.games.join(", ") }) : t("kick.ch.gamesAny")}
          </button>
        )}
        {!premium && <PremiumChip />}
      </div>
      {c.paused && (
        <p className="basis-full text-xs text-amber-200">
          {t("kick.ch.paused")} <PremiumChip />
        </p>
      )}
    </li>
  )
}

/** The message text as Discord shows it (bot messages are in English, like everywhere else). */
function Message({ kind, s, who, ping }: { kind: KickPreviewKind; s: KickSettingsWire; who: string; ping: string }) {
  const tpl = kind === "live" ? s.template : "⚫ **{creator}** was live on Kick for 3 h 50 min."
  const parts = tpl
    .replaceAll("{creator}", who)
    .replaceAll("{title}", "Your title")
    .replaceAll("{game}", "Minecraft")
    .replaceAll("{link}", "https://kick.com/…")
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
