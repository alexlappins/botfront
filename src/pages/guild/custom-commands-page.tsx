import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Check, Loader2, Plus, SquareSlash, Trash2, Undo2, Wand2, X } from "lucide-react"

import {
  ApiError,
  addCcPreset,
  deleteAutoresponse,
  deleteCustomCommand,
  getChannels,
  getCustomCommands,
  getGuildRoles,
  saveAutoresponse,
  saveCcSettings,
  saveCustomCommand,
  type CcAll,
  type CcAutoresponseWire,
  type CcCommandWire,
  type CcResponseWire,
  type CcSettingsWire,
  type CcSync,
  type Channel,
  type GuildRole,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, PremiumGate, usePremiumModal } from "@/components/premium"
import { BOT_AVATAR } from "@/lib/bot-avatar"

type Tab = "commands" | "auto" | "packs" | "settings"
type Pv = "reply" | "menu" | "limit" | "auto"
type Say = (ok: boolean, text: string) => void

const TABS: Tab[] = ["commands", "auto", "packs", "settings"]
const PACK_ICON: Record<string, string> = { streamer: "🎮", vtuber: "🌙", gaming: "🏰", shop: "🛍" }
const BASE_VARS = ["{user}", "{user.name}", "{target}", "{args}", "{server}", "{members}", "{channel}"]
const OUR_VARS = ["{level}", "{xp}", "{rank}", "{streamer}", "{uptime}", "{stream.title}", "{stream.game}", "{twitch}", "{goal}", "{count}", "{random:a|b|c}"]
const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")
const emptyResp = (): CcResponseWire => ({ type: "text", text: "", title: "", color: "#b4a6ff", imageUrl: null })

function newCommand(): CcCommandWire {
  return {
    name: "",
    aliases: [],
    description: "",
    enabled: true,
    slash: true,
    prefix: true,
    responses: [{ ...emptyResp(), text: "Hello {user}!" }],
    buttons: [],
    where: "channel",
    action: { roleId: null, roleMode: "give", deleteTrigger: false, react: "" },
    cond: { roleIds: [], blockRoleIds: [], channelIds: [], level: 0, live: "any", otherText: "" },
    cooldownUser: 0,
    cooldownServer: 0,
  }
}
const newAuto = (): CcAutoresponseWire => ({ trigger: "", mode: "contains", response: "", react: "", channelIds: [], cooldown: 30, ignoreStaff: true, enabled: true })
const trig = (c: CcCommandWire, prefix: string) => [c.slash && `/${c.name || "…"}`, c.prefix && `${prefix}${c.name || "…"}`].filter(Boolean).join(" · ")

function rel(iso: string | null | undefined, lang: string): string {
  if (!iso) return "—"
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" })
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), "minute")
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour")
  return rtf.format(-Math.round(s / 86400), "day")
}

export function CustomCommandsPage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }
  return <CcEditor key={guildId} guildId={guildId} />
}

function CcEditor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<CcAll | null>(null)
  const [s, setS] = useState<CcSettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("commands")
  const [pv, setPv] = useState<Pv>("reply")
  const [selId, setSelId] = useState<string | null>(null)
  const [draft, setDraft] = useState<CcCommandWire | null>(null)
  const [arSel, setArSel] = useState<string | null>(null)
  const [arDraft, setArDraft] = useState<CcAutoresponseWire | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([getCustomCommands(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
      .then(([d, ch, r]) => {
        if (!alive) return
        setData(d)
        setS(d.settings)
        setChannels(ch)
        setRoles(r.filter((x) => x.id !== guildId))
        const first = d.commands[0]
        setSelId(first?.id ?? null)
        setDraft(first ? structuredClone(first) : null)
        const fa = d.autoresponses[0]
        setArSel(fa?.id ?? null)
        setArDraft(fa ? structuredClone(fa) : null)
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : e instanceof Error ? e.message : t("cc.loadError")))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  const say: Say = (ok, text) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 7000)
  }

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!data || !s) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const dirty = !same(s, data.settings)
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const syncNote = (sync: CcSync, okText: string) => (sync.ok ? say(true, okText) : say(false, `${okText} ${t("cc.syncProblem", { error: sync.error })}`))

  async function reload(keepSel?: string | null) {
    const d = await getCustomCommands(guildId).catch(() => null)
    if (!d) return
    setData(d)
    setS((x) => (x && same(x, data!.settings) ? d.settings : x))
    if (keepSel !== undefined) {
      const c = d.commands.find((x) => x.id === keepSel) ?? d.commands[0]
      setSelId(c?.id ?? null)
      setDraft(c ? structuredClone(c) : null)
    }
  }

  async function saveSettings() {
    if (busy) return
    if (!s!.prefix.trim()) return say(false, t("cc.err.prefix"))
    setBusy("settings")
    try {
      const patch: Partial<CcSettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof CcSettingsWire)[]) if (!same(s![k], data!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const r = await saveCcSettings(guildId, patch)
      setS(r.settings)
      setData((d) => (d ? { ...d, settings: r.settings } : d))
      syncNote(r.sync, t("cc.saved"))
      await reload(selId)
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function saveCmd() {
    if (busy || !draft) return
    if (!draft.name.trim()) return say(false, t("cc.err.name"))
    if (data!.reserved.includes(draft.name)) return say(false, t("cc.err.reserved", { name: draft.name }))
    if (!draft.slash && !draft.prefix) return say(false, t("cc.err.kind"))
    setBusy("cmd")
    try {
      // the counter goes up while people use the command — send it only when it was changed here
      const body: CcCommandWire = { ...draft }
      if (saved && draft.counter === saved.counter) delete body.counter
      const r = await saveCustomCommand(guildId, draft.id ?? null, body)
      syncNote(r.sync, t("cc.cmdSaved", { name: r.command.name }))
      await reload(r.command.id)
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function delCmd() {
    if (busy || !draft?.id) return
    setBusy("del")
    try {
      await deleteCustomCommand(guildId, draft.id)
      say(true, t("cc.cmdDeleted", { name: draft.name }))
      await reload(null)
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function addPack(key: string) {
    if (busy) return
    setBusy(`pack-${key}`)
    try {
      const r = await addCcPreset(guildId, key)
      const text = r.added.length
        ? t("cc.packAdded", { list: r.added.join(", ") }) + (r.skipped.length ? ` ${t("cc.packSkipped", { list: r.skipped.join(", ") })}` : "")
        : t("cc.packNothing")
      syncNote(r.sync, text)
      const d = await getCustomCommands(guildId)
      setData(d)
      const c = d.commands.find((x) => x.name === r.added[0])
      if (c) {
        setSelId(c.id ?? null)
        setDraft(structuredClone(c))
        setTab("commands")
        setPv("reply")
      }
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function saveAr() {
    if (busy || !arDraft) return
    if (!arDraft.trigger.trim()) return say(false, t("cc.err.trigger"))
    if (!arDraft.response.trim() && !arDraft.react.trim()) return say(false, t("cc.err.arEmpty"))
    setBusy("ar")
    try {
      const saved = await saveAutoresponse(guildId, arDraft.id ?? null, arDraft)
      const d = await getCustomCommands(guildId)
      setData(d)
      setArSel(saved.id ?? null)
      setArDraft(structuredClone(saved))
      say(true, t("cc.arSaved"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function delAr() {
    if (busy || !arDraft?.id) return
    setBusy("ardel")
    try {
      await deleteAutoresponse(guildId, arDraft.id)
      const d = await getCustomCommands(guildId)
      setData(d)
      const f = d.autoresponses[0]
      setArSel(f?.id ?? null)
      setArDraft(f ? structuredClone(f) : null)
      say(true, t("cc.arDeleted"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  const saved = data.commands.find((c) => c.id === selId) ?? null
  const cmdDirty = !!draft && (!draft.id || !same(draft, saved))
  const arSaved = data.autoresponses.find((a) => a.id === arSel) ?? null
  const arDirty = !!arDraft && (!arDraft.id || !same(arDraft, arSaved))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <SquareSlash className="h-7 w-7 text-violet-400" />
            {t("cc.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("cc.sub")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Seg
            value={s.enabled ? "on" : "off"}
            options={[
              { v: "off", label: t("cc.off") },
              { v: "on", label: t("cc.on") },
            ]}
            onChange={(v) => setS({ ...s, enabled: v === "on" })}
          />
          <span className="max-w-[300px] text-right text-[11px] text-white/40">{s.enabled ? t("cc.onHint") : t("cc.offHint")}</span>
        </div>
      </div>

      <div className="lc-tabs flex flex-wrap" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k)
              setPv(k === "auto" ? "auto" : "reply")
            }}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {t(`cc.tab.${k}`)}
            {k === "commands" && data.commands.length > 0 && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tab === k ? "bg-black/20 text-black/75" : "bg-violet-400/20 text-violet-200")}>
                {data.commands.length}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {!data.settings.enabled && <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("cc.offBanner")}</p>}
          {tab === "commands" && (
            <CommandsTab
              data={data}
              prefix={data.settings.prefix}
              selId={selId}
              onPick={(c) => {
                setSelId(c.id ?? null)
                setDraft(structuredClone(c))
                setPv("reply")
              }}
              onNew={() => {
                setSelId(null)
                setDraft(newCommand())
                setPv("reply")
              }}
              lang={i18n.language}
            />
          )}
          {tab === "commands" && draft && (
            <CommandEditor
              d={draft}
              setD={(p) => setDraft((x) => (x ? { ...x, ...p } : x))}
              prefix={data.settings.prefix}
              roles={roles}
              textCh={textCh}
              locked={data.lockedRoleIds}
              reserved={data.reserved}
              dirty={cmdDirty}
              busy={busy}
              onSave={() => void saveCmd()}
              onDiscard={() => setDraft(saved ? structuredClone(saved) : null)}
              onDelete={() => void delCmd()}
            />
          )}
          {tab === "auto" && (
            <AutoTab
              list={data.autoresponses}
              sel={arSel}
              d={arDraft}
              setD={(p) => setArDraft((x) => (x ? { ...x, ...p } : x))}
              onPick={(a) => {
                setArSel(a.id ?? null)
                setArDraft(structuredClone(a))
              }}
              onNew={() => {
                setArSel(null)
                setArDraft(newAuto())
              }}
              textCh={textCh}
              dirty={arDirty}
              busy={busy}
              onSave={() => void saveAr()}
              onDiscard={() => setArDraft(arSaved ? structuredClone(arSaved) : null)}
              onDelete={() => void delAr()}
            />
          )}
          {tab === "packs" && (
            <PacksTab
              presets={data.presets}
              existing={data.commands.flatMap((c) => [c.name, ...c.aliases])}
              busy={busy}
              onAdd={(k) => void addPack(k)}
              prefix={data.settings.prefix}
            />
          )}
          {tab === "settings" && <SettingsTab s={s} set={(p) => setS({ ...s, ...p })} textCh={textCh} limits={data.limits} />}
        </div>
        <aside className="lc-msg-preview min-w-0 space-y-2">
          <Preview pv={pv} setPv={setPv} tab={tab} cmd={draft} ar={arDraft} all={data.commands} prefix={s.prefix} errors={s.errors} roles={roles} textCh={textCh} />
        </aside>
      </div>

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span
              role="status"
              className={cn(
                "flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0",
                flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : "text-amber-300",
              )}
            >
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
              <span className="min-w-0">{flash ? flash.text : t("cc.dirty")}</span>
            </span>
            {dirty && (
              <>
                <button
                  type="button"
                  onClick={() => setS(data.settings)}
                  disabled={!!busy}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
                >
                  <Undo2 className="h-4 w-4" />
                  {t("cc.undo")}
                </button>
                <button
                  type="button"
                  onClick={() => void saveSettings()}
                  disabled={!!busy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {busy === "settings" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                  {t("cc.save")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── shared bits ───────────────────────────────────────────

function Section({ title, sub, ours, children }: { title: string; sub?: string; ours?: boolean; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-white">
        {title}
        {ours && <span className="rounded-md bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black/80">{t("cc.ours")}</span>}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

function Seg<V extends string>({ value, options, onChange }: { value: V; options: { v: V; label: ReactNode }[]; onChange: (v: V) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={cn(
            "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm text-white/80">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-amber-300" : "bg-white/15")}
      >
        <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
      </button>
      <span>
        {label}
        {hint && <span className="block text-xs text-white/40">{hint}</span>}
      </span>
    </label>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">{children}</div>
}

function Num({ value, onChange, min, max, label }: { value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return (
    <input
      type="number"
      aria-label={label}
      className={cn(fieldCls, "w-24 py-1.5")}
      value={value}
      min={min}
      max={max}
      onChange={(e) => onChange(Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min))))}
    />
  )
}

function Pick({
  value,
  onChange,
  options,
  none,
  label,
  w = "w-56",
}: {
  value: string | null
  onChange: (v: string | null) => void
  options: { id: string; name: string }[]
  none: string
  label: string
  w?: string
}) {
  return (
    <select aria-label={label} className={cn(fieldCls, w, "py-1.5")} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{none}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

function Chips({ ids, all, onChange, prefix, add }: { ids: string[]; all: { id: string; name: string }[]; onChange: (v: string[]) => void; prefix: string; add: string }) {
  const left = all.filter((x) => !ids.includes(x.id))
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ids.map((id) => (
        <span key={id} className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-white/15 bg-white/5 py-0.5 pl-2.5 pr-1 text-xs text-white/85">
          <span className="truncate">
            {prefix}
            {all.find((x) => x.id === id)?.name ?? id}
          </span>
          <button
            type="button"
            aria-label="×"
            onClick={() => onChange(ids.filter((x) => x !== id))}
            className="rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {left.length > 0 && (
        <select aria-label={add} className={cn(fieldCls, "w-40 py-1 text-xs")} value="" onChange={(e) => e.target.value && onChange([...ids, e.target.value])}>
          <option value="">+ {add}</option>
          {left.map((x) => (
            <option key={x.id} value={x.id}>
              {prefix}
              {x.name}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

function Btn({
  onClick,
  busy,
  children,
  tone = "plain",
  disabled,
}: {
  onClick: () => void
  busy?: boolean
  children: ReactNode
  tone?: "plain" | "go" | "danger"
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium disabled:opacity-50",
        tone === "go"
          ? "bg-violet-600 text-white hover:bg-violet-500"
          : tone === "danger"
            ? "border border-red-400/30 bg-red-500/10 text-red-200 hover:bg-red-500/20"
            : "border border-white/10 bg-white/5 text-white/85 hover:bg-white/10",
      )}
    >
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  )
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="ml-1 inline-block rounded-md bg-violet-400/15 px-1.5 text-[11px] text-violet-200">{children}</span>
}

// ── commands ──────────────────────────────────────────────

function CommandsTab({
  data,
  prefix,
  selId,
  onPick,
  onNew,
  lang,
}: {
  data: CcAll
  prefix: string
  selId: string | null
  onPick: (c: CcCommandWire) => void
  onNew: () => void
  lang: string
}) {
  const { t } = useTranslation()
  const { premium } = usePremium()
  const openPremium = usePremiumModal()
  const cmds = data.commands
  const full = cmds.length >= data.limits.commands
  const top = [...cmds].sort((a, b) => (b.uses30 ?? 0) - (a.uses30 ?? 0))[0]
  const diff = data.stats.prev30 ? Math.round(((data.stats.uses30 - data.stats.prev30) / data.stats.prev30) * 100) : null
  const kpis = [
    { n: String(cmds.length), l: t("cc.kpi.commands"), s: t("cc.kpi.kinds", { slash: cmds.filter((c) => c.slash).length, prefix: cmds.filter((c) => c.prefix).length }) },
    { n: data.stats.uses30.toLocaleString(lang), l: t("cc.kpi.uses"), s: diff === null ? t("cc.kpi.days30") : t("cc.kpi.vsPrev", { d: diff >= 0 ? `+${diff}%` : `${diff}%` }) },
    {
      n: top && (top.uses30 ?? 0) > 0 ? (top.slash ? `/${top.name}` : `${prefix}${top.name}`) : "—",
      l: t("cc.kpi.top"),
      s: top && (top.uses30 ?? 0) > 0 ? t("cc.kpi.times", { count: top.uses30 ?? 0 }) : t("cc.kpi.noUses"),
    },
    { n: String(data.autoresponses.length), l: t("cc.kpi.auto"), s: t("cc.kpi.autoSub") },
  ]
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.l} className="min-w-0 rounded-2xl border border-white/5 bg-[#11111c] p-4">
            <b className="block truncate text-3xl font-bold tabular-nums text-white">{k.n}</b>
            <span className="block text-sm text-white/70">{k.l}</span>
            <small className="line-clamp-2 text-xs text-white/40">{k.s}</small>
          </div>
        ))}
      </div>
      <Section title={t("cc.list")} sub={t("cc.listSub")}>
        {cmds.length === 0 ? (
          <p className="py-4 text-center text-sm text-white/45">{t("cc.noCommands")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-[30%]" />
                <col />
                <col className="w-24" />
                <col className="w-32" />
              </colgroup>
              <thead className="text-[11px] uppercase tracking-wider text-white/40">
                <tr>
                  <th className="px-2 py-1.5">{t("cc.col.command")}</th>
                  <th className="px-2 py-1.5">{t("cc.col.what")}</th>
                  <th className="px-2 py-1.5">{t("cc.col.uses")}</th>
                  <th className="px-2 py-1.5">{t("cc.col.last")}</th>
                </tr>
              </thead>
              <tbody>
                {cmds.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onPick(c)}
                    className={cn("cursor-pointer border-t border-white/5 hover:bg-white/[0.04]", selId === c.id && "bg-violet-500/10", !c.enabled && "opacity-50")}
                  >
                    <td className="px-2 py-2">
                      <b className="block truncate font-mono text-[13px] text-white">{trig(c, prefix)}</b>
                      {c.aliases.length > 0 && (
                        <span className="block truncate text-[11px] text-white/40">{t("cc.or", { list: c.aliases.map((a) => prefix + a).join(", ") })}</span>
                      )}
                    </td>
                    <td className="truncate px-2 py-2 text-xs text-white/55">
                      {c.description || "—"}
                      {c.action.roleId && <Tag>{t(`cc.roleTag.${c.action.roleMode}`)}</Tag>}
                      {c.cond.live === "live" && <Tag>{t("cc.liveTag")}</Tag>}
                      {c.cond.level > 0 && <Tag>{t("cc.levelTag", { n: c.cond.level })}</Tag>}
                    </td>
                    <td className="px-2 py-2 font-semibold tabular-nums text-white">{(c.uses30 ?? 0).toLocaleString(lang)}</td>
                    <td className="truncate px-2 py-2 text-xs text-white/50">{rel(c.lastUsedAt, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button
          type="button"
          onClick={full && !premium ? openPremium : onNew}
          disabled={full && premium}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-sm font-medium text-white/80 hover:bg-white/5 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" /> {t("cc.newCommand")} {full && !premium && <PremiumChip />}
        </button>
        {!premium && (
          <p className="flex flex-wrap items-center gap-2 text-xs text-white/50">
            <PremiumChip /> {t("cc.freeLine", { commands: data.limits.commands, auto: data.limits.autoresponses })}
          </p>
        )}
      </Section>
    </>
  )
}

function CommandEditor({
  d,
  setD,
  prefix,
  roles,
  textCh,
  locked,
  reserved,
  dirty,
  busy,
  onSave,
  onDiscard,
  onDelete,
}: {
  d: CcCommandWire
  setD: (p: Partial<CcCommandWire>) => void
  prefix: string
  roles: GuildRole[]
  textCh: Channel[]
  locked: string[]
  reserved: string[]
  dirty: boolean
  busy: string | null
  onSave: () => void
  onDiscard: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const [confirmDel, setConfirmDel] = useState(false)
  const focus = useRef<{ i: number; el: HTMLTextAreaElement } | null>(null)
  const roleOpts = roles.map((r) => ({ id: r.id, name: `@${r.name}` }))
  const chOpts = textCh.map((c) => ({ id: c.id, name: c.name }))
  const setResp = (i: number, p: Partial<CcResponseWire>) => setD({ responses: d.responses.map((r, j) => (j === i ? { ...r, ...p } : r)) })
  const setCond = (p: Partial<CcCommandWire["cond"]>) => setD({ cond: { ...d.cond, ...p } })
  const setAct = (p: Partial<CcCommandWire["action"]>) => setD({ action: { ...d.action, ...p } })
  const roleTooHigh = !!d.action.roleId && locked.includes(d.action.roleId)
  function insert(v: string) {
    const f = focus.current
    const i = f?.i ?? 0
    const cur = d.responses[i]?.text ?? ""
    const at = f?.el ? f.el.selectionStart : cur.length
    setResp(i, { text: cur.slice(0, at) + v + cur.slice(at) })
  }
  return (
    <>
      <Section title={d.id ? t("cc.editing", { trig: trig(d, prefix) }) : t("cc.newCommand")}>
        <Row>
          {t("cc.f.name")}
          <input
            className={cn(fieldCls, "w-44 py-1.5 font-mono")}
            maxLength={32}
            value={d.name}
            placeholder="socials"
            onChange={(e) => setD({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") })}
          />
          {t("cc.f.aliases")}
          <input
            className={cn(fieldCls, "w-44 py-1.5 font-mono")}
            value={d.aliases.join(", ")}
            placeholder="links, link"
            onChange={(e) =>
              setD({
                aliases: e.target.value
                  .toLowerCase()
                  .split(",")
                  .map((x) => x.trim().replace(/[^a-z0-9_-]/g, ""))
                  .filter((x, i, arr) => x || i === arr.length - 1)
                  .slice(0, 5),
              })
            }
          />
        </Row>
        {reserved.includes(d.name) && <p className="text-xs text-red-300">{t("cc.err.reserved", { name: d.name })}</p>}
        <label className="block space-y-1">
          <span className="text-xs text-white/50">{t("cc.f.description")}</span>
          <input className={cn(fieldCls, "w-full")} maxLength={100} value={d.description} onChange={(e) => setD({ description: e.target.value })} />
        </label>
        <Toggle checked={d.slash} onChange={(v) => setD({ slash: v })} label={t("cc.f.slash", { name: d.name || "…" })} hint={t("cc.f.slashHint")} />
        <Toggle checked={d.prefix} onChange={(v) => setD({ prefix: v })} label={t("cc.f.prefix", { cmd: prefix + (d.name || "…") })} hint={t("cc.f.prefixHint")} />
        <Toggle checked={d.enabled} onChange={(v) => setD({ enabled: v })} label={t("cc.f.enabled")} />
      </Section>

      <Section title={t("cc.sec.answer")} sub={d.responses.length > 1 ? t("cc.randomSub") : undefined}>
        {d.responses.map((r, i) => (
          <div key={i} className="relative space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-center gap-2">
              <Seg
                value={r.type}
                options={[
                  { v: "text" as const, label: t("cc.f.text") },
                  { v: "embed" as const, label: t("cc.f.card") },
                ]}
                onChange={(v) => setResp(i, { type: v })}
              />
              {d.responses.length > 1 && (
                <button
                  type="button"
                  aria-label="×"
                  className="ml-auto rounded p-1 text-white/40 hover:bg-white/10 hover:text-white"
                  onClick={() => setD({ responses: d.responses.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            {r.type === "embed" && (
              <Row>
                {t("cc.f.title")}
                <input className={cn(fieldCls, "w-64 py-1.5")} maxLength={256} value={r.title} onChange={(e) => setResp(i, { title: e.target.value })} />
                {t("cc.f.color")}
                <input
                  type="color"
                  aria-label={t("cc.f.color")}
                  className="h-8 w-10 cursor-pointer rounded border border-white/10 bg-transparent"
                  value={r.color}
                  onChange={(e) => setResp(i, { color: e.target.value })}
                />
              </Row>
            )}
            <textarea
              className={cn(fieldCls, "min-h-[72px] w-full")}
              maxLength={r.type === "embed" ? 4000 : 2000}
              value={r.text}
              onFocus={(e) => (focus.current = { i, el: e.currentTarget })}
              onChange={(e) => setResp(i, { text: e.target.value })}
            />
            {r.type === "embed" && (
              <input
                className={cn(fieldCls, "w-full py-1.5")}
                placeholder={t("cc.f.imagePh")}
                value={r.imageUrl ?? ""}
                onChange={(e) => setResp(i, { imageUrl: e.target.value || null })}
              />
            )}
          </div>
        ))}
        {d.responses.length < 10 && (
          <Btn onClick={() => setD({ responses: [...d.responses, emptyResp()] })}>
            <Plus className="h-3.5 w-3.5" /> {t("cc.f.addVariant")}
          </Btn>
        )}
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
          {t("cc.f.insert")}
          {BASE_VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => insert(v)}
              className="rounded-full border border-violet-400/30 bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-500/20"
            >
              {v}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
          <span className="rounded-md bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold uppercase text-black/80">{t("cc.ours")}</span>
          {OUR_VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => insert(v)}
              className="rounded-full border border-amber-300/40 bg-amber-300/10 px-2 py-0.5 font-mono text-[11px] text-amber-100 hover:bg-amber-300/20"
            >
              {v}
            </button>
          ))}
        </div>
        <p className="text-xs text-white/40">{t("cc.varsHint")}</p>
        <div className="space-y-1.5">
          <span className="text-xs text-white/50">{t("cc.f.buttons")}</span>
          {d.buttons.map((b, i) => (
            <Row key={i}>
              <input
                className={cn(fieldCls, "w-36 py-1.5")}
                maxLength={80}
                placeholder="Twitch"
                value={b.label}
                onChange={(e) => setD({ buttons: d.buttons.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              />
              <input
                className={cn(fieldCls, "w-64 py-1.5")}
                placeholder="https://twitch.tv/…"
                value={b.url}
                onChange={(e) => setD({ buttons: d.buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })}
              />
              <button
                type="button"
                aria-label="×"
                className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white"
                onClick={() => setD({ buttons: d.buttons.filter((_, j) => j !== i) })}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </Row>
          ))}
          {d.buttons.length < 5 && (
            <Btn onClick={() => setD({ buttons: [...d.buttons, { label: "", url: "" }] })}>
              <Plus className="h-3.5 w-3.5" /> {t("cc.f.addButton")}
            </Btn>
          )}
        </div>
        <div className="space-y-1.5">
          <span className="text-xs text-white/50">{t("cc.f.where")}</span>
          <Seg value={d.where} options={(["channel", "reply", "dm", "only"] as const).map((v) => ({ v, label: t(`cc.where.${v}`) }))} onChange={(v) => setD({ where: v })} />
          {d.where === "only" && <p className="text-xs text-white/40">{t("cc.where.onlyHint")}</p>}
        </div>
      </Section>

      <Section title={t("cc.sec.actions")}>
        <PremiumGate>
        <Row>
          {t("cc.f.role")}
          <Pick value={d.action.roleId} onChange={(v) => setAct({ roleId: v })} options={roleOpts} none={t("cc.f.noRole")} label={t("cc.f.role")} w="w-48" />
          <select
            aria-label={t("cc.f.roleMode")}
            className={cn(fieldCls, "py-1.5")}
            value={d.action.roleMode}
            onChange={(e) => setAct({ roleMode: e.target.value as CcCommandWire["action"]["roleMode"] })}
          >
            {(["give", "remove", "toggle"] as const).map((v) => (
              <option key={v} value={v}>
                {t(`cc.roleMode.${v}`)}
              </option>
            ))}
          </select>
        </Row>
        </PremiumGate>
        {roleTooHigh && <p className="text-xs text-orange-300">{t("cc.roleTooHigh")}</p>}
        <Toggle checked={d.action.deleteTrigger} onChange={(v) => setAct({ deleteTrigger: v })} label={t("cc.f.deleteTrigger")} hint={t("cc.f.deleteTriggerHint")} />
        <Row>
          {t("cc.f.react")}
          <input className={cn(fieldCls, "w-20 py-1.5")} maxLength={64} placeholder="💜" value={d.action.react} onChange={(e) => setAct({ react: e.target.value })} />
        </Row>
      </Section>

      <Section title={t("cc.sec.who")}>
        <span className="text-xs text-white/50">{t("cc.f.onlyRoles")}</span>
        <Chips ids={d.cond.roleIds} all={roles.map((r) => ({ id: r.id, name: r.name }))} onChange={(v) => setCond({ roleIds: v })} prefix="@" add={t("cc.add")} />
        <span className="text-xs text-white/50">{t("cc.f.blockRoles")}</span>
        <Chips ids={d.cond.blockRoleIds} all={roles.map((r) => ({ id: r.id, name: r.name }))} onChange={(v) => setCond({ blockRoleIds: v })} prefix="@" add={t("cc.add")} />
        <span className="text-xs text-white/50">{t("cc.f.channels")}</span>
        <Chips ids={d.cond.channelIds} all={chOpts} onChange={(v) => setCond({ channelIds: v })} prefix="#" add={t("cc.add")} />
        <p className="text-xs text-white/40">{t("cc.whoHint")}</p>
      </Section>

      <Section title={t("cc.sec.ours")} ours>
        <Row>
          {t("cc.f.level")}
          <Num value={d.cond.level} min={0} max={500} label={t("cc.f.level")} onChange={(v) => setCond({ level: v })} />
          <span className="text-xs text-white/40">{t("cc.f.levelHint")}</span>
        </Row>
        <span className="text-xs text-white/50">{t("cc.f.live")}</span>
        <Seg value={d.cond.live} options={(["any", "live", "off"] as const).map((v) => ({ v, label: t(`cc.live.${v}`) }))} onChange={(v) => setCond({ live: v })} />
        {d.cond.live !== "any" && (
          <label className="block space-y-1">
            <span className="text-xs text-white/50">{t("cc.f.otherText")}</span>
            <textarea
              className={cn(fieldCls, "min-h-[48px] w-full")}
              maxLength={500}
              placeholder="😴 {streamer} is offline right now."
              value={d.cond.otherText}
              onChange={(e) => setCond({ otherText: e.target.value })}
            />
          </label>
        )}
        {d.id && (
          <Row>
            {t("cc.f.counter")}
            <Num value={d.counter ?? 0} min={0} max={1_000_000_000} label={t("cc.f.counter")} onChange={(v) => setD({ counter: v })} />
            <Btn onClick={() => setD({ counter: 0 })}>{t("cc.f.reset")}</Btn>
          </Row>
        )}
      </Section>

      <Section title={t("cc.sec.cooldown")}>
        <Row>
          {t("cc.f.cdUser")}
          <Num value={d.cooldownUser} min={0} max={86400} label={t("cc.f.cdUser")} onChange={(v) => setD({ cooldownUser: v })} />
          {t("cc.f.cdServer")}
          <Num value={d.cooldownServer} min={0} max={86400} label={t("cc.f.cdServer")} onChange={(v) => setD({ cooldownServer: v })} />
          {t("cc.f.sec")}
        </Row>
        <p className="text-xs text-white/40">{t("cc.cdHint")}</p>
      </Section>

      <div className="flex flex-wrap items-center gap-2">
        <Btn tone="go" busy={busy === "cmd"} disabled={!dirty} onClick={onSave}>
          <Wand2 className="h-3.5 w-3.5" /> {d.id ? t("cc.saveCommand") : t("cc.createCommand")}
        </Btn>
        {dirty && <Btn onClick={onDiscard}>{t("cc.discard")}</Btn>}
        {d.id &&
          (confirmDel ? (
            <Btn tone="danger" busy={busy === "del"} onClick={onDelete}>
              {t("cc.deleteYes")}
            </Btn>
          ) : (
            <Btn tone="danger" onClick={() => setConfirmDel(true)}>
              <Trash2 className="h-3.5 w-3.5" /> {t("cc.delete")}
            </Btn>
          ))}
        {dirty && <span className="text-xs text-amber-300">{t("cc.cmdDirty")}</span>}
      </div>
    </>
  )
}

// ── autoresponses ─────────────────────────────────────────

function AutoTab({
  list,
  sel,
  d,
  setD,
  onPick,
  onNew,
  textCh,
  dirty,
  busy,
  onSave,
  onDiscard,
  onDelete,
}: {
  list: CcAutoresponseWire[]
  sel: string | null
  d: CcAutoresponseWire | null
  setD: (p: Partial<CcAutoresponseWire>) => void
  onPick: (a: CcAutoresponseWire) => void
  onNew: () => void
  textCh: Channel[]
  dirty: boolean
  busy: string | null
  onSave: () => void
  onDiscard: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const modHint = d && /discord\.gg|https?:|www\./i.test(d.trigger)
  return (
    <>
      <Section title={t("cc.autoTitle")} sub={t("cc.autoSub")}>
        {list.length === 0 && <p className="py-3 text-sm text-white/45">{t("cc.noAuto")}</p>}
        {list.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => onPick(a)}
            className={cn(
              "flex w-full flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 p-3 text-left hover:bg-white/[0.04]",
              sel === a.id && "border-violet-400/50",
              !a.enabled && "opacity-50",
            )}
          >
            <div className="min-w-0 flex-1">
              <b className="font-mono text-sm text-white">«{a.trigger}»</b>
              <span className="text-xs text-white/45">
                {" "}
                · {t(`cc.mode.${a.mode}`)}
                {a.cooldown ? ` · ${t("cc.pause", { n: a.cooldown })}` : ""}
              </span>
              <span className="block truncate text-xs italic text-white/55">
                {a.response ? `💬 ${a.response}` : ""}
                {a.react ? ` ${t("cc.reaction")} ${a.react}` : ""}
              </span>
            </div>
            <span className="text-xs text-white/40">{t("cc.kpi.times", { count: a.uses ?? 0 })}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-sm font-medium text-white/80 hover:bg-white/5"
        >
          <Plus className="h-4 w-4" /> {t("cc.newAuto")}
        </button>
      </Section>
      {d && (
        <Section title={d.id ? t("cc.autoEditing", { trigger: d.trigger }) : t("cc.newAuto")}>
          <Row>
            {t("cc.f.trigger")}
            <input className={cn(fieldCls, "w-56 py-1.5")} maxLength={100} value={d.trigger} onChange={(e) => setD({ trigger: e.target.value })} />
            <select aria-label={t("cc.f.mode")} className={cn(fieldCls, "py-1.5")} value={d.mode} onChange={(e) => setD({ mode: e.target.value as CcAutoresponseWire["mode"] })}>
              {(["contains", "word", "exact", "starts"] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`cc.mode.${v}`)}
                </option>
              ))}
            </select>
          </Row>
          {modHint && <p className="text-xs text-orange-300">{t("cc.modHint")}</p>}
          <label className="block space-y-1">
            <span className="text-xs text-white/50">{t("cc.f.reply")}</span>
            <textarea className={cn(fieldCls, "min-h-[56px] w-full")} maxLength={1000} value={d.response} onChange={(e) => setD({ response: e.target.value })} />
          </label>
          <Row>
            {t("cc.f.react")}
            <input className={cn(fieldCls, "w-20 py-1.5")} maxLength={64} placeholder="🎉" value={d.react} onChange={(e) => setD({ react: e.target.value })} />
            {t("cc.f.pause")}
            <Num value={d.cooldown} min={0} max={86400} label={t("cc.f.pause")} onChange={(v) => setD({ cooldown: v })} />
            {t("cc.f.sec")}
          </Row>
          <span className="text-xs text-white/50">{t("cc.f.channels")}</span>
          <Chips ids={d.channelIds} all={textCh.map((c) => ({ id: c.id, name: c.name }))} onChange={(v) => setD({ channelIds: v })} prefix="#" add={t("cc.add")} />
          <Toggle checked={d.ignoreStaff} onChange={(v) => setD({ ignoreStaff: v })} label={t("cc.f.ignoreStaff")} />
          <Toggle checked={d.enabled} onChange={(v) => setD({ enabled: v })} label={t("cc.f.enabled")} />
          <div className="flex flex-wrap items-center gap-2">
            <Btn tone="go" busy={busy === "ar"} disabled={!dirty} onClick={onSave}>
              <Wand2 className="h-3.5 w-3.5" /> {t("cc.saveAuto")}
            </Btn>
            {dirty && <Btn onClick={onDiscard}>{t("cc.discard")}</Btn>}
            {d.id &&
              (confirmDel === d.id ? (
                <Btn tone="danger" busy={busy === "ardel"} onClick={onDelete}>
                  {t("cc.deleteYes")}
                </Btn>
              ) : (
                <Btn tone="danger" onClick={() => setConfirmDel(d.id ?? null)}>
                  <Trash2 className="h-3.5 w-3.5" /> {t("cc.delete")}
                </Btn>
              ))}
          </div>
        </Section>
      )}
    </>
  )
}

function PacksTab({
  presets,
  existing,
  busy,
  onAdd,
  prefix,
}: {
  presets: Record<string, string[]>
  existing: string[]
  busy: string | null
  onAdd: (k: string) => void
  prefix: string
}) {
  const { t } = useTranslation()
  return (
    <>
      <Section title={t("cc.packsTitle")} sub={t("cc.packsSub")} ours>
        {Object.entries(presets).map(([k, names]) => {
          const fresh = names.filter((n) => !existing.includes(n))
          return (
            <div key={k} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 p-3">
              <div className="min-w-0 flex-1">
                <b className="text-sm text-white">
                  {PACK_ICON[k] ?? "🧩"} {t(`cc.pack.${k}.name`)}
                </b>
                <span className="block font-mono text-xs italic text-white/70">{names.map((n) => (existing.includes(n) ? `✓${prefix}${n}` : prefix + n)).join(" · ")}</span>
                <span className="block text-xs text-white/45">{t(`cc.pack.${k}.text`)}</span>
              </div>
              <Btn busy={busy === `pack-${k}`} disabled={!fresh.length} onClick={() => onAdd(k)}>
                {fresh.length ? t("cc.addPack") : t("cc.packHave")}
              </Btn>
            </div>
          )
        })}
        <p className="text-xs text-white/40">{t("cc.packsHint")}</p>
      </Section>
      <Section title={t("cc.countersTitle")} sub="{count}" ours>
        <p className="text-sm text-white/55">{t("cc.countersText")}</p>
      </Section>
    </>
  )
}

function SettingsTab({ s, set, textCh, limits }: { s: CcSettingsWire; set: (p: Partial<CcSettingsWire>) => void; textCh: Channel[]; limits: CcAll["limits"] }) {
  const { t } = useTranslation()
  return (
    <>
      <Section title={t("cc.set.prefix")}>
        <Row>
          {t("cc.set.prefixLabel")}
          <input
            className={cn(fieldCls, "w-16 py-1.5 text-center font-mono")}
            maxLength={3}
            value={s.prefix}
            onChange={(e) => set({ prefix: e.target.value.replace(/\s/g, "") })}
          />
        </Row>
        <p className="text-xs text-white/40">{t("cc.set.prefixHint")}</p>
      </Section>
      <Section title={t("cc.set.list")}>
        <Toggle checked={s.helpList} onChange={(v) => set({ helpList: v })} label={t("cc.set.listOn")} hint={t("cc.set.listHint")} />
      </Section>
      <Section title={t("cc.set.errors")}>
        <Seg
          value={s.errors}
          options={[
            { v: "explain" as const, label: t("cc.set.explain") },
            { v: "silent" as const, label: t("cc.set.silent") },
          ]}
          onChange={(v) => set({ errors: v })}
        />
        <p className="text-xs text-white/40">{t("cc.set.errorsHint")}</p>
      </Section>
      <Section title={t("cc.set.log")}>
        <Row>
          {t("cc.set.channel")}
          <Pick
            value={s.logChannelId}
            onChange={(v) => set({ logChannelId: v })}
            options={textCh.map((c) => ({ id: c.id, name: `# ${c.name}` }))}
            none={t("cc.set.noLog")}
            label={t("cc.set.log")}
          />
        </Row>
        <p className="text-xs text-white/40">{t("cc.set.logHint")}</p>
      </Section>
      <Section title={t("cc.set.limits")}>
        <p className="text-xs text-white/40">{t("cc.set.limitsText", { slash: limits.slash, commands: limits.commands, auto: limits.autoresponses })}</p>
      </Section>
    </>
  )
}

// ── preview ───────────────────────────────────────────────

const SAMPLE: Record<string, string> = {
  "{user}": "@nebula_fox",
  "{user.name}": "nebula_fox",
  "{user.id}": "123456789",
  "{target}": "@luna_bun",
  "{target.name}": "luna_bun",
  "{args}": "Moon Keeper",
  "{server}": "Cloud Nine",
  "{members}": "1284",
  "{channel}": "#general",
  "{level}": "12",
  "{xp}": "5,000",
  "{rank}": "#8",
  "{streamer}": "moonkeeper",
  "{uptime}": "2 h 14 min",
  "{stream.title}": "Silksong blind run!",
  "{stream.game}": "Hollow Knight",
  "{twitch}": "https://twitch.tv/moonkeeper",
  "{goal}": "Road to 500: 312 / 500",
  "{count}": "2391",
}
function fill(text: string): string {
  return text.replace(/\{random:([^}]*)\}/g, (_, x: string) => x.split("|")[0]).replace(/\{[a-z.]+\}/g, (k) => SAMPLE[k] ?? k)
}
function Md({ text }: { text: string }) {
  const parts = fill(text).split(/(\*\*[^*]+\*\*|@[a-z_]+|https?:\/\/\S+)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") ? (
          <b key={i} style={{ color: "#f2f3f5" }}>
            {p.slice(2, -2)}
          </b>
        ) : p.startsWith("@") ? (
          <span key={i} className="rounded px-0.5" style={{ background: "#5865f24d", color: "#c9cdfb" }}>
            {p}
          </span>
        ) : p.startsWith("http") ? (
          <span key={i} style={{ color: "#00a8fc" }}>
            {p}
          </span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  )
}

function Preview({
  pv,
  setPv,
  tab,
  cmd,
  ar,
  all,
  prefix,
  errors,
  roles,
  textCh,
}: {
  pv: Pv
  setPv: (p: Pv) => void
  tab: Tab
  cmd: CcCommandWire | null
  ar: CcAutoresponseWire | null
  all: CcCommandWire[]
  prefix: string
  errors: "explain" | "silent"
  roles: GuildRole[]
  textCh: Channel[]
}) {
  const { t } = useTranslation()
  const modes: Pv[] = tab === "auto" ? ["auto"] : ["reply", "menu", "limit"]
  const cur = modes.includes(pv) ? pv : modes[0]
  const btn = (label: string, key: string) => (
    <span key={key} className="rounded px-2.5 py-1 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
      {label}
    </span>
  )
  const chName = (id?: string) => textCh.find((c) => c.id === id)?.name ?? "general"
  const user = (text: ReactNode, extra?: ReactNode) => (
    <div className="flex gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-bold" style={{ background: "#ffb58a", color: "#3a2a20" }}>
        NF
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
          nebula_fox
        </div>
        <div className="text-[14px]" style={{ color: "#dbdee1" }}>
          {text}
          {extra}
        </div>
      </div>
    </div>
  )
  const bot = (body: ReactNode) => (
    <div className="flex gap-3">
      <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
          Level UP
          <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
            APP
          </span>
        </div>
        {body}
      </div>
    </div>
  )
  let where = `# ${chName(cmd?.cond.channelIds[0])}`
  let body: ReactNode = null
  let hint = ""
  if (cur === "reply" && cmd) {
    const r = cmd.responses[0] ?? emptyResp()
    const call = cmd.prefix ? `${prefix}${cmd.name || "…"}${r.text.includes("{target") ? " @luna_bun" : ""}` : null
    const roleName = roles.find((x) => x.id === cmd.action.roleId)?.name
    if (cmd.where === "dm") where = t("cc.pv.dms")
    body = (
      <div className="space-y-3">
        {cmd.where !== "dm" &&
          (call ? (
            user(call, cmd.action.react ? <span className="ml-1.5 rounded-lg border border-[#5865f2] bg-[#3b3f8a55] px-1.5 text-[12px]">{cmd.action.react} 1</span> : null)
          ) : (
            <p className="text-[12px]" style={{ color: "#949ba4" }}>
              ↳ <b>nebula_fox</b> used <span style={{ color: "#00a8fc" }}>/{cmd.name || "…"}</span>
            </p>
          ))}
        {call && cmd.action.deleteTrigger && cmd.where !== "dm" && (
          <p className="text-[11px] italic" style={{ color: "#949ba4" }}>
            {t("cc.pv.deleted")}
          </p>
        )}
        {bot(
          <>
            {r.type === "embed" ? (
              <div className="space-y-1.5 rounded-[4px] p-3 text-[13px]" style={{ background: "#2b2d31", borderLeft: `4px solid ${r.color}`, color: "#dbdee1" }}>
                {r.title && (
                  <b className="block text-[15px]" style={{ color: "#f2f3f5" }}>
                    {fill(r.title)}
                  </b>
                )}
                <p className="whitespace-pre-wrap">
                  <Md text={r.text} />
                </p>
                {r.imageUrl && <img src={r.imageUrl} alt="" className="max-h-40 w-full rounded object-cover" />}
              </div>
            ) : (
              <p className="whitespace-pre-wrap text-[14px]" style={{ color: "#dbdee1" }}>
                <Md text={r.text || "…"} />
              </p>
            )}
            {cmd.buttons.length > 0 && <div className="flex flex-wrap gap-1.5">{cmd.buttons.map((b, i) => btn(`${b.label || "…"} ↗`, String(i)))}</div>}
            {cmd.where === "only" && (
              <p className="text-[11px]" style={{ color: "#949ba4" }}>
                👁 Only you can see this
              </p>
            )}
          </>,
        )}
      </div>
    )
    hint = [
      cmd.responses.length > 1 && t("cc.pv.variants", { n: cmd.responses.length }),
      cmd.action.roleId && t(`cc.pv.role.${cmd.action.roleMode}`, { role: roleName ?? "?" }),
      t("cc.pv.sample"),
    ]
      .filter(Boolean)
      .join(" ")
  } else if (cur === "menu") {
    const list = all.filter((c) => c.slash && c.enabled)
    body = (
      <div className="space-y-2">
        <div className="rounded-lg p-1.5 text-[14px]" style={{ background: "#2b2d31", color: "#dbdee1" }}>
          <p className="px-2 py-1.5 text-[11px] font-bold" style={{ color: "#949ba4" }}>
            {t("cc.pv.menuHead")}
          </p>
          {list.length === 0 && (
            <p className="px-2 py-1.5 text-[12px]" style={{ color: "#f0b232" }}>
              {t("cc.pv.noSlash")}
            </p>
          )}
          {list.slice(0, 8).map((c) => (
            <div key={c.id ?? c.name} className="flex items-center gap-2.5 rounded-md px-2 py-1.5" style={c.id === cmd?.id ? { background: "#404249" } : undefined}>
              <img src={BOT_AVATAR} alt="" className="h-6 w-6 rounded-full" />
              <b style={{ color: "#f2f3f5" }}>/{c.name}</b>
              <span className="truncate text-[13px]" style={{ color: "#949ba4" }}>
                {c.description}
              </span>
            </div>
          ))}
        </div>
        <div className="rounded-lg px-3 py-2.5 text-[15px]" style={{ background: "#383a40", color: "#dbdee1" }}>
          /
        </div>
      </div>
    )
    hint = t("cc.pv.menuHint")
  } else if (cur === "limit" && cmd) {
    const lines = [
      cmd.cond.level > 0 && `🔒 **${cmd.name}** unlocks at **level ${cmd.cond.level}** — you're level 2. Keep chatting!`,
      cmd.cond.live !== "any" &&
        (cmd.cond.otherText || (cmd.cond.live === "live" ? "😴 This command works only during the stream." : "🔴 This command works only when the stream is offline.")),
      `⏳ Slow down — you can use **${cmd.name}** again in **${cmd.cooldownUser || 15} s**.`,
      cmd.cond.channelIds.length > 0 && `💬 This command works in #${chName(cmd.cond.channelIds[0])}.`,
    ].filter(Boolean) as string[]
    body = (
      <div className="space-y-2">
        {lines.map((l) => (
          <div key={l} className="rounded-lg p-2.5 text-[14px]" style={{ background: "#2b2d31", borderLeft: "3px solid #f23f43", color: "#dbdee1" }}>
            <Md text={l} />
          </div>
        ))}
      </div>
    )
    hint = errors === "explain" ? t("cc.pv.limitExplain") : t("cc.pv.limitSilent")
  } else if (cur === "auto" && ar) {
    where = `# ${chName(ar.channelIds[0])}`
    body = (
      <div className="space-y-3">
        {user(`yo ${ar.trigger || "…"}`, ar.react ? <span className="ml-1.5 rounded-lg border border-[#5865f2] bg-[#3b3f8a55] px-1.5 text-[12px]">{ar.react} 1</span> : null)}
        {ar.response.trim() &&
          bot(
            <p className="whitespace-pre-wrap text-[14px]" style={{ color: "#dbdee1" }}>
              <Md text={ar.response} />
            </p>,
          )}
      </div>
    )
    hint = t("cc.pv.autoHint")
  } else {
    body = (
      <p className="text-[12px]" style={{ color: "#949ba4" }}>
        {t("cc.pv.empty")}
      </p>
    )
  }
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("cc.pv.title")}</p>
      <div className="flex flex-wrap gap-1.5">
        {modes.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setPv(k)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium",
              cur === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white",
            )}
          >
            {t(`cc.pv.${k}`)}
          </button>
        ))}
      </div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          {where}
        </div>
        {body}
      </div>
      {hint && <p className="text-xs leading-relaxed text-white/45">{hint}</p>}
    </>
  )
}
