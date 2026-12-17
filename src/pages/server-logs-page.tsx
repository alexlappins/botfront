import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { AlertTriangle, Check, Loader2, ScrollText, Search, Undo2, Wand2, X } from "lucide-react"
import {
  ApiError,
  getAlertSettings,
  getChannels,
  getLogPresetSettings,
  searchGuildMembers,
  updateAlertSettings,
  updateLogPresetSettings,
  LOG_PRESET_KEYS,
  type AlertRecipient,
  type AlertSettingsWire,
  type Channel,
  type DetectorKey,
  type GuildMemberHit,
  type LogPresetKey,
  type LogPresetSettings,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, usePremiumModal } from "@/components/premium"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

/**
 * Server logs page. Two tabs: logs (7 groups, one channel each or one shared
 * channel, with a Discord preview of a log entry) and alerts (Premium DMs to
 * the owner + up to 3 people, 9 detectors with their real thresholds and a
 * preview of the DM). One Save bar: one PUT per settings object, only the
 * changed fields. Log/alert texts are written by the bot in English; the
 * previews show them as they are.
 */

type Tab = "logs" | "alerts"
const HELP_TAB: Record<Tab, string> = { logs: "server-logs#setup", alerts: "alerts" }
type Form = {
  single: boolean
  singleCh: string | null
  presets: Record<LogPresetKey, { enabled: boolean; channelId: string | null }>
  alertsOn: boolean
  recipients: AlertRecipient[]
  detectors: Record<DetectorKey, boolean>
}

const ATTACKS: DetectorKey[] = ["d1", "d2", "d3"]
const SUSPICIOUS: DetectorKey[] = ["d4", "d5", "d6", "d7", "d8", "d9"]
const CRITICAL: DetectorKey[] = ["d1", "d2"]
const PRESET_ICON: Record<LogPresetKey, string> = { ban: "🔨", joinLeave: "🚪", messages: "💬", moderation: "🛡️", channel: "#️⃣", server: "⚙️", voice: "🔊" }
const DET_ICON: Record<DetectorKey, string> = { d1: "🌊", d2: "💣", d3: "🔨", d4: "🗝️", d5: "📉", d6: "🪝", d7: "🤖", d8: "🧽", d9: "⚠️" }

/** What the bot posts for each group (English titles, as the bot writes them). */
const PRESET_EVENTS: Record<LogPresetKey, string[]> = {
  ban: ["Member banned", "Member unbanned"],
  joinLeave: ["Member joined", "Member left", "Member kicked"],
  messages: ["Message deleted", "Message edited", "Bulk message deletion"],
  moderation: ["Timeout applied", "Timeout removed", "Member roles updated", "Nickname changed"],
  channel: ["Channel created", "Channel deleted", "Channel updated"],
  server: ["Role created", "Role deleted", "Role updated", "Emoji created", "Webhook created", "Server settings updated", "Bot added"],
  voice: ["Voice join", "Voice leave", "Voice move"],
}
const PRESET_SAMPLE: Record<LogPresetKey, { color: string; title: string; fields: [string, string][] }> = {
  ban: { color: "#ed4245", title: "Member banned", fields: [["User", "@spam_bot_42"], ["By", "Nyx"], ["Reason", "Scam links"]] },
  joinLeave: { color: "#57f287", title: "Member joined", fields: [["User", "@lilnova"], ["Account age", "3 days"], ["Invited by", "mike (code twitch)"]] },
  messages: { color: "#ed4245", title: "Message deleted", fields: [["Author", "@fresh_acc"], ["Channel", "#general"], ["Content", "free nitro → discord-gift…"], ["Deleted by", "Nyx"]] },
  moderation: { color: "#fee75c", title: "Timeout applied", fields: [["User", "@loud_guy"], ["By", "Nyx"], ["Until", "in 10 min"]] },
  channel: { color: "#ed4245", title: "Channel deleted", fields: [["Channel", "#clips"], ["By", "old_admin"]] },
  server: { color: "#fee75c", title: "Webhook created", fields: [["Name", "Captain Hook"], ["Channel", "#announcements"], ["By", "old_admin"]] },
  voice: { color: "#57f287", title: "Voice join", fields: [["User", "@aiko_vt"], ["Channel", "🔊 Chill"]] },
}
const DET_SAMPLE: Record<DetectorKey, { title: string; lines: string[]; buttons: string[] }> = {
  d1: { title: "Possible raid in progress", lines: ["14 members joined within 10 minutes, 9 of them have accounts younger than 7 days."], buttons: ["🔒 Panic Mode", "🧪 Quarantine recent joins", "Ignore"] },
  d2: { title: "Mass deletion of channels/roles", lines: ["old_admin deleted 4 channels within 2 minutes."], buttons: ["🛑 Strip roles", "🧪 Quarantine user", "↩️ Restore stripped roles", "Ignore"] },
  d3: { title: "Mass bans/kicks by one moderator", lines: ["mod_x banned 5 members within 3 minutes."], buttons: ["🛑 Strip roles", "🧪 Quarantine user", "↩️ Restore stripped roles", "Ignore"] },
  d4: { title: "Dangerous permissions granted", lines: ["@newhelper got Administrator from Nyx."], buttons: ["↩️ Revert role change", "Ignore"] },
  d5: { title: "Unusual wave of members leaving", lines: ["12 members left within the last hour (threshold: 7)."], buttons: ["Ignore"] },
  d6: { title: "New webhook created", lines: ["Webhook Captain Hook in #announcements by old_admin."], buttons: ["Ignore"] },
  d7: { title: "A bot was added to the server", lines: ["FreeNitroBot added by old_admin."], buttons: ["Ignore"] },
  d8: { title: "Mass self-deletion of messages", lines: ["fresh_acc deleted 10+ of their own messages within 5 minutes."], buttons: ["Ignore"] },
  d9: { title: "Critical server settings changed", lines: ["⚠️ Verification level was lowered.", "By: old_admin"], buttons: ["Ignore"] },
}

const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-40"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isText = (c: Channel) => c.type === 0 || c.type === 5

function formOf(l: LogPresetSettings, a: AlertSettingsWire | null): Form {
  return {
    single: l.singleChannelMode,
    singleCh: l.singleChannelId,
    presets: Object.fromEntries(LOG_PRESET_KEYS.map((k) => [k, { enabled: l.presets[k]?.enabled ?? false, channelId: l.presets[k]?.channelId ?? null }])) as Form["presets"],
    alertsOn: a?.enabled ?? false,
    recipients: a?.recipients ?? [],
    detectors: (a?.detectors ?? Object.fromEntries([...ATTACKS, ...SUSPICIOUS].map((d) => [d, true]))) as Form["detectors"],
  }
}

export function ServerLogsPage() {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()
  const { premium } = usePremium()
  const openPremium = usePremiumModal()
  const [tab, setTab] = useState<Tab>("logs")
  const [channels, setChannels] = useState<Channel[]>([])
  const [logs, setLogs] = useState<LogPresetSettings | null>(null)
  const [alerts, setAlerts] = useState<AlertSettingsWire | null>(null)
  const [alertsError, setAlertsError] = useState(false)
  const [base, setBase] = useState<Form | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [selPreset, setSelPreset] = useState<LogPresetKey>("messages")
  const [selDet, setSelDet] = useState<DetectorKey>("d1")

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (ok) window.setTimeout(() => setFlash((x) => (x?.text === text ? null : x)), 3500)
  }, [])

  const load = useCallback(async () => {
    if (!guildId) return
    try {
      const [c, l, a] = await Promise.all([
        getChannels(guildId).catch(() => [] as Channel[]),
        getLogPresetSettings(guildId),
        getAlertSettings(guildId).catch(() => null),
      ])
      setChannels(c)
      setLogs(l)
      setAlerts(a)
      setAlertsError(!a)
      const f = formOf(l, a)
      setBase(f)
      setForm(f)
      setError(null)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(t("common.noAccess"))
      else setError(e instanceof Error ? e.message : t("serverLogs.loadingError"))
    } finally {
      setLoading(false)
    }
  }, [guildId, t])

  useEffect(() => {
    setLoading(true)
    setTab("logs")
    void load()
  }, [load])

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }

  const f = form
  const b = base
  const textChannels = channels.filter(isText)
  const logsDirty = Boolean(f && b && (f.single !== b.single || f.singleCh !== b.singleCh || !same(f.presets, b.presets)))
  const alertsDirty = Boolean(f && b && (f.alertsOn !== b.alertsOn || !same(f.recipients.map((r) => r.id), b.recipients.map((r) => r.id)) || !same(f.detectors, b.detectors)))
  const dirty = logsDirty || alertsDirty
  const set = (p: Partial<Form>) => {
    setForm((x) => (x ? { ...x, ...p } : x))
    setFlash((x) => (x?.ok ? null : x))
  }
  const setPreset = (k: LogPresetKey, p: Partial<Form["presets"][LogPresetKey]>) => setForm((x) => (x ? { ...x, presets: { ...x.presets, [k]: { ...x.presets[k], ...p } } } : x))

  async function save() {
    if (!f || !b || !guildId) return
    const problems: string[] = []
    if (f.single && !f.singleCh && LOG_PRESET_KEYS.some((k) => f.presets[k].enabled)) problems.push(t("serverLogs.v2.err.single"))
    if (!f.single) {
      const missing = LOG_PRESET_KEYS.filter((k) => f.presets[k].enabled && !f.presets[k].channelId)
      if (missing.length) problems.push(t("serverLogs.v2.err.channels", { list: missing.map((k) => t(`serverLogs.presets.${k}.name`)).join(", ") }))
    }
    if (problems.length) {
      setTab("logs")
      say(false, problems.join(" "))
      return
    }
    setSaving(true)
    setFlash(null)
    let failed = ""
    let wrote = false
    if (logsDirty) {
      try {
        const patch: Parameters<typeof updateLogPresetSettings>[1] = {}
        if (f.single !== b.single) patch.singleChannelMode = f.single
        if (f.singleCh !== b.singleCh) patch.singleChannelId = f.singleCh
        const pp: NonNullable<typeof patch.presets> = {}
        for (const k of LOG_PRESET_KEYS) {
          const n = f.presets[k]
          const o = b.presets[k]
          if (n.enabled !== o.enabled || n.channelId !== o.channelId) pp[k] = { ...(n.enabled !== o.enabled ? { enabled: n.enabled } : {}), ...(n.channelId !== o.channelId ? { channelId: n.channelId } : {}) }
        }
        if (Object.keys(pp).length) patch.presets = pp
        const saved = await updateLogPresetSettings(guildId, patch)
        setLogs((l) => ({ ...saved, auditLogAccess: l?.auditLogAccess }))
        setBase((x) => (x ? { ...x, single: f.single, singleCh: f.singleCh, presets: f.presets } : x))
        wrote = true
      } catch (e) {
        failed = t("serverLogs.v2.failLogs", { error: e instanceof Error ? e.message : String(e) })
      }
    }
    if (alertsDirty && !failed) {
      try {
        const patch: Parameters<typeof updateAlertSettings>[1] = {}
        if (f.alertsOn !== b.alertsOn) patch.enabled = f.alertsOn
        const ids = f.recipients.map((r) => r.id)
        if (!same(ids, b.recipients.map((r) => r.id))) patch.recipients = ids
        const dd: Partial<Record<DetectorKey, boolean>> = {}
        for (const d of [...ATTACKS, ...SUSPICIOUS]) if (f.detectors[d] !== b.detectors[d]) dd[d] = f.detectors[d]
        if (Object.keys(dd).length) patch.detectors = dd
        const saved = await updateAlertSettings(guildId, patch)
        setAlerts(saved)
        setBase((x) => (x ? { ...x, alertsOn: saved.enabled, recipients: saved.recipients, detectors: saved.detectors } : x))
        setForm((x) => (x ? { ...x, alertsOn: saved.enabled, recipients: saved.recipients, detectors: saved.detectors } : x))
        wrote = true
      } catch (e) {
        failed = t("serverLogs.v2.failAlerts", { error: e instanceof Error ? e.message : String(e) })
      }
    }
    setSaving(false)
    if (failed) say(false, wrote ? t("serverLogs.v2.partly", { error: failed }) : failed)
    else say(true, t("serverLogs.v2.saved"))
  }

  function undo() {
    setFlash(null)
    if (base) setForm(base)
  }

  const ready = !loading && !error && f && b && logs
  const onCount = f ? LOG_PRESET_KEYS.filter((k) => f.presets[k].enabled).length : 0

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <ScrollText className="h-7 w-7 text-violet-400" />
          {t("serverLogs.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("serverLogs.v2.sub")}</p>
        <HelpLink to="server-logs" />
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-white/5" role="tablist">
        {(["logs", "alerts"] as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {t(`serverLogs.v2.tabs.${k}`)}
            {ready && k === "logs" && <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">{t("serverLogs.v2.nOf7", { n: onCount })}</span>}
            {ready && k === "alerts" && (premium ? f.alertsOn && <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">{t("serverLogs.v2.on")}</span> : <PremiumChip />)}
            {ready && ((k === "logs" && logsDirty) || (k === "alerts" && alertsDirty)) && <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden="true" />}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      {ready && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <div className="min-w-0 space-y-4">
            {tab === "logs" ? (
              <LogsTab form={f} set={set} setPreset={setPreset} channels={textChannels} audit={logs.auditLogAccess !== false} sel={selPreset} setSel={setSelPreset} />
            ) : (
              <AlertsTab guildId={guildId} form={f} set={set} owner={alerts?.owner ?? null} premium={premium} openPremium={openPremium} loadFailed={alertsError} sel={selDet} setSel={setSelDet} />
            )}
          </div>
          <aside className="lc-msg-preview min-w-0 space-y-4">
            {tab === "logs" ? <LogPreview form={f} sel={selPreset} channels={textChannels} /> : <AlertPreview sel={selDet} />}
          </aside>
        </div>
      )}

      {ready && (
        <div className="sticky bottom-[-24px] z-20 pb-6 pt-3" style={{ background: "linear-gradient(to top, #1c1846 72%, rgba(28,24,70,0))" }}>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />}
              <span className="min-w-0">{flash ? flash.text : dirty ? t("serverLogs.v2.dirty") : t("serverLogs.v2.clean")}</span>
            </span>
            <button type="button" onClick={undo} disabled={!dirty || saving} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
              {t("serverLogs.v2.undo")}
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("serverLogs.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Shared ─────────────────────────────────────────────────

function Section({ title, sub, aside, children }: { title: ReactNode; sub?: ReactNode; aside?: ReactNode; children: ReactNode }) {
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
      className={cn("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35", checked ? "bg-amber-300" : "bg-white/15")}
    >
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function ChannelSelect({ channels, value, onChange, disabled, className }: { channels: Channel[]; value: string | null; onChange: (v: string | null) => void; disabled?: boolean; className?: string }) {
  const { t } = useTranslation()
  return (
    <select value={value ?? ""} disabled={disabled} onClick={(e) => e.stopPropagation()} onChange={(e) => onChange(e.target.value || null)} className={cn(fieldCls, "w-full", className)}>
      <option value="">{t("serverLogs.v2.pickChannel")}</option>
      {value && !channels.some((c) => c.id === value) && <option value={value}>{t("serverLogs.v2.gone")}</option>}
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          # {c.name}
        </option>
      ))}
    </select>
  )
}

function DiscordShell({ head, children }: { head: string; children: ReactNode }) {
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return (
    <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
      <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
        {head}
      </div>
      <div className="flex gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: "#5865f2", color: "#fff" }}>
          UP
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
              Level UP
            </span>
            <span className="rounded px-1 text-[10px] font-semibold" style={{ background: "#5865f2", color: "#fff" }}>
              APP
            </span>
            <span className="text-xs" style={{ color: "#949ba4" }}>
              {now}
            </span>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

// ── Logs ───────────────────────────────────────────────────

function LogsTab({
  form: f,
  set,
  setPreset,
  channels,
  audit,
  sel,
  setSel,
}: {
  form: Form
  set: (p: Partial<Form>) => void
  setPreset: (k: LogPresetKey, p: Partial<Form["presets"][LogPresetKey]>) => void
  channels: Channel[]
  audit: boolean
  sel: LogPresetKey
  setSel: (k: LogPresetKey) => void
}) {
  const { t } = useTranslation()
  const chName = (id: string | null) => channels.find((c) => c.id === id)?.name
  return (
    <>
      {!audit && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-400/30 bg-amber-400/[0.06] px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">{t("serverLogs.v2.auditTitle")}</p>
            <p className="mt-0.5 text-xs text-amber-200/75">{t("serverLogs.v2.auditBody")}</p>
          </div>
        </div>
      )}

      <Section title={t("serverLogs.v2.whereTitle")}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5" role="radiogroup">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              type="button"
              role="radio"
              aria-checked={f.single === v}
              onClick={() => set({ single: v })}
              className={cn("flex flex-col gap-1 rounded-xl border-2 p-3 text-left transition-colors", f.single === v ? "border-amber-300/70 bg-amber-300/[0.07]" : "border-white/10 bg-black/20 hover:border-white/25")}
            >
              <span className="font-semibold text-white">{v ? t("serverLogs.v2.modeSingle") : t("serverLogs.v2.modeSplit")}</span>
              <span className="text-xs leading-snug text-white/50">{v ? t("serverLogs.v2.modeSingleDesc") : t("serverLogs.v2.modeSplitDesc")}</span>
            </button>
          ))}
        </div>
        {f.single && (
          <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
            {t("serverLogs.v2.singleCh")}
            <ChannelSelect channels={channels} value={f.singleCh} onChange={(singleCh) => set({ singleCh })} className="w-auto max-w-[260px]" />
          </div>
        )}
      </Section>

      <Section
        title={t("serverLogs.v2.whatTitle")}
        aside={
          <>
            <button type="button" onClick={() => set({ presets: Object.fromEntries(LOG_PRESET_KEYS.map((k) => [k, { ...f.presets[k], enabled: true }])) as Form["presets"] })} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/80 hover:bg-white/5">
              {t("serverLogs.v2.allOn")}
            </button>
            <button type="button" onClick={() => set({ presets: Object.fromEntries(LOG_PRESET_KEYS.map((k) => [k, { ...f.presets[k], enabled: false }])) as Form["presets"] })} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/80 hover:bg-white/5">
              {t("serverLogs.v2.allOff")}
            </button>
          </>
        }
      >
        <div className="@container divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
          {LOG_PRESET_KEYS.map((k) => {
            const p = f.presets[k]
            const missing = p.enabled && !f.single && !p.channelId
            return (
              <div
                key={k}
                role="button"
                tabIndex={0}
                onClick={() => setSel(k)}
                onKeyDown={(e) => e.key === "Enter" && setSel(k)}
                className={cn("grid cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 @xl:grid-cols-[28px_minmax(0,1fr)_auto_minmax(160px,220px)]", sel === k ? "bg-amber-300/[0.06] shadow-[inset_3px_0_0_#fcd34d]" : "hover:bg-white/[0.02]")}
              >
                <span className={cn("text-center text-lg", !p.enabled && "opacity-50")} aria-hidden="true">
                  {PRESET_ICON[k]}
                </span>
                <span className={cn("min-w-0", !p.enabled && "opacity-60")}>
                  <span className="block text-sm font-semibold text-white">{t(`serverLogs.presets.${k}.name`)}</span>
                  <span className="block text-xs leading-snug text-white/50">{t(`serverLogs.presets.${k}.desc`)}</span>
                </span>
                <Switch checked={p.enabled} onChange={(enabled) => setPreset(k, { enabled })} label={t(`serverLogs.presets.${k}.name`)} />
                <div className="col-span-2 col-start-2 @xl:col-span-1 @xl:col-start-auto">
                  {f.single ? (
                    <span className="block truncate text-xs text-white/50">{p.enabled ? `→ #${chName(f.singleCh) ?? "?"}` : t("serverLogs.v2.off")}</span>
                  ) : (
                    <ChannelSelect channels={channels} value={p.channelId} onChange={(channelId) => setPreset(k, { channelId })} disabled={!p.enabled} className={cn(missing && "border-red-400/60")} />
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <p className="text-xs text-white/45">{t("serverLogs.v2.whatHint")}</p>
      </Section>
    </>
  )
}

function LogPreview({ form: f, sel, channels }: { form: Form; sel: LogPresetKey; channels: Channel[] }) {
  const { t } = useTranslation()
  const s = PRESET_SAMPLE[sel]
  const chId = f.single ? f.singleCh : f.presets[sel].channelId
  const ch = channels.find((c) => c.id === chId)?.name
  const on = LOG_PRESET_KEYS.filter((k) => f.presets[k].enabled)
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("serverLogs.v2.pvTitle")}</p>
      <DiscordShell head={`# ${ch ?? "…"}`}>
        <div className="mt-1 rounded" style={{ background: "#2b2d31", borderLeft: `4px solid ${s.color}`, padding: "8px 12px" }}>
          <p className="text-sm font-semibold" style={{ color: "#f2f3f5" }}>
            {s.title}
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {s.fields.map(([a, v]) => (
              <div key={a} className="min-w-0 text-[12.5px]" style={{ color: "#dbdee1" }}>
                <span className="block text-xs font-bold" style={{ color: "#f2f3f5" }}>
                  {a}
                </span>
                <span className="break-words">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </DiscordShell>
      <p className="text-xs text-white/45">{t("serverLogs.v2.pvNote")}</p>
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-white">{t("serverLogs.v2.pvWhat", { name: t(`serverLogs.presets.${sel}.name`) })}</p>
        <div className="flex flex-wrap gap-1.5">
          {PRESET_EVENTS[sel].map((e) => (
            <span key={e} className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] text-violet-200">
              {e}
            </span>
          ))}
        </div>
      </div>
      <section className="space-y-2 rounded-2xl border border-white/5 bg-[#11111c] p-4">
        <div className="flex items-center">
          <h2 className="text-sm font-semibold text-white">{t("serverLogs.v2.nowTitle")}</h2>
          <span className="ml-auto text-sm font-bold text-emerald-300">{t("serverLogs.v2.nOf7", { n: on.length })}</span>
        </div>
        {on.length === 0 ? (
          <p className="text-xs text-white/45">{t("serverLogs.v2.nothingOn")}</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {on.map((k) => {
              const id = f.single ? f.singleCh : f.presets[k].channelId
              const n = channels.find((c) => c.id === id)?.name
              return (
                <li key={k} className="flex items-center gap-2">
                  <span className="text-emerald-300">✓</span>
                  <span className="text-white/80">{t(`serverLogs.presets.${k}.name`)}</span>
                  <span className={cn("ml-auto truncate", n ? "text-white/45" : "text-red-300")}>{n ? `#${n}` : t("serverLogs.v2.noChannel")}</span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}

// ── Alerts ─────────────────────────────────────────────────

function AlertsTab({
  guildId,
  form: f,
  set,
  owner,
  premium,
  openPremium,
  loadFailed,
  sel,
  setSel,
}: {
  guildId: string
  form: Form
  set: (p: Partial<Form>) => void
  owner: { id: string; tag: string | null } | null
  premium: boolean
  openPremium: () => void
  loadFailed: boolean
  sel: DetectorKey
  setSel: (d: DetectorKey) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<GuildMemberHit[]>([])
  const gate = (fn: () => void) => (premium ? fn() : openPremium())

  useEffect(() => {
    const q = query.trim()
    if (!q) return
    const timer = window.setTimeout(() => {
      searchGuildMembers(guildId, q).then(setHits).catch(() => setHits([]))
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query, guildId])

  if (loadFailed) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{t("serverLogs.v2.alertsLoadError")}</div>

  const ids = f.recipients.map((r) => r.id)
  const row = (d: DetectorKey) => (
    <div
      key={d}
      role="button"
      tabIndex={0}
      onClick={() => setSel(d)}
      onKeyDown={(e) => e.key === "Enter" && setSel(d)}
      className={cn("grid cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5", sel === d ? "bg-amber-300/[0.06] shadow-[inset_3px_0_0_#fcd34d]" : "hover:bg-white/[0.02]")}
    >
      <span className="text-center text-lg" aria-hidden="true">
        {DET_ICON[d]}
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
          {t(`serverLogs.v2.det.${d}.name`)}
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", CRITICAL.includes(d) ? "bg-red-500/20 text-red-300" : "bg-amber-300/15 text-amber-200")}>{CRITICAL.includes(d) ? t("serverLogs.v2.critical") : t("serverLogs.v2.warning")}</span>
        </span>
        <span className="block text-xs leading-snug text-white/50">{t(`serverLogs.v2.det.${d}.when`)}</span>
      </span>
      <Switch checked={f.detectors[d]} onChange={(v) => gate(() => set({ detectors: { ...f.detectors, [d]: v } }))} label={t(`serverLogs.v2.det.${d}.name`)} />
    </div>
  )

  return (
    <>
      <section className="flex items-start gap-4 rounded-2xl border border-amber-300/25 bg-amber-300/[0.05] p-4">
        <Switch checked={f.alertsOn} onChange={(alertsOn) => gate(() => set({ alertsOn }))} label={t("serverLogs.v2.alertsTitle")} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-white">
            {t("serverLogs.v2.alertsTitle")}
            {!premium && <PremiumChip />}
          </p>
          <p className="mt-0.5 text-sm text-white/60">{t("serverLogs.v2.alertsDesc")}</p>
        </div>
      </section>

      <Section title={t("serverLogs.v2.whoTitle")} sub={t("serverLogs.v2.whoSub")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
            👑 {owner?.tag ?? t("serverLogs.v2.owner")} · {t("serverLogs.v2.ownerAlways")}
          </span>
          {f.recipients.map((r) => (
            <span key={r.id} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white/85">
              {r.avatarUrl && <img src={r.avatarUrl} alt="" className="h-4 w-4 rounded-full" />}
              {r.tag ?? r.id}
              <button type="button" aria-label={t("serverLogs.v2.remove")} onClick={() => set({ recipients: f.recipients.filter((x) => x.id !== r.id) })} className="text-white/40 hover:text-red-300">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        {f.recipients.length < 3 ? (
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input value={query} onChange={(e) => (premium ? setQuery(e.target.value) : openPremium())} placeholder={t("serverLogs.v2.addPh")} className={cn(fieldCls, "w-full pl-9")} />
            {hits.length > 0 && query.trim() && (
              <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#15151f] py-1 shadow-2xl">
                {hits
                  .filter((h) => !ids.includes(h.id) && h.id !== owner?.id)
                  .map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setQuery("")
                        setHits([])
                        set({ recipients: [...f.recipients, { id: h.id, tag: h.tag, avatarUrl: h.avatarUrl }] })
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/5"
                    >
                      {h.avatarUrl && <img src={h.avatarUrl} alt="" className="h-5 w-5 rounded-full" />}
                      <span className="text-white/85">{h.displayName}</span>
                      <span className="text-xs text-white/35">{h.tag}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-white/45">{t("serverLogs.v2.max3")}</p>
        )}
        <p className="text-xs text-white/45">{t("serverLogs.v2.dmClosed")}</p>
      </Section>

      <Section title={t("serverLogs.v2.detTitle")}>
        <p className="text-sm font-medium text-white/80">{t("serverLogs.v2.attacks")}</p>
        <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">{ATTACKS.map(row)}</div>
        <p className="pt-1 text-sm font-medium text-white/80">{t("serverLogs.v2.suspicious")}</p>
        <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">{SUSPICIOUS.map(row)}</div>
        <p className="text-xs text-white/45">{t("serverLogs.v2.detHint")}</p>
      </Section>

      <p className="flex flex-wrap items-center gap-1.5 px-1 text-xs text-white/50">
        🛡️ {t("serverLogs.v2.toSecurity")}
        <Link to="/security" className="font-semibold text-amber-300 underline underline-offset-2">
          {t("serverLogs.v2.openSecurity")}
        </Link>
      </p>
    </>
  )
}

function AlertPreview({ sel }: { sel: DetectorKey }) {
  const { t } = useTranslation()
  const s = DET_SAMPLE[sel]
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("serverLogs.v2.pvAlert")}</p>
      <DiscordShell head={t("serverLogs.v2.dmHead")}>
        <div className="mt-1 rounded" style={{ background: "#2b2d31", borderLeft: `4px solid ${CRITICAL.includes(sel) ? "#ed4245" : "#fee75c"}`, padding: "8px 12px" }}>
          <p className="text-sm font-semibold" style={{ color: "#f2f3f5" }}>
            {s.title}
          </p>
          {s.lines.map((l) => (
            <p key={l} className="mt-1 text-[12.5px] leading-snug" style={{ color: "#dbdee1" }}>
              {l}
            </p>
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {s.buttons.map((b, i) => (
            <span key={b} className="rounded px-2.5 py-1 text-xs font-medium text-white" style={{ background: i === 0 && b !== "Ignore" ? "#da373c" : "#4e5058" }}>
              {b}
            </span>
          ))}
        </div>
      </DiscordShell>
      <p className="text-xs text-white/45">{t("serverLogs.v2.pvAlertNote")}</p>
    </>
  )
}
