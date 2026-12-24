import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ChartNoAxesColumn, Check, ExternalLink, Loader2, Play, Plus, Trash2, X } from "lucide-react"

import {
  ApiError,
  deletePoll,
  endPoll,
  getChannels,
  getGuildRoles,
  getPolls,
  pollPreview,
  savePollSettings,
  startPoll,
  type Channel,
  type GuildRole,
  type PollDraft,
  type PollRow,
  type PollSettingsWire,
  type PollsState,
} from "@/lib/api"
import { btnGhost, btnGold, fieldCls } from "@/lib/platform-ui"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { ChannelPick, DiscordPreview, Row, Section, Toggle } from "@/components/platform-bits"
import { HelpLink } from "@/components/help-link"
import { usePremiumModal } from "@/components/premium"

/** Polls: write one and see it at once, running and finished ones, a poll on every stream, who may start them. */

const MAX_OPTIONS = 10
const DURATIONS = [15, 60, 180, 720, 1440, 4320, 10080]
const PRESETS = ["game", "time", "next", "yesno"] as const
const EMPTY: PollDraft = { question: "", options: ["", ""], durationMin: 1440, channelId: null, pingRoleId: null, anonymous: false, multiple: false, secret: false }
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")
const clean = (d: PollDraft): PollDraft => ({ ...d, question: d.question.trim(), options: d.options.map((o) => o.trim()).filter(Boolean) })
const complete = (d: PollDraft) => Boolean(d.question) && new Set(d.options.map((o) => o.toLowerCase())).size >= 2

export function PollsPage() {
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
  const [st, setSt] = useState<PollsState | null>(null)
  const [d, setD] = useState<PollDraft>(EMPTY)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [img, setImg] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 8000)
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([getPolls(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
      .then(([p, ch, r]) => {
        if (!alive) return
        setSt(p)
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

  // Until something is typed, the preview shows the first ready-made poll.
  const typed = clean(d)
  const sample: PollDraft = { ...typed, question: typed.question || t("polls.preset.game.q"), options: typed.options.length >= 2 ? typed.options : (t("polls.preset.game.o", { returnObjects: true }) as string[]) }
  const pvKey = JSON.stringify([sample.question, sample.options, sample.durationMin, sample.anonymous, sample.multiple, sample.secret])
  const ready = Boolean(st)
  useEffect(() => {
    if (!ready) return
    let alive = true
    const wait = setTimeout(() => {
      const [question, options, durationMin, anonymous, multiple, secret] = JSON.parse(pvKey) as [string, string[], number, boolean, boolean, boolean]
      pollPreview(guildId, { ...EMPTY, question, options, durationMin, anonymous, multiple, secret })
        .then((b) => alive && setImg({ url: URL.createObjectURL(b), failed: false }))
        .catch(() => alive && setImg({ url: null, failed: true }))
    }, 500)
    return () => {
      alive = false
      clearTimeout(wait)
    }
  }, [guildId, pvKey, ready])
  useEffect(() => () => void (img.url && URL.revokeObjectURL(img.url)), [img.url])

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!st) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const set = (p: Partial<PollDraft>) => setD((x) => ({ ...x, ...p }))
  const setOption = (i: number, v: string) => set({ options: d.options.map((o, k) => (k === i ? v : o)) })
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = (id: string | null) => textCh.find((c) => c.id === id)?.name
  const live = st.polls.filter((p) => p.status === "live")
  const ended = st.polls.filter((p) => p.status === "ended")
  const s = st.settings
  const durName = (m: number) => (m < 60 ? t("polls.dur.m", { n: m }) : m < 1440 ? t("polls.dur.h", { n: m / 60 }) : t("polls.dur.d", { n: m / 1440 }))

  async function run(key: string, fn: () => Promise<PollsState>, okText: string, after?: () => void) {
    if (busy) return
    setBusy(key)
    try {
      setSt(await fn())
      after?.()
      say(true, okText)
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }
  const save = (patch: Partial<PollSettingsWire>) => void run("settings", () => savePollSettings(guildId, patch), t("polls.saved"))

  function valid(): PollDraft | null {
    const c = clean(d)
    if (!complete(c)) {
      say(false, t("polls.err.fill"))
      return null
    }
    if (!c.channelId) {
      say(false, t("polls.err.channel"))
      return null
    }
    return c
  }
  function start() {
    const c = valid()
    if (!c) return
    if (live.length >= st!.limit && !st!.premium) return openPremium()
    void run("start", () => startPoll(guildId, c), t("polls.started", { ch: chName(c.channelId) ?? "" }), () => setD((x) => ({ ...EMPTY, channelId: x.channelId, pingRoleId: x.pingRoleId })))
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <ChartNoAxesColumn className="h-7 w-7 text-violet-400" />
          {t("polls.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("polls.sub")}</p>
        <HelpLink to="polls" />
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          <Section title={t("polls.new")}>
            <Row>
              {t("polls.ready")}
              {PRESETS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => set({ question: t(`polls.preset.${k}.q`), options: t(`polls.preset.${k}.o`, { returnObjects: true }) as string[] })}
                  className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-200 hover:bg-violet-500/20"
                >
                  {t(`polls.preset.${k}.q`)}
                </button>
              ))}
            </Row>
            <input aria-label={t("polls.question")} placeholder={t("polls.question")} maxLength={200} value={d.question} onChange={(e) => set({ question: e.target.value })} className={cn(fieldCls, "w-full text-base font-semibold")} />
            <ul className="space-y-2">
              {d.options.map((o, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input aria-label={t("polls.answer", { n: i + 1 })} placeholder={t("polls.answer", { n: i + 1 })} maxLength={80} value={o} onChange={(e) => setOption(i, e.target.value)} className={cn(fieldCls, "flex-1")} />
                  {d.options.length > 2 && (
                    <button type="button" aria-label={t("polls.removeAnswer", { n: i + 1 })} onClick={() => set({ options: d.options.filter((_, k) => k !== i) })} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {d.options.length < MAX_OPTIONS && (
              <button type="button" onClick={() => set({ options: [...d.options, ""] })} className={btnGhost}>
                <Plus className="h-4 w-4" />
                {t("polls.addAnswer")}
              </button>
            )}
            <Row>
              {t("polls.channel")}
              <ChannelPick value={d.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("polls.channel")} />
            </Row>
            <Row>
              {t("polls.lasts")}
              <select aria-label={t("polls.lasts")} className={cn(fieldCls, "w-40")} value={d.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })}>
                {DURATIONS.map((m) => (
                  <option key={m} value={m}>
                    {durName(m)}
                  </option>
                ))}
              </select>
            </Row>
            <Row>
              {t("polls.ping")}
              <RolePick value={d.pingRoleId} roles={roles} none={t("polls.noPing")} label={t("polls.ping")} onChange={(v) => set({ pingRoleId: v })} />
            </Row>
            <Toggle checked={d.multiple} onChange={(v) => set({ multiple: v })} label={t("polls.multiple")} />
            <Toggle checked={d.anonymous} onChange={(v) => set({ anonymous: v })} label={t("polls.anonymous")} hint={t("polls.anonymousHint")} />
            <Toggle checked={d.secret} onChange={(v) => set({ secret: v })} label={t("polls.secret")} hint={t("polls.secretHint")} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={start} disabled={!!busy} className={btnGold}>
                {busy === "start" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                {t("polls.start")}
              </button>
              {!st.premium && <span className="text-xs text-white/45">{t("polls.freeLine", { n: live.length, max: st.limit })}</span>}
            </div>
          </Section>

          <Section title={t("polls.list")}>
            {!st.polls.length && <p className="text-sm text-white/50">{t("polls.none")}</p>}
            <ul className="space-y-2">
              {[...live, ...ended].map((p) => (
                <PollItem
                  key={p.id}
                  p={p}
                  guildId={guildId}
                  ch={chName(p.channelId)}
                  busy={busy === p.id}
                  confirm={confirmId === p.id}
                  onAsk={() => setConfirmId(confirmId === p.id ? null : p.id)}
                  onEnd={() => void run(p.id, () => endPoll(guildId, p.id), t("polls.ended"))}
                  onDelete={() => void run(p.id, () => deletePoll(guildId, p.id), t("polls.deleted"), () => setConfirmId(null))}
                />
              ))}
            </ul>
          </Section>

          <Section title={t("polls.stream.title")} chip={!st.premium}>
            <p className="text-sm text-white/65">{t("polls.stream.text")}</p>
            {s.streamDraft && (
              <p className="rounded-xl border border-white/10 bg-black/20 px-4 py-2.5 text-sm">
                <b className="text-white">{s.streamDraft.question}</b>
                <span className="block text-xs text-white/50">
                  {s.streamDraft.options.join(" · ")} · #{chName(s.streamDraft.channelId) ?? "?"}
                </span>
              </p>
            )}
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                if (!st.premium) return openPremium()
                const c = valid()
                if (c) save({ streamDraft: c, streamEnabled: true })
              }}
              className={btnGhost}
            >
              {t(s.streamDraft ? "polls.stream.replace" : "polls.stream.use")}
            </button>
            {s.streamDraft && <Toggle checked={s.streamEnabled && st.premium} disabled={!!busy} onChange={(v) => (v && !st.premium ? openPremium() : save({ streamEnabled: v }))} label={t("polls.stream.on")} hint={t("polls.stream.onHint")} />}
          </Section>

          <Section title={t("polls.weight.title")} chip={!st.premium}>
            <p className="text-sm text-white/65">{t("polls.weight.text")}</p>
            {s.weights.map((w) => (
              <Row key={w.roleId}>
                <span className="min-w-0 truncate font-medium text-white">@{roles.find((r) => r.id === w.roleId)?.name ?? "?"}</span>
                <select aria-label={t("polls.weight.title")} disabled={!!busy || !st.premium} className={cn(fieldCls, "w-24")} value={w.weight} onChange={(e) => save({ weights: s.weights.map((x) => (x.roleId === w.roleId ? { ...x, weight: Number(e.target.value) } : x)) })}>
                  {[2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      ×{n}
                    </option>
                  ))}
                </select>
                <button type="button" disabled={!!busy} aria-label={t("polls.weight.remove")} onClick={() => save({ weights: s.weights.filter((x) => x.roleId !== w.roleId) })} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
                  <X className="h-4 w-4" />
                </button>
              </Row>
            ))}
            {s.weights.length < 10 && <RolePick value={null} roles={roles.filter((r) => !s.weights.some((w) => w.roleId === r.id))} none={t("polls.addRole")} label={t("polls.weight.title")} onChange={(v) => v && (st.premium ? save({ weights: [...s.weights, { roleId: v, weight: 2 }] }) : openPremium())} />}
          </Section>

          <Section title={t("polls.who.title")}>
            <p className="text-sm text-white/65">{t("polls.who.text")}</p>
            <div className="flex flex-wrap items-center gap-2">
              {s.managerRoleIds.map((id) => (
                <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-sm">
                  @{roles.find((r) => r.id === id)?.name ?? "?"}
                  <button type="button" disabled={!!busy} aria-label={t("polls.weight.remove")} onClick={() => save({ managerRoleIds: s.managerRoleIds.filter((x) => x !== id) })} className="text-white/45 hover:text-red-300">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
              <RolePick value={null} roles={roles.filter((r) => !s.managerRoleIds.includes(r.id))} none={t("polls.addRole")} label={t("polls.who.title")} onChange={(v) => v && save({ managerRoleIds: [...s.managerRoleIds, v] })} />
            </div>
          </Section>
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          <DiscordPreview
            channel={chName(d.channelId) ?? "general"}
            text={
              <>
                📊 <b style={{ color: "#f2f3f5" }}>{sample.question}</b>
                {"\nPress a button to vote"}
              </>
            }
            img={img.url}
            alt={t("polls.title")}
            failed={img.failed ? t("tiktok.pv.fail") : null}
            buttons={sample.options}
          />
          <p className="text-xs leading-relaxed text-white/45">{t("polls.pvHint")}</p>
        </aside>
      </div>

      {flash && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <p role="status" className={cn("flex items-center gap-2 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-3 text-sm font-medium shadow-2xl", flash.ok ? "text-emerald-300" : "text-red-300")}>
            {flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />}
            {flash.text}
          </p>
        </div>
      )}
    </div>
  )
}

function RolePick({ value, roles, none, label, onChange }: { value: string | null; roles: GuildRole[]; none: string; label: string; onChange: (v: string | null) => void }) {
  return (
    <select aria-label={label} className={cn(fieldCls, "w-56")} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{none}</option>
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          @{r.name}
        </option>
      ))}
    </select>
  )
}

function PollItem({ p, guildId, ch, busy, confirm, onAsk, onEnd, onDelete }: { p: PollRow; guildId: string; ch?: string; busy: boolean; confirm: boolean; onAsk: () => void; onEnd: () => void; onDelete: () => void }) {
  const { t, i18n } = useTranslation()
  const live = p.status === "live"
  const total = p.votes.reduce((a, b) => a + b, 0)
  const best = Math.max(...p.votes)
  const when = new Date(live ? p.endsAt : (p.endedAt ?? p.endsAt)).toLocaleString(i18n.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  return (
    <li className="space-y-2.5 rounded-xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 basis-48">
          <b className="break-words text-white">{p.question}</b>
          <span className="block text-xs text-white/45">
            #{p.number} · {ch ? `#${ch} · ` : ""}
            {t(live ? "polls.endsAt" : "polls.endedAt", { when })} · {t("polls.voters", { n: p.voters })}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {p.messageId && (
            <a href={`https://discord.com/channels/${guildId}/${p.channelId}/${p.messageId}`} target="_blank" rel="noopener noreferrer" aria-label={t("polls.open")} title={t("polls.open")} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-white">
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
          {live && (
            <button type="button" onClick={onEnd} disabled={busy} className={btnGhost}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("polls.end")}
            </button>
          )}
          {confirm ? (
            <>
              <button type="button" onClick={onDelete} disabled={busy} className="rounded-xl bg-red-500/80 px-3 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">
                {t("polls.deleteYes")}
              </button>
              <button type="button" onClick={onAsk} className={btnGhost}>
                {t("common.cancel")}
              </button>
            </>
          ) : (
            <button type="button" onClick={onAsk} aria-label={t("polls.delete")} title={t("polls.delete")} className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-red-300">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </span>
      </div>
      <ul className="space-y-1">
        {p.options.map((o, i) => (
          <li key={i} className="relative flex items-center justify-between gap-3 overflow-hidden rounded-lg bg-white/[0.04] px-3 py-1.5 text-sm">
            <span aria-hidden className={cn("absolute inset-y-0 left-0", best > 0 && p.votes[i] === best ? "bg-amber-300/25" : "bg-violet-500/20")} style={{ width: `${total ? (p.votes[i] / total) * 100 : 0}%` }} />
            <span className="relative min-w-0 truncate text-white/85">{o}</span>
            <span className="relative shrink-0 tabular-nums text-white/70">{p.votes[i]}</span>
          </li>
        ))}
      </ul>
    </li>
  )
}
