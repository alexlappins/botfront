import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, Check, Loader2, Plus, RefreshCw, Send, Trash2, Twitch, Undo2, Wand2, X } from "lucide-react"
import {
  ALERT_EVENT_KEYS,
  ApiError,
  addLiveRoleBinding,
  addTwitchSubscription,
  copyCardToAll,
  createLiveRoleConfig,
  deleteLiveRoleConfig,
  disconnectTwitch,
  getChannels,
  getEventAlerts,
  getGuildRoles,
  getLiveRoleState,
  getScheduleSync,
  getTwitchConnections,
  getTwitchDiagnostics,
  getTwitchSubscriptions,
  removeLiveRoleBinding,
  removeTwitchSubscription,
  resubscribeTwitch,
  scheduleSyncNow,
  searchGuildMembers,
  testEventAlert,
  testTwitchNotification,
  toggleTwitchModule,
  twitchConnectUrl,
  updateEventAlert,
  updateLiveRoleConfig,
  updateScheduleSync,
  updateTwitchSubscription,
  type AlertEventTypeKey,
  type Channel,
  type EventAlertRow,
  type GuildMemberHit,
  type GuildRole,
  type LiveRoleBindingRow,
  type LiveRoleConfigRow,
  type ScheduleSyncWire,
  type TemplateButton,
  type TwitchConnectionRow,
  type TwitchDiagnostics,
  type TwitchListResponse,
  type TwitchSubscription,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { emptyEmbedForm, parseEmbedJsonToForm, serializeFormToEmbedJson, type EmbedFormState } from "@/components/template-embed-builder"
import { usableButtons, validateButtonsClientSide } from "@/components/template-buttons-editor"
import { ImageUploadField } from "@/components/image-upload-field"
import { WordSwitch } from "@/components/word-switch"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, usePremiumModal } from "@/components/premium"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

/**
 * Twitch page. Four tabs: stream notifications (tracked channels + the look
 * of the "live" message with a Discord preview), channel events (follows,
 * subs, raids…), the "live" role and schedule sync. One Save bar writes only
 * what changed; list actions (add/remove a channel, a binding, a connection)
 * happen at once, as before.
 */

type Tab = "live" | "events" | "role" | "schedule"
const HELP_TAB: Record<Tab, string> = { live: "stream-alerts", events: "twitch-events", role: "live-role", schedule: "stream-schedule" }
type Look = "card" | "embed" | "text" | "image"
type Ping = "none" | "here" | "everyone" | "role"

type SubEdit = {
  channelId: string
  enabled: boolean
  content: string
  look: Look
  embed: EmbedFormState
  /** Old-style frame settings (title/colour templates) exist on this channel. */
  legacy: boolean
  buttons: TemplateButton[]
  imageUrl: string | null
  offOn: boolean
  offText: string
}
type EvEdit = { enabled: boolean; channelId: string | null; format: "text" | "embed" | "card"; template: string; imageUrl: string | null }
type RoleEdit = { enabled: boolean; roleId: string; filterText: string; blacklist: string[] }
type SchedEdit = { enabled: boolean; titleTemplate: string; descriptionTemplate: string; coverUrl: string | null }
type Form = {
  module: boolean
  subs: Record<string, SubEdit>
  events: Partial<Record<AlertEventTypeKey, EvEdit>>
  roles: Record<string, RoleEdit>
  sched: SchedEdit | null
}

const EV_EMOJI: Record<AlertEventTypeKey, string> = { follow: "💜", sub: "⭐", resub: "🔁", gift: "🎁", bits: "💎", raid: "⚔️", hype_train: "🚂" }
const SAMPLE: Record<string, string> = { streamer: "LunaPlays", title: "cozy night stream", game: "Stardew Valley", viewers: "128", url: "https://twitch.tv/lunaplays", started_at: "20:01" }
const TWITCH_PURPLE = "#9146FF"
const fieldCls = "w-full min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isText = (c: Channel) => c.type === 0 || c.type === 5

const PING_RE = /^(@everyone|@here|<@&\d+>)\s*/

function pingOf(content: string): { ping: Ping; roleId: string } {
  const m = PING_RE.exec(content)
  if (!m) return { ping: "none", roleId: "" }
  if (m[1] === "@everyone") return { ping: "everyone", roleId: "" }
  if (m[1] === "@here") return { ping: "here", roleId: "" }
  return { ping: "role", roleId: m[1].slice(3, -1) }
}

function withPing(content: string, ping: Ping, roleId: string): string {
  const rest = content.replace(PING_RE, "")
  if (ping === "everyone") return `@everyone ${rest}`
  if (ping === "here") return `@here ${rest}`
  if (ping === "role" && roleId) return `<@&${roleId}> ${rest}`
  return rest
}

/** Mirrors the bot's hasCustomLegacy(): old frame settings that differ from the stock ones. */
function legacyCustom(sub: TwitchSubscription): boolean {
  const c = sub.embedConfig ?? {}
  const differs = (v: string | undefined, std: string) => Boolean(v?.trim()) && v!.trim().toLowerCase() !== std.toLowerCase()
  return (
    differs(c.titleTemplate, "{streamer} is live on Twitch!") ||
    differs(c.descriptionTemplate, "**{title}**") ||
    differs(c.color, TWITCH_PURPLE) ||
    c.showThumbnail === false ||
    c.showGame === false ||
    c.showStreamerAvatar === false
  )
}

function subEdit(sub: TwitchSubscription): SubEdit {
  const hasJson = !!sub.embedJson && Object.keys(sub.embedJson).length > 0
  const legacy = legacyCustom(sub)
  const look: Look = sub.format === "text" ? "text" : sub.format === "image" ? "image" : hasJson || legacy ? "embed" : "card"
  return {
    channelId: sub.discordChannelId,
    enabled: sub.enabled,
    content: sub.contentTemplate ?? sub.embedConfig?.contentTemplate ?? "",
    look,
    embed: parseEmbedJsonToForm(sub.embedJson ?? null),
    legacy,
    buttons: sub.buttons ?? [],
    imageUrl: sub.imageUrl ?? null,
    offOn: Boolean(sub.offlineEnabled),
    offText: sub.offlineTemplate ?? "",
  }
}

function evEdit(r: EventAlertRow): EvEdit {
  return { enabled: r.enabled, channelId: r.channelId, format: r.format, template: r.template ?? "", imageUrl: r.cardConfig?.imageUrl ?? r.cardConfig?.backgroundUrl ?? null }
}

function embedJsonOf(form: EmbedFormState): Record<string, unknown> | null {
  const s = serializeFormToEmbedJson(form)
  if (!s) return null
  const parsed = JSON.parse(s) as { embeds?: Record<string, unknown>[] }
  return parsed.embeds?.[0] ?? null
}

function fill(tpl: string): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => SAMPLE[k] ?? m)
}

// ─────────────────────────────────────────────────────────────

export function TwitchPage() {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()
  const { premium } = usePremium()
  const openPremium = usePremiumModal()

  const [tab, setTab] = useState<Tab>("live")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [list, setList] = useState<TwitchListResponse | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [events, setEvents] = useState<EventAlertRow[] | null>(null)
  const [conns, setConns] = useState<TwitchConnectionRow[] | null>(null)
  const [liveRole, setLiveRole] = useState<{ configs: LiveRoleConfigRow[]; bindings: LiveRoleBindingRow[] } | null>(null)
  const [sched, setSched] = useState<ScheduleSyncWire | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [base, setBase] = useState<Form | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 7000)
  }, [])

  async function load(silent = false) {
    if (!guildId) return
    if (!silent) setLoading(true)
    setError(null)
    try {
      const [l, ch, rl, ev, cn, lr, sc] = await Promise.all([
        getTwitchSubscriptions(guildId),
        getChannels(guildId).catch(() => [] as Channel[]),
        getGuildRoles(guildId).catch(() => [] as GuildRole[]),
        getEventAlerts(guildId).catch(() => null),
        getTwitchConnections(guildId).catch(() => null),
        getLiveRoleState(guildId).catch(() => null),
        getScheduleSync(guildId).catch(() => null),
      ])
      const f: Form = {
        module: l.moduleEnabled,
        subs: Object.fromEntries(l.subscriptions.map((s) => [s.id, subEdit(s)])),
        events: Object.fromEntries((ev ?? []).map((r) => [r.eventType, evEdit(r)])),
        roles: Object.fromEntries((lr?.configs ?? []).map((c) => [c.id, { enabled: c.enabled, roleId: c.roleId, filterText: c.filterText ?? "", blacklist: c.blacklist ?? [] }])),
        sched: sc ? { enabled: sc.enabled, titleTemplate: sc.titleTemplate ?? "", descriptionTemplate: sc.descriptionTemplate ?? "", coverUrl: sc.coverUrl } : null,
      }
      setList(l)
      setChannels(ch)
      setRoles(rl.filter((r) => r.id !== guildId))
      setEvents(ev)
      setConns(cn)
      setLiveRole(lr)
      setSched(sc)
      setForm(f)
      setBase(f)
      setSel((cur) => (cur && l.subscriptions.some((s) => s.id === cur) ? cur : (l.subscriptions[0]?.id ?? null)))
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(t("common.noAccess"))
      else setError(e instanceof Error ? e.message : t("twitch.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setForm(null)
    setBase(null)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  const textChannels = useMemo(() => channels.filter(isText), [channels])

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }

  const f = form
  const b = base
  const subDirty = (id: string) => !!f && !!b && !!b.subs[id] && !same(f.subs[id], b.subs[id])
  const changedSubs = f && b ? Object.keys(f.subs).filter(subDirty) : []
  const changedEvents = f && b ? (Object.keys(f.events) as AlertEventTypeKey[]).filter((k) => !same(f.events[k], b.events[k])) : []
  const changedRoles = f && b ? Object.keys(f.roles).filter((id) => !same(f.roles[id], b.roles[id])) : []
  const schedDirty = !!f && !!b && !same(f.sched, b.sched)
  const moduleDirty = !!f && !!b && f.module !== b.module
  const dirty = moduleDirty || changedSubs.length > 0 || changedEvents.length > 0 || changedRoles.length > 0 || schedDirty
  const tabDirty: Record<Tab, boolean> = { live: moduleDirty || changedSubs.length > 0, events: changedEvents.length > 0, role: changedRoles.length > 0, schedule: schedDirty }

  const set = (fn: (x: Form) => Form) => {
    setForm((x) => (x ? fn(x) : x))
    setFlash((fl) => (fl && fl.ok ? null : fl))
  }
  const setSub = (id: string, p: Partial<SubEdit>) => set((x) => ({ ...x, subs: { ...x.subs, [id]: { ...x.subs[id], ...p } } }))

  // ── Validation ───────────────────────────────────────────
  const problems: { tab: Tab; sub?: string; text: string }[] = []
  if (f && list) {
    for (const id of changedSubs) {
      const s = f.subs[id]
      const name = list.subscriptions.find((x) => x.id === id)?.platformUsername ?? ""
      if (!s.channelId) problems.push({ tab: "live", sub: id, text: t("twitch.v2.err.channel", { name }) })
      if (s.look === "image" && !s.imageUrl) problems.push({ tab: "live", sub: id, text: t("twitch.v2.err.image", { name }) })
      if (s.look === "embed" && !embedJsonOf(s.embed) && !s.legacy) problems.push({ tab: "live", sub: id, text: t("twitch.v2.err.embed", { name }) })
      if (s.look === "text" && !s.content.replace(PING_RE, "").trim()) problems.push({ tab: "live", sub: id, text: t("twitch.v2.err.text", { name }) })
      const be = validateButtonsClientSide(s.buttons, t)
      if (be) problems.push({ tab: "live", sub: id, text: `${name}: ${be}` })
    }
  }

  async function save() {
    if (!f || !b || !guildId || !list || saving) return
    if (problems.length) {
      setTab(problems[0].tab)
      if (problems[0].sub) setSel(problems[0].sub)
      say(false, problems[0].text)
      return
    }
    setSaving(true)
    setFlash(null)
    let wrote = false
    let failStep = ""
    let failText = ""
    const step = async (name: string, fn: () => Promise<unknown>) => {
      if (failStep) return
      try {
        await fn()
        wrote = true
      } catch (e) {
        failStep = name
        failText = e instanceof Error ? e.message : String(e)
      }
    }
    for (const id of changedSubs) {
      const s = f.subs[id]
      const o = b.subs[id]
      const name = list.subscriptions.find((x) => x.id === id)?.platformUsername ?? id
      await step(name, () => {
        const body: Parameters<typeof updateTwitchSubscription>[2] = {}
        if (s.channelId !== o.channelId) body.discordChannelId = s.channelId
        if (s.enabled !== o.enabled) body.enabled = s.enabled
        if (s.content !== o.content) body.contentTemplate = s.content.trim() || null
        if (s.look !== o.look || !same(s.embed, o.embed)) {
          if (s.look === "card") {
            // The bot draws its card only when no own frame is set: clear both kinds.
            body.format = "embed"
            body.embedJson = null
            body.embedConfig = { color: "", titleTemplate: "", descriptionTemplate: "", buttonLabel: "", showGame: true, showThumbnail: true, showStreamerAvatar: true }
          } else if (s.look === "embed") {
            body.format = "embed"
            const json = embedJsonOf(s.embed)
            if (json || !s.legacy) body.embedJson = json
          } else {
            body.format = s.look
          }
        }
        if (!same(s.buttons, o.buttons)) body.buttons = usableButtons(s.buttons)
        if (s.imageUrl !== o.imageUrl) body.imageUrl = s.imageUrl
        if (s.offOn !== o.offOn) body.offlineEnabled = s.offOn
        if (s.offText !== o.offText) body.offlineTemplate = s.offText.trim() || null
        return updateTwitchSubscription(guildId, id, body).then(() => setBase((x) => (x ? { ...x, subs: { ...x.subs, [id]: s } } : x)))
      })
    }
    if (moduleDirty) await step(t("twitch.v2.steps.module"), () => toggleTwitchModule(guildId, f.module).then(() => setBase((x) => (x ? { ...x, module: f.module } : x))))
    for (const k of changedEvents) {
      const e = f.events[k]!
      const o = b.events[k]!
      await step(t(`twitchFeat.alerts.types.${k}`), () => {
        const patch: Partial<EventAlertRow> = {}
        if (e.enabled !== o.enabled) patch.enabled = e.enabled
        if (e.channelId !== o.channelId) patch.channelId = e.channelId
        if (e.format !== o.format) patch.format = e.format
        if (e.template !== o.template) patch.template = e.template.trim() || null
        if (e.imageUrl !== o.imageUrl) patch.cardConfig = { imageUrl: e.imageUrl ?? undefined }
        return updateEventAlert(guildId, k, patch).then(() => setBase((x) => (x ? { ...x, events: { ...x.events, [k]: e } } : x)))
      })
    }
    for (const id of changedRoles) {
      const r = f.roles[id]
      const o = b.roles[id]
      await step(t("twitch.v2.steps.role"), () => {
        const patch: Parameters<typeof updateLiveRoleConfig>[2] = {}
        if (r.enabled !== o.enabled) patch.enabled = r.enabled
        if (r.roleId !== o.roleId) patch.roleId = r.roleId
        if (r.filterText !== o.filterText) patch.filterText = r.filterText.trim() || null
        if (!same(r.blacklist, o.blacklist)) patch.blacklist = r.blacklist
        return updateLiveRoleConfig(guildId, id, patch).then(() => setBase((x) => (x ? { ...x, roles: { ...x.roles, [id]: r } } : x)))
      })
    }
    if (schedDirty && f.sched && b.sched) {
      const s = f.sched
      const o = b.sched
      await step(t("twitch.v2.steps.schedule"), () => {
        const patch: Partial<ScheduleSyncWire> = {}
        if (s.enabled !== o.enabled) patch.enabled = s.enabled
        if (s.titleTemplate !== o.titleTemplate) patch.titleTemplate = s.titleTemplate.trim() || null
        if (s.descriptionTemplate !== o.descriptionTemplate) patch.descriptionTemplate = s.descriptionTemplate.trim() || null
        if (s.coverUrl !== o.coverUrl) patch.coverUrl = s.coverUrl
        return updateScheduleSync(guildId, patch).then(() => setBase((x) => (x ? { ...x, sched: s } : x)))
      })
    }
    setSaving(false)
    if (failStep) {
      // Steps that went through are already marked saved; the rest stays on screen to try again.
      say(false, wrote ? t("twitch.v2.savePartly", { step: failStep, error: failText }) : t("twitch.v2.saveNone", { step: failStep, error: failText }))
      return
    }
    await load(true)
    say(true, t("twitch.v2.saved"))
  }

  function undo() {
    setFlash(null)
    if (base) setForm(base)
  }

  const ready = !loading && !error && f && b && list

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Twitch className="h-7 w-7 text-violet-400" />
            Twitch
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("twitch.v2.sub")}</p>
          <HelpLink to="stream-alerts" />
        </div>
        {ready && (
          <WordSwitch
            checked={f.module}
            onChange={(module) => set((x) => ({ ...x, module }))}
            disabled={list.subscriptions.length === 0}
            title={list.subscriptions.length === 0 ? t("twitch.module.addFirstTip") : undefined}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-white/5" role="tablist">
        {(["live", "events", "role", "schedule"] as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {t(`twitch.v2.tabs.${k}`)}
            {ready && k === "live" && <Count n={list.subscriptions.length} />}
            {ready && k === "events" && <Count n={Object.values(f.events).filter((e) => e?.enabled).length} />}
            {ready && k === "role" && liveRole && liveRole.bindings.some((x) => x.isLive) && (
              <span className="rounded-full bg-red-500/80 px-2 py-0.5 text-[10px] font-bold text-white">{t("twitch.v2.liveN", { n: liveRole.bindings.filter((x) => x.isLive).length })}</span>
            )}
            {ready && tabDirty[k] && <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden="true" />}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {loading && !f && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      {ready && !list.configured && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {t("twitch.v2.notConfigured")}
        </div>
      )}

      {ready && tab === "live" && (
        <LiveTab
          guildId={guildId}
          list={list}
          form={f}
          sel={sel}
          setSel={setSel}
          setSub={setSub}
          channels={textChannels}
          roles={roles}
          premium={premium}
          openPremium={openPremium}
          reload={() => void load(true)}
          say={say}
          subDirty={subDirty}
        />
      )}
      {ready && tab === "events" && (
        <EventsTab guildId={guildId} form={f} base={b} set={set} events={events} conns={conns} channels={textChannels} premium={premium} openPremium={openPremium} reload={() => void load(true)} say={say} />
      )}
      {ready && tab === "role" && (
        <RoleTab guildId={guildId} form={f} set={set} state={liveRole} roles={roles} premium={premium} openPremium={openPremium} reload={() => void load(true)} say={say} />
      )}
      {ready && tab === "schedule" && <ScheduleTab guildId={guildId} form={f} set={set} sched={sched} premium={premium} say={say} schedDirty={schedDirty} />}

      {ready && (
        <div className="sticky bottom-[-24px] z-20 pb-6 pt-3" style={{ background: "linear-gradient(to top, #1c1846 72%, rgba(28,24,70,0))" }}>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />}
              <span className="min-w-0">{flash ? flash.text : dirty ? t("twitch.v2.dirty") : t("twitch.v2.clean")}</span>
            </span>
            <button type="button" onClick={undo} disabled={!dirty || saving} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
              {t("twitch.v2.undo")}
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("twitch.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Count({ n }: { n: number }) {
  return <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">{n}</span>
}

function Section({ title, sub, aside, children }: { title: string; sub?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {sub && <span className="text-xs text-white/40">{sub}</span>}
        {aside && <div className="ml-auto flex flex-wrap items-center gap-2">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35", checked ? "bg-amber-300" : "bg-white/15")}
    >
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function Seg<T extends string>({ value, options, onChange, small }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button key={o.v} type="button" onClick={() => onChange(o.v)} className={cn("flex items-center gap-1 rounded-lg font-medium transition-colors", small ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm", value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function ChannelSelect({ channels, value, onChange, allowNone, noneLabel, className }: { channels: Channel[]; value: string | null; onChange: (v: string | null) => void; allowNone?: boolean; noneLabel?: string; className?: string }) {
  const { t } = useTranslation()
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={cn(fieldCls, "w-auto max-w-[240px]", className)}>
      {(allowNone || !value) && <option value="">{noneLabel ?? t("twitch.v2.pickChannel")}</option>}
      {value && !channels.some((c) => c.id === value) && <option value={value}>{t("twitch.v2.gone")}</option>}
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          # {c.name}
        </option>
      ))}
    </select>
  )
}

// ─── Tab: stream notifications ───────────────────────────────

function LiveTab({
  guildId,
  list,
  form: f,
  sel,
  setSel,
  setSub,
  channels,
  roles,
  premium,
  openPremium,
  reload,
  say,
  subDirty,
}: {
  guildId: string
  list: TwitchListResponse
  form: Form
  sel: string | null
  setSel: (id: string | null) => void
  setSub: (id: string, p: Partial<SubEdit>) => void
  channels: Channel[]
  roles: GuildRole[]
  premium: boolean
  openPremium: () => void
  reload: () => void
  say: (ok: boolean, text: string) => void
  subDirty: (id: string) => boolean
}) {
  const { t } = useTranslation()
  const [nick, setNick] = useState("")
  const [addCh, setAddCh] = useState<string | null>(channels[0]?.id ?? null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<"test" | "remove" | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [pv, setPv] = useState<"on" | "off">("on")
  const used = list.subscriptions.length
  const limit = premium ? list.limit : Math.min(list.limit, 1)
  const full = used >= limit
  const sub = list.subscriptions.find((s) => s.id === sel) ?? null
  const s = sub ? f.subs[sub.id] : null

  async function add() {
    if (!premium && used >= 1) return openPremium()
    if (!nick.trim()) return say(false, t("twitch.add.errors.username"))
    if (!addCh) return say(false, t("twitch.add.errors.channel"))
    setAdding(true)
    try {
      const created = await addTwitchSubscription(guildId, { username: nick.trim(), discordChannelId: addCh })
      setNick("")
      setSel(created.id)
      reload()
      say(true, t("twitch.v2.added", { name: created.platformUsername }))
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("twitch.add.errors.generic"))
    } finally {
      setAdding(false)
    }
  }

  async function test() {
    if (!sub) return
    setBusy("test")
    try {
      const r = await testTwitchNotification(guildId, sub.id)
      say(true, t(r.live ? "twitch.list.testSentLive" : "twitch.list.testSent"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("twitch.list.testFailed"))
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    if (!sub) return
    setBusy("remove")
    try {
      await removeTwitchSubscription(guildId, sub.id)
      setConfirmRemove(false)
      setSel(null)
      reload()
      say(true, t("twitch.v2.removed", { name: sub.platformUsername }))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  const lookLabel = (l: Look) => `${t(`twitch.v2.look.${l}.emoji`)} ${t(`twitch.v2.look.${l}.title`)}`

  return (
    <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
      <div className="min-w-0 space-y-4">
        <Section title={t("twitch.v2.channels")} sub={t("twitch.v2.slots", { used, limit })}>
          <div className="space-y-2">
            {list.subscriptions.length === 0 && <p className="text-sm text-white/45">{t("twitch.v2.noChannels")}</p>}
            {list.subscriptions.map((x) => {
              const e = f.subs[x.id]
              const live = x.isLive && e.enabled
              return (
                <div
                  key={x.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSel(x.id)
                    setConfirmRemove(false)
                    setPv("on")
                  }}
                  onKeyDown={(ev) => ev.key === "Enter" && setSel(x.id)}
                  className={cn("grid cursor-pointer grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border-2 px-3 py-2.5 sm:grid-cols-[40px_minmax(0,1fr)_auto_auto_auto]", sel === x.id ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/10 bg-black/20 hover:border-white/25")}
                >
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#9146ff] to-pink-300 text-base font-bold text-white">{x.platformUsername.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-white">
                      {x.platformUsername}
                      {subDirty(x.id) && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-300 align-middle" />}
                    </span>
                    <span className="block truncate text-xs text-white/45">
                      twitch.tv/{x.platformUsername.toLowerCase()} → #{channels.find((c) => c.id === e.channelId)?.name ?? "?"}
                    </span>
                  </span>
                  <span className={cn("hidden whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold sm:inline", live ? "bg-red-500 text-white" : "bg-white/[0.08] text-white/45")}>{live ? `● ${t("twitch.v2.onAir")}` : t("twitch.v2.offAir")}</span>
                  <span className="hidden whitespace-nowrap rounded-full border border-white/15 px-2.5 py-0.5 text-[11px] text-white/65 sm:inline">{lookLabel(e.look)}</span>
                  <Switch checked={e.enabled} onChange={(enabled) => setSub(x.id, { enabled })} label={t("twitch.v2.subOn", { name: x.platformUsername })} />
                </div>
              )
            })}
            {!full ? (
              <div className="grid grid-cols-1 gap-2 rounded-xl border-2 border-dashed border-white/15 p-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <input value={nick} onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void add()} placeholder={t("twitch.v2.nickPh")} className={fieldCls} disabled={!list.configured || adding} />
                <ChannelSelect channels={channels} value={addCh} onChange={setAddCh} />
                <button type="button" onClick={() => void add()} disabled={!list.configured || adding} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50">
                  {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  {t("twitch.v2.addChannel")}
                </button>
              </div>
            ) : (
              !premium && (
                <button type="button" onClick={openPremium} className="flex items-center gap-2 text-xs text-white/55 hover:text-white">
                  <PremiumChip /> {t("twitch.v2.moreChannels")}
                </button>
              )
            )}
          </div>
        </Section>

        {sub && s && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-white">{t("twitch.v2.settingsFor", { name: sub.platformUsername })}</h2>
              <button type="button" onClick={() => void test()} disabled={busy !== null || subDirty(sub.id)} title={subDirty(sub.id) ? t("twitch.v2.saveFirst") : undefined} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
                {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {t("twitch.v2.test")}
              </button>
              {confirmRemove ? (
                <span className="inline-flex items-center gap-2 text-xs text-white/70">
                  {t("twitch.list.confirmRemove", { name: sub.platformUsername })}
                  <button type="button" onClick={() => void remove()} disabled={busy !== null} className="rounded-md bg-red-500/80 px-2.5 py-1 text-white">
                    {t("twitch.v2.yesRemove")}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-md bg-white/10 px-2.5 py-1">
                    {t("twitch.v2.no")}
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10">
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("twitch.v2.removeChannel")}
                </button>
              )}
            </div>

            <SubEditor s={s} setSub={(p) => setSub(sub.id, p)} channels={channels} roles={roles} premium={premium} openPremium={openPremium} />
          </>
        )}

        <Health guildId={guildId} />
      </div>

      <aside className="lc-msg-preview min-w-0 space-y-2">{sub && s && <LivePreview sub={sub} s={s} pv={pv} setPv={setPv} channels={channels} roles={roles} />}</aside>
    </div>
  )
}

function SubEditor({ s, setSub, channels, roles, premium, openPremium }: { s: SubEdit; setSub: (p: Partial<SubEdit>) => void; channels: Channel[]; roles: GuildRole[]; premium: boolean; openPremium: () => void }) {
  const { t } = useTranslation()
  const ta = useRef<HTMLTextAreaElement>(null)
  const ping = pingOf(s.content)
  const looks: Look[] = ["card", "embed", "text", "image"]

  // The text box shows the message without the ping prefix; the ping is picked above.
  const body = s.content.replace(PING_RE, "")
  const setBody = (b: string) => setSub({ content: withPing(b, ping.ping, ping.roleId) })

  function insert(v: string) {
    const el = ta.current
    const pos = el?.selectionStart ?? body.length
    const next = body.slice(0, pos) + v + body.slice(el?.selectionEnd ?? pos)
    setBody(next)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(pos + v.length, pos + v.length)
    })
  }

  return (
    <>
      <Section title={t("twitch.v2.where")}>
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {t("twitch.v2.channel")}
          <ChannelSelect channels={channels} value={s.channelId} onChange={(v) => v && setSub({ channelId: v })} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {t("twitch.v2.mention")}
          <Seg<Ping>
            value={ping.ping}
            onChange={(p) => setSub({ content: withPing(s.content, p, p === "role" ? ping.roleId || roles[0]?.id || "" : "") })}
            options={[
              { v: "none", label: t("twitch.v2.pingNone") },
              { v: "here", label: "@here" },
              { v: "everyone", label: "@everyone" },
              { v: "role", label: t("twitch.v2.pingRole") },
            ]}
          />
          {ping.ping === "role" && (
            <select value={ping.roleId} onChange={(e) => setSub({ content: withPing(s.content, "role", e.target.value) })} className={cn(fieldCls, "w-auto max-w-[220px]")}>
              {!roles.some((r) => r.id === ping.roleId) && <option value={ping.roleId}>{t("twitch.v2.gone")}</option>}
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </Section>

      <Section title={t("twitch.v2.lookTitle")}>
        <div className="grid grid-cols-2 gap-2 2xl:grid-cols-4">
          {looks.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => (l !== "card" && !premium ? openPremium() : setSub({ look: l }))}
              className={cn("flex flex-col gap-1 rounded-xl border-2 p-2.5 text-left transition-colors", s.look === l ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/10 hover:border-white/25")}
            >
              <span className="text-xl leading-none">{t(`twitch.v2.look.${l}.emoji`)}</span>
              <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-white">
                {t(`twitch.v2.look.${l}.title`)}
                {l === "card" ? <span className="rounded-full bg-emerald-400/15 px-1.5 text-[9.5px] font-bold text-emerald-300">{t("twitch.v2.recommended")}</span> : !premium && <PremiumChip />}
              </span>
              <span className="text-xs leading-snug text-white/45">{t(`twitch.v2.look.${l}.desc`)}</span>
            </button>
          ))}
        </div>

        {s.look !== "image" && (
          <div className="space-y-2">
            <p className="text-xs text-white/50">{s.look === "text" ? t("twitch.v2.textLabel") : t("twitch.v2.aboveLabel")}</p>
            <textarea ref={ta} value={body} rows={2} maxLength={1970} onChange={(e) => setBody(e.target.value)} placeholder={t("twitch.v2.textPh")} className={cn(fieldCls, "resize-y")} />
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
              {t("twitch.v2.insert")}
              {["{streamer}", "{title}", "{game}", "{viewers}", "{url}"].map((v) => (
                <button key={v} type="button" onClick={() => insert(v)} title={t(`twitch.variables.${v.slice(1, -1)}`)} className="rounded-full border border-violet-400/25 bg-violet-400/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-400/20">
                  {v}
                </button>
              ))}
            </div>
          </div>
        )}

        {s.look === "embed" && <FrameEditor form={s.embed} legacy={s.legacy} onChange={(embed) => setSub({ embed })} />}

        {s.look === "image" && (
          <div className="space-y-2">
            <ImageUploadField value={s.imageUrl} onChange={(imageUrl) => setSub({ imageUrl })} />
            <p className="text-xs text-white/45">{t("twitch.v2.imageHint")}</p>
          </div>
        )}
      </Section>

      {s.look !== "image" && (
        <Section title={t("twitch.v2.buttons")} sub={`${s.buttons.length} / 3`} aside={!premium ? <PremiumChip /> : undefined}>
          {s.buttons.map((btn, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] items-center gap-2">
              <input value={btn.label} maxLength={80} onChange={(e) => setSub({ buttons: s.buttons.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder={t("twitch.v2.btnLabel")} className={fieldCls} />
              <input value={btn.url} onChange={(e) => setSub({ buttons: s.buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} placeholder="https://twitch.tv/{streamer}" className={fieldCls} />
              <button type="button" onClick={() => setSub({ buttons: s.buttons.filter((_, j) => j !== i) })} className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-white/10 hover:text-red-300" aria-label={t("twitch.v2.remove")}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {s.buttons.length < 3 && (
            <button type="button" onClick={() => (premium ? setSub({ buttons: [...s.buttons, { label: t("twitch.v2.btnWatch"), url: "https://twitch.tv/{streamer}", style: 5 }] }) : openPremium())} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10">
              <Plus className="h-4 w-4" />
              {t("twitch.v2.addButton")}
            </button>
          )}
        </Section>
      )}

      <Section title={t("twitch.v2.endTitle")}>
        <div className="flex items-start gap-3">
          <Switch checked={s.offOn} onChange={(offOn) => (premium ? setSub({ offOn }) : openPremium())} label={t("twitch.v2.endToggle")} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
              {t("twitch.v2.endToggle")} {!premium && <PremiumChip />}
            </p>
            <p className="text-xs text-white/45">{t("twitch.v2.endHint")}</p>
          </div>
        </div>
        {s.offOn && <input value={s.offText} maxLength={2000} onChange={(e) => setSub({ offText: e.target.value })} placeholder={t("twitch.editor.offlinePlaceholder")} className={fieldCls} />}
        {s.offOn && <p className="text-xs text-white/40">{"{streamer} {duration} {url}"}</p>}
      </Section>
    </>
  )
}

function FrameEditor({ form, legacy, onChange }: { form: EmbedFormState; legacy: boolean; onChange: (f: EmbedFormState) => void }) {
  const { t } = useTranslation()
  const p = (x: Partial<EmbedFormState>) => onChange({ ...form, ...x })
  const empty = same(form, emptyEmbedForm())
  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-3">
      {legacy && empty && <p className="rounded-lg bg-amber-300/10 px-3 py-2 text-xs text-amber-100">{t("twitch.v2.legacyNote")}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
        <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
          {t("twitch.v2.frameTitle")}
          <input value={form.title} maxLength={256} onChange={(e) => p({ title: e.target.value })} placeholder="{streamer} в ефірі!" className={fieldCls} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-white/50">
          {t("twitch.v2.frameColor")}
          <span className="flex items-center gap-2">
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(form.color) ? form.color : TWITCH_PURPLE} onChange={(e) => p({ color: e.target.value })} className="h-9 w-11 cursor-pointer rounded-lg border border-white/10 bg-transparent" />
            <span className="font-mono text-[11px] text-white/55">{form.color}</span>
          </span>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs text-white/50">
        {t("twitch.v2.frameDesc")}
        <textarea value={form.description} rows={3} maxLength={4000} onChange={(e) => p({ description: e.target.value })} placeholder="**{title}**&#10;{game} · {viewers}" className={cn(fieldCls, "resize-y")} />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1 text-xs text-white/50">
          {t("twitch.v2.frameImage")}
          <ImageUploadField value={form.imageUrl || null} onChange={(u) => p({ imageUrl: u ?? "" })} />
        </div>
        <div className="space-y-1 text-xs text-white/50">
          {t("twitch.v2.frameThumb")}
          <ImageUploadField value={form.thumbnailUrl || null} onChange={(u) => p({ thumbnailUrl: u ?? "" })} />
        </div>
      </div>
      <p className="text-[11px] text-white/40">{t("twitch.v2.frameVars")}</p>
    </div>
  )
}

function LivePreview({ sub, s, pv, setPv, channels, roles }: { sub: TwitchSubscription; s: SubEdit; pv: "on" | "off"; setPv: (v: "on" | "off") => void; channels: Channel[]; roles: GuildRole[] }) {
  const { t } = useTranslation()
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  const cur = pv === "off" && !s.offOn ? "on" : pv
  const ping = pingOf(s.content)
  const roleName = roles.find((r) => r.id === ping.roleId)?.name
  const text = (raw: string) => {
    const rest = raw.replace(PING_RE, "")
    const tag = ping.ping === "none" ? null : ping.ping === "role" ? `@${roleName ?? "role"}` : `@${ping.ping}`
    return (
      <>
        {tag && (
          <span className="rounded-[3px] px-0.5 font-medium" style={{ background: "rgba(88,101,242,.3)", color: "#c9cdfb" }}>
            {tag}
          </span>
        )}
        {tag && " "}
        {fill(rest)}
      </>
    )
  }
  const color = /^#[0-9a-f]{6}$/i.test(s.embed.color) ? s.embed.color : TWITCH_PURPLE
  const btns = usableButtons(s.buttons)
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("twitch.v2.previewTitle")}</p>
      <div className="flex flex-wrap gap-1.5">
        {(["on", ...(s.offOn ? ["off"] : [])] as ("on" | "off")[]).map((k) => (
          <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", cur === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
            {k === "on" ? t("twitch.v2.pvOn") : t("twitch.v2.pvOff")}
          </button>
        ))}
      </div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          # {channels.find((c) => c.id === s.channelId)?.name ?? "…"}
        </div>
        <div className="flex gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: "#5865f2", color: "#fff" }}>
            UP
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
              Level UP
              <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                APP
              </span>
              <span className="text-[11.5px] font-normal" style={{ color: "#949ba4" }}>
                {now}
              </span>
            </div>
            {cur === "off" ? (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px]" style={{ color: "#dbdee1" }}>
                {fill(s.offText.trim() || "{streamer} has ended the stream.")}
              </p>
            ) : s.look === "image" ? (
              s.imageUrl ? (
                <img src={s.imageUrl} alt="" className="mt-1.5 block max-h-[260px] max-w-full rounded-lg" />
              ) : (
                <p className="mt-1 text-sm" style={{ color: "#949ba4" }}>
                  {t("twitch.v2.noImage")}
                </p>
              )
            ) : (
              <>
                {s.content.trim() && (
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                    {text(s.content)}
                  </p>
                )}
                {s.look === "card" && <img src="/brand/live-sample.jpg" alt="" className="mt-1.5 block w-full max-w-[420px] rounded-lg" />}
                {s.look === "embed" && (
                  <div className="mt-1.5 max-w-[420px] rounded-md border-l-4 p-3 text-[13px]" style={{ background: "#2b2d31", borderLeftColor: color, color: "#dbdee1" }}>
                    {s.legacy && same(s.embed, emptyEmbedForm()) ? (
                      <p style={{ color: "#949ba4" }}>{t("twitch.v2.legacyPreview")}</p>
                    ) : (
                      <>
                        {s.embed.thumbnailUrl && <img src={s.embed.thumbnailUrl} alt="" className="float-right ml-2 h-14 w-14 rounded object-cover" />}
                        {s.embed.title && <p className="mb-1 font-semibold text-white">{fill(s.embed.title)}</p>}
                        {s.embed.description && <p className="whitespace-pre-wrap break-words">{fill(s.embed.description).replace(/\*\*/g, "")}</p>}
                        {s.embed.imageUrl && <img src={s.embed.imageUrl} alt="" className="mt-2 block w-full rounded" />}
                      </>
                    )}
                  </div>
                )}
                {(btns.length > 0 || (s.look === "embed" && s.legacy)) && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {btns.map((x, i) => (
                      <span key={i} className="rounded px-3 py-1 text-[13px] font-medium text-white" style={{ background: "#4e5058" }}>
                        {fill(x.label)} ↗
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-white/45">
        {cur === "off" ? t("twitch.v2.pvOffHint") : s.look === "card" ? t("twitch.v2.pvCardHint") : s.look === "image" ? t("twitch.v2.pvImageHint") : t("twitch.v2.pvSample")}
      </p>
      <ul className="space-y-1.5 pt-1">
        {[
          t("twitch.v2.sumWatch", { name: sub.platformUsername.toLowerCase() }),
          t("twitch.v2.sumWhere", { ch: channels.find((c) => c.id === s.channelId)?.name ?? "?" }) + (ping.ping !== "none" ? `, ${t("twitch.v2.sumPing", { who: ping.ping === "role" ? `@${roleName ?? "?"}` : `@${ping.ping}` })}` : ""),
          t("twitch.v2.sumLook", { look: t(`twitch.v2.look.${s.look}.title`).toLowerCase() }),
          ...(btns.length && s.look !== "image" ? [t("twitch.v2.sumButtons", { n: btns.length })] : []),
          s.offOn ? t("twitch.v2.sumEndOn") : t("twitch.v2.sumEndOff"),
          ...(!s.enabled ? [t("twitch.v2.sumPaused")] : []),
        ].map((x, i) => (
          <li key={i} className="flex gap-2 text-xs text-white/70">
            <span className="font-bold text-emerald-400">✓</span>
            <span>{x}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

function remoteText(status: string, t: (k: string) => string): { ok: boolean; text: string } {
  const known = ["enabled", "webhook_callback_verification_pending", "webhook_callback_verification_failed", "notification_failures_exceeded", "authorization_revoked"]
  return { ok: status === "enabled", text: known.includes(status) ? t(`twitch.v2.remote.${status}`) : status }
}

function Health({ guildId }: { guildId: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<TwitchDiagnostics | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    try {
      setData(await getTwitchDiagnostics(guildId))
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Error")
    } finally {
      setLoading(false)
    }
  }

  async function resub(id: string) {
    setBusy(id)
    setNote(null)
    try {
      await resubscribeTwitch(guildId, id)
      setNote(t("twitch.health.resubscribed"))
      await load()
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Section title={t("twitch.v2.healthTitle")}>
      <button
        type="button"
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) void load()
        }}
        className="self-start text-xs text-white/55 underline underline-offset-2 hover:text-white"
      >
        {open ? t("twitch.v2.healthHide") : t("twitch.v2.healthShow")}
      </button>
      {open && (
        <div className="space-y-2 text-sm">
          {loading && !data && <Loader2 className="h-4 w-4 animate-spin text-white/40" />}
          {note && <p className="text-xs text-white/70">{note}</p>}
          {data && (
            <>
              <Line ok={data.env.twitchConfigured && data.env.webhookConfigured} text={data.env.twitchConfigured && data.env.webhookConfigured ? t("twitch.v2.hBotOk") : t("twitch.v2.hBotBad")} />
              <Line ok={Boolean(data.guild.botPresent)} text={data.guild.botPresent ? t("twitch.v2.hGuildOk") : t("twitch.v2.hGuildBad")} />
              <Line ok={!data.remoteError} text={data.remoteError ? t("twitch.v2.hApiBad") : t("twitch.v2.hApiOk")} />
              {data.subscriptions.map((s) => {
                const online = s.remoteTwitchSubs.find((r) => r.type === "stream.online")
                const st = online ? remoteText(online.status, t) : { ok: false, text: t("twitch.v2.remote.none") }
                return (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-white/5 px-3 py-2 text-xs">
                    <b className="text-white/85">{s.platformUsername}</b>
                    <span className={st.ok ? "text-emerald-400" : "text-amber-300"}>Twitch: {st.text}</span>
                    <span className={s.discordChannelOk ? "text-emerald-400" : "text-amber-300"}>Discord: {s.discordChannelOk ? t("twitch.v2.hChannelOk") : s.discordChannelIssue}</span>
                    {s.lastNotifiedAt && <span className="text-white/40">{t("twitch.v2.hLast", { date: new Date(s.lastNotifiedAt).toLocaleString() })}</span>}
                    {data.env.webhookConfigured && !st.ok && (
                      <button type="button" disabled={busy === s.id} onClick={() => void resub(s.id)} className="ml-auto inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/75 hover:bg-white/5 disabled:opacity-50">
                        {busy === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                        {t("twitch.v2.hFix")}
                      </button>
                    )}
                  </div>
                )
              })}
              <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-white/50 hover:text-white">
                <RefreshCw className="h-3 w-3" /> {t("twitch.health.recheck")}
              </button>
            </>
          )}
        </div>
      )}
    </Section>
  )
}

function Line({ ok, text }: { ok: boolean; text: string }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      <span className={cn("font-bold", ok ? "text-emerald-400" : "text-amber-300")}>{ok ? "✓" : "!"}</span>
      <span className={ok ? "text-white/75" : "text-amber-100"}>{text}</span>
    </p>
  )
}

// ─── Tab: channel events ─────────────────────────────────────

function EventsTab({
  guildId,
  form: f,
  base: b,
  set,
  events,
  conns,
  channels,
  premium,
  openPremium,
  reload,
  say,
}: {
  guildId: string
  form: Form
  base: Form
  set: (fn: (x: Form) => Form) => void
  events: EventAlertRow[] | null
  conns: TwitchConnectionRow[] | null
  channels: Channel[]
  premium: boolean
  openPremium: () => void
  reload: () => void
  say: (ok: boolean, text: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<AlertEventTypeKey | null>(null)
  const [confirmOff, setConfirmOff] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const active = (conns ?? []).filter((c) => c.status === "active")
  const broken = (conns ?? []).filter((c) => c.status !== "active")
  const connected = active.length > 0
  const setEv = (k: AlertEventTypeKey, p: Partial<EvEdit>) => set((x) => ({ ...x, events: { ...x.events, [k]: { ...x.events[k]!, ...p } } }))

  async function disconnect(id: string) {
    setBusy(id)
    try {
      await disconnectTwitch(guildId, id)
      setConfirmOff(null)
      reload()
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function test(k: AlertEventTypeKey) {
    setBusy(k)
    try {
      await testEventAlert(guildId, k)
      say(true, t("twitch.v2.evTestSent", { name: t(`twitchFeat.alerts.types.${k}`) }))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function copyImage(k: AlertEventTypeKey) {
    setBusy("copy")
    try {
      await copyCardToAll(guildId, k)
      reload()
      say(true, t("twitch.v2.evCopied"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  function applyAll() {
    const first = f.events.follow
    if (!first) return
    set((x) => ({
      ...x,
      events: Object.fromEntries(Object.entries(x.events).map(([k, e]) => [k, { ...e!, channelId: first.channelId, format: premium ? first.format : e!.format }])),
    }))
  }

  return (
    <div className="space-y-4">
      <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3", connected ? "border-emerald-400/35 bg-emerald-400/[0.07]" : "border-amber-300/40 bg-amber-300/[0.07]")}>
        <span className="text-2xl">{connected ? "✅" : "🔌"}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">{connected ? t("twitch.v2.connOk", { name: active.map((c) => c.twitchLogin).join(", ") }) : t("twitch.v2.connNo")}</p>
          <p className="text-xs text-white/60">{connected ? t("twitch.v2.connOkHint") : t("twitch.v2.connNoHint")}</p>
          {broken.length > 0 && <p className="mt-1 text-xs text-amber-200">{t("twitch.v2.connBroken", { name: broken.map((c) => c.twitchLogin).join(", ") })}</p>}
        </div>
        <a href={twitchConnectUrl(guildId)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#9146ff] px-3 py-2 text-sm font-medium text-white hover:bg-[#7c2df0]">
          <Twitch className="h-4 w-4" />
          {connected || broken.length ? t("twitch.v2.reconnect") : t("twitch.v2.connect")}
        </a>
        {[...active, ...broken].map((c) =>
          confirmOff === c.id ? (
            <span key={c.id} className="inline-flex items-center gap-2 text-xs text-white/70">
              {t("twitch.v2.disconnectAsk", { name: c.twitchLogin })}
              <button type="button" disabled={busy === c.id} onClick={() => void disconnect(c.id)} className="rounded-md bg-red-500/80 px-2.5 py-1 text-white">
                {t("twitch.v2.disconnect")}
              </button>
              <button type="button" onClick={() => setConfirmOff(null)} className="rounded-md bg-white/10 px-2.5 py-1">
                {t("twitch.v2.no")}
              </button>
            </span>
          ) : (
            <button key={c.id} type="button" onClick={() => setConfirmOff(c.id)} className="text-xs text-white/45 underline underline-offset-2 hover:text-red-300">
              {t("twitch.v2.disconnectName", { name: c.twitchLogin })}
            </button>
          ),
        )}
      </div>

      <Section
        title={t("twitch.v2.eventsTitle")}
        sub={t("twitch.v2.eventsSub")}
        aside={
          <button type="button" onClick={applyAll} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/75 hover:bg-white/5">
            {t("twitch.v2.applyAll")}
          </button>
        }
      >
        {!events && <p className="text-sm text-red-300">{t("twitch.v2.eventsError")}</p>}
        <div className="divide-y divide-white/5">
          {ALERT_EVENT_KEYS.map((k) => {
            const e = f.events[k]
            if (!e) return null
            const changed = !same(e, b.events[k])
            return (
              <div key={k} className={cn("py-2.5", !connected && "opacity-60")}>
                <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 md:grid-cols-[28px_minmax(120px,1fr)_40px_minmax(150px,200px)_auto_auto]">
                  <span className="text-center text-lg">{EV_EMOJI[k]}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-white">
                      {t(`twitchFeat.alerts.types.${k}`)}
                      {changed && <span className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-300 align-middle" />}
                    </span>
                    <span className="block truncate text-xs text-white/40">{e.template.trim() || t("twitch.v2.stdText")}</span>
                  </span>
                  <Switch checked={e.enabled} onChange={(enabled) => setEv(k, { enabled })} label={t(`twitchFeat.alerts.types.${k}`)} />
                  <div className="col-span-2 col-start-2 md:col-span-1 md:col-start-auto">
                    <ChannelSelect channels={channels} value={e.channelId} onChange={(channelId) => setEv(k, { channelId })} allowNone noneLabel="—" className="w-full max-w-none" />
                  </div>
                  <div className="col-span-2 col-start-2 md:col-span-1 md:col-start-auto">
                    <Seg<EvEdit["format"]>
                      small
                      value={e.format}
                      onChange={(format) => (format !== "text" && !premium ? openPremium() : setEv(k, { format }))}
                      options={[
                        { v: "text", label: t("twitch.v2.evText") },
                        { v: "embed", label: t("twitch.v2.evEmbed") },
                        { v: "card", label: t("twitch.v2.evImage") },
                      ]}
                    />
                  </div>
                  <button type="button" onClick={() => setOpen(open === k ? null : k)} className="col-start-3 row-start-1 justify-self-end text-xs text-white/50 underline underline-offset-2 hover:text-white md:col-start-auto md:row-start-auto">
                    {open === k ? t("twitch.v2.hide") : t("twitch.v2.more")}
                  </button>
                </div>
                {open === k && (
                  <div className="mt-2 space-y-2 md:ml-[40px]">
                    <input value={e.template} maxLength={1000} onChange={(ev) => setEv(k, { template: ev.target.value })} placeholder={t("twitchFeat.alerts.templatePh")} className={fieldCls} />
                    <p className="text-[11px] text-white/40">{"{user} {amount} {tier} {months} {viewers} {message} {streamer}"}</p>
                    {e.format === "card" && (
                      <div className="space-y-1.5">
                        <ImageUploadField value={e.imageUrl} onChange={(imageUrl) => setEv(k, { imageUrl })} />
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/40">
                          {t("twitchFeat.alerts.cardHint")}
                          <button type="button" disabled={busy === "copy" || changed} title={changed ? t("twitch.v2.saveFirst") : undefined} onClick={() => void copyImage(k)} className="text-violet-200 underline underline-offset-2 hover:text-white disabled:opacity-40">
                            {t("twitchFeat.alerts.copyAll")}
                          </button>
                        </div>
                      </div>
                    )}
                    <button type="button" onClick={() => void test(k)} disabled={busy === k || changed || !e.channelId} title={changed ? t("twitch.v2.saveFirst") : undefined} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40">
                      {busy === k ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      {t("twitchFeat.alerts.test")}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <p className="text-xs text-white/40">{premium ? t("twitch.v2.eventsHint") : t("twitch.v2.eventsHintFree")}</p>
      </Section>
    </div>
  )
}

// ─── Tab: live role ──────────────────────────────────────────

function RoleTab({
  guildId,
  form: f,
  set,
  state,
  roles,
  premium,
  openPremium,
  reload,
  say,
}: {
  guildId: string
  form: Form
  set: (fn: (x: Form) => Form) => void
  state: { configs: LiveRoleConfigRow[]; bindings: LiveRoleBindingRow[] } | null
  roles: GuildRole[]
  premium: boolean
  openPremium: () => void
  reload: () => void
  say: (ok: boolean, text: string) => void
}) {
  const { t } = useTranslation()
  const [newRole, setNewRole] = useState("")
  const [busy, setBusy] = useState(false)
  if (!state) return <p className="text-sm text-red-300">{t("twitch.v2.roleError")}</p>

  async function create() {
    if (!newRole) return
    if (!premium && state!.configs.length >= 1) return openPremium()
    setBusy(true)
    try {
      await createLiveRoleConfig(guildId, newRole)
      setNewRole("")
      reload()
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Error"
      if (/premium/i.test(msg)) openPremium()
      else say(false, msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {state.configs.length === 0 && (
        <Section title={t("twitch.v2.roleTitle")} sub={t("twitch.v2.roleSub")}>
          <p className="text-sm text-white/60">{t("twitch.v2.roleIntro")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className={cn(fieldCls, "w-auto max-w-[240px]")}>
              <option value="">{t("twitch.v2.pickRole")}</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={!newRole || busy} onClick={() => void create()} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("twitch.v2.roleStart")}
            </button>
          </div>
        </Section>
      )}

      {state.configs.map((cfg) => {
        const e = f.roles[cfg.id]
        if (!e) return null
        return (
          <RoleConfig
            key={cfg.id}
            guildId={guildId}
            cfg={cfg}
            e={e}
            setE={(p) => set((x) => ({ ...x, roles: { ...x.roles, [cfg.id]: { ...x.roles[cfg.id], ...p } } }))}
            bindings={state.bindings.filter((x) => x.configId === cfg.id)}
            roles={roles}
            premium={premium}
            openPremium={openPremium}
            reload={reload}
            say={say}
            single={state.configs.length === 1}
          />
        )
      })}

      {state.configs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/60">
          {t("twitch.v2.roleAnother")}
          <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className={cn(fieldCls, "w-auto max-w-[220px]")}>
            <option value="">{t("twitch.v2.pickRole")}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
          <button type="button" disabled={!newRole || busy} onClick={() => void create()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50">
            <Plus className="h-4 w-4" />
            {t("twitch.v2.add")}
          </button>
          {!premium && <PremiumChip />}
        </div>
      )}
    </div>
  )
}

function RoleConfig({
  guildId,
  cfg,
  e,
  setE,
  bindings,
  roles,
  premium,
  openPremium,
  reload,
  say,
  single,
}: {
  guildId: string
  cfg: LiveRoleConfigRow
  e: RoleEdit
  setE: (p: Partial<RoleEdit>) => void
  bindings: LiveRoleBindingRow[]
  roles: GuildRole[]
  premium: boolean
  openPremium: () => void
  reload: () => void
  say: (ok: boolean, text: string) => void
  single: boolean
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [hits, setHits] = useState<GuildMemberHit[]>([])
  const [member, setMember] = useState<GuildMemberHit | null>(null)
  const [login, setLogin] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!q.trim() || member) return
    const h = setTimeout(() => {
      searchGuildMembers(guildId, q.trim())
        .then(setHits)
        .catch(() => setHits([]))
    }, 300)
    return () => clearTimeout(h)
  }, [q, guildId, member])

  async function bind() {
    if (!member || !login.trim()) return
    setBusy("bind")
    try {
      await addLiveRoleBinding(guildId, { configId: cfg.id, discordUserId: member.id, twitchLogin: login.trim() })
      setNames((n) => ({ ...n, [member.id]: member.displayName }))
      setMember(null)
      setQ("")
      setLogin("")
      reload()
    } catch (err) {
      say(false, err instanceof Error ? err.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function unbind(id: string) {
    setBusy(id)
    try {
      await removeLiveRoleBinding(guildId, id)
      reload()
    } catch (err) {
      say(false, err instanceof Error ? err.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function del() {
    setBusy("del")
    try {
      await deleteLiveRoleConfig(guildId, cfg.id)
      reload()
    } catch (err) {
      say(false, err instanceof Error ? err.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  const roleName = roles.find((r) => r.id === e.roleId)?.name
  return (
    <Section
      title={single ? t("twitch.v2.roleTitle") : `@${roleName ?? "?"}`}
      sub={t("twitch.v2.roleSub")}
      aside={
        confirmDel ? (
          <span className="inline-flex items-center gap-2 text-xs text-white/70">
            {t("twitch.v2.roleDelAsk")}
            <button type="button" disabled={busy === "del"} onClick={() => void del()} className="rounded-md bg-red-500/80 px-2.5 py-1 text-white">
              {t("twitch.v2.yesRemove")}
            </button>
            <button type="button" onClick={() => setConfirmDel(false)} className="rounded-md bg-white/10 px-2.5 py-1">
              {t("twitch.v2.no")}
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmDel(true)} className="text-xs text-white/45 underline underline-offset-2 hover:text-red-300">
            {t("twitch.v2.roleDel")}
          </button>
        )
      }
    >
      <div className="flex items-start gap-3">
        <Switch checked={e.enabled} onChange={(enabled) => setE({ enabled })} label={t("twitch.v2.roleOn")} />
        <div>
          <p className="text-sm font-medium text-white">{t("twitch.v2.roleOn")}</p>
          <p className="text-xs text-white/45">{t("twitch.v2.roleOnHint")}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
        {t("twitch.v2.whichRole")}
        <select value={e.roleId} onChange={(ev) => setE({ roleId: ev.target.value })} className={cn(fieldCls, "w-auto max-w-[240px]")}>
          {!roles.some((r) => r.id === e.roleId) && <option value={e.roleId}>{t("twitch.v2.gone")}</option>}
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              @{r.name}
            </option>
          ))}
        </select>
      </div>
      {cfg.hierarchyWarning && <p className="text-xs text-amber-300">⚠️ {t("twitchFeat.liveRole.hierarchy")}</p>}

      <p className="pt-1 text-sm font-medium text-white">{t("twitch.v2.whoStreams")}</p>
      {bindings.length === 0 && <p className="text-xs text-white/40">{t("twitch.v2.noBindings")}</p>}
      <div className="space-y-1.5">
        {bindings.map((x) => (
          <div key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
            <span className="truncate font-medium text-white">@{names[x.discordUserId] ?? x.discordUserId}</span>
            <span className="text-white/40">→</span>
            <span className="truncate text-white/75">twitch.tv/{x.twitchLogin}</span>
            <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold", x.isLive ? "bg-red-500 text-white" : "bg-white/[0.08] text-white/45")}>
              {x.isLive ? `● ${t("twitch.v2.onAir")}` : t("twitch.v2.offAir")}
            </span>
            <button type="button" disabled={busy === x.id} onClick={() => void unbind(x.id)} className="grid h-7 w-7 place-items-center rounded-lg text-white/40 hover:bg-white/10 hover:text-red-300" aria-label={t("twitch.v2.remove")}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="relative">
          <input
            value={member ? member.displayName : q}
            onChange={(ev) => {
              setMember(null)
              setQ(ev.target.value)
            }}
            placeholder={t("twitch.v2.memberPh")}
            className={fieldCls}
          />
          {hits.length > 0 && !member && q.trim() && (
            <div className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#15151f] py-1 shadow-2xl">
              {hits.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    setMember(h)
                    setHits([])
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/5"
                >
                  {h.avatarUrl && <img src={h.avatarUrl} alt="" className="h-5 w-5 rounded-full" />}
                  <span className="text-white/85">{h.displayName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <input value={login} onChange={(ev) => setLogin(ev.target.value)} placeholder={t("twitch.v2.nickPh")} className={fieldCls} />
        <button type="button" disabled={!member || !login.trim() || busy === "bind"} onClick={() => void bind()} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50">
          <Plus className="h-4 w-4" />
          {t("twitch.v2.add")}
        </button>
      </div>
      <p className="text-xs text-white/40">{t("twitch.v2.autoBind")}</p>

      <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3 text-sm text-white/70">
        {t("twitch.v2.filter")}
        <input value={e.filterText} disabled={!premium} onChange={(ev) => setE({ filterText: ev.target.value })} placeholder={t("twitch.v2.filterPh")} className={cn(fieldCls, "w-auto max-w-[240px]")} />
        {!premium && (
          <button type="button" onClick={openPremium}>
            <PremiumChip />
          </button>
        )}
      </div>
    </Section>
  )
}

// ─── Tab: schedule ───────────────────────────────────────────

function ScheduleTab({ guildId, form: f, set, sched, premium, say, schedDirty }: { guildId: string; form: Form; set: (fn: (x: Form) => Form) => void; sched: ScheduleSyncWire | null; premium: boolean; say: (ok: boolean, text: string) => void; schedDirty: boolean }) {
  const { t } = useTranslation()
  const [syncing, setSyncing] = useState(false)
  const e = f.sched
  if (!sched || !e) return <p className="text-sm text-red-300">{t("twitch.v2.schedError")}</p>
  const setS = (p: Partial<SchedEdit>) => set((x) => ({ ...x, sched: { ...x.sched!, ...p } }))

  async function now() {
    setSyncing(true)
    try {
      const r = await scheduleSyncNow(guildId)
      say(true, t("twitch.v2.syncResult", { a: r.created, u: r.updated, d: r.deleted }))
    } catch (err) {
      say(false, err instanceof Error ? err.message : "Error")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-4">
      {!premium && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.07] px-4 py-2.5 text-sm text-amber-100">
          <PremiumChip /> {t("twitch.v2.schedPremium")}
        </div>
      )}
      <Section
        title={t("twitch.v2.schedTitle")}
        sub={t("twitch.v2.schedSub")}
        aside={
          <button type="button" disabled={syncing || !premium || schedDirty} title={schedDirty ? t("twitch.v2.saveFirst") : undefined} onClick={() => void now()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40">
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {t("twitch.v2.syncNow")}
          </button>
        }
      >
        {sched.manageEvents === false && <p className="text-xs text-amber-300">⚠️ {t("twitchFeat.schedule.noPerm")}</p>}
        <div className="flex items-start gap-3">
          <Switch checked={e.enabled} disabled={!premium} onChange={(enabled) => setS({ enabled })} label={t("twitch.v2.schedOn")} />
          <div>
            <p className="text-sm font-medium text-white">{t("twitch.v2.schedOn")}</p>
            <p className="text-xs text-white/45">{t("twitch.v2.schedOnHint")}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
            {t("twitch.v2.schedName")}
            <input value={e.titleTemplate} disabled={!premium} maxLength={100} onChange={(ev) => setS({ titleTemplate: ev.target.value })} placeholder="{streamer} — {title}" className={fieldCls} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
            {t("twitch.v2.schedDesc")}
            <input value={e.descriptionTemplate} disabled={!premium} maxLength={1000} onChange={(ev) => setS({ descriptionTemplate: ev.target.value })} placeholder="https://twitch.tv/{streamer}" className={fieldCls} />
          </label>
        </div>
        <p className="text-[11px] text-white/40">{"{streamer} {title} {category}"}</p>
        <div className="space-y-1 text-xs text-white/50">
          {t("twitch.v2.schedCover")}
          <ImageUploadField value={e.coverUrl} disabled={!premium} onChange={(coverUrl) => setS({ coverUrl })} />
        </div>
      </Section>
    </div>
  )
}
