import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Check, Loader2, Plus, Search, Send, Ticket as TicketIcon, Trash2, Undo2, Wand2, X } from "lucide-react"

import {
  ApiError,
  applyTicketPreset,
  getChannels,
  getGuildRoles,
  getTicketList,
  getTicketOverview,
  getTicketSettings,
  getTicketTranscript,
  publishTicketPanel,
  saveTicketCategories,
  saveTicketSettings,
  type Channel,
  type GuildRole,
  type TicketCategoryWire,
  type TicketOverview,
  type TicketRow,
  type TicketSettingsWire,
  type TranscriptMessage,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, PremiumGate, usePremiumModal } from "@/components/premium"
import { BOT_AVATAR } from "@/lib/bot-avatar"

type Tab = "overview" | "panel" | "categories" | "archive" | "automation" | "settings"
type Pv = "panel" | "ticket" | "card" | "transcript" | "rating"
type Cat = TicketCategoryWire & { key: string }
type Form = { s: TicketSettingsWire; cats: Cat[] }

const TABS: Tab[] = ["overview", "panel", "categories", "archive", "automation", "settings"]
const PRESET_ICON: Record<string, string> = { streamer: "🎮", shop: "🛍", artist: "🎨", community: "🏰" }
const TZS = ["UTC", "Europe/Kyiv", "Europe/London", "Europe/Berlin", "Europe/Madrid", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo", "Asia/Tokyo"]
const STATUS_COLOR: Record<TicketRow["status"], string> = { open: "#ffb58a", claimed: "#b4a6ff", review: "#ffda78", closed: "#8ddac5" }
const VARS = ["{user}", "{number}", "{category}", "{staff}"]
const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
let keySeq = 0
const withKeys = (list: TicketCategoryWire[]): Cat[] => list.map((c) => ({ ...c, key: c.id ?? `new-${++keySeq}` }))
const stripKeys = (list: Cat[]): TicketCategoryWire[] => list.map(({ key: _k, ...c }) => c) // eslint-disable-line @typescript-eslint/no-unused-vars

function ago(iso: string, lang: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" })
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), "minute")
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour")
  return rtf.format(-Math.round(s / 86400), "day")
}
/** No team reply for 30+ minutes. */
function waitingLong(x: TicketRow): boolean {
  return !x.firstResponseAt && Date.now() - new Date(x.createdAt).getTime() > 30 * 60_000
}
function dur(sec: number | null, t: (k: string, o?: Record<string, unknown>) => string): string {
  if (sec === null || !Number.isFinite(sec)) return "—"
  if (sec < 3600) return t("tickets.min", { n: Math.max(1, Math.round(sec / 60)) })
  if (sec < 86400) return t("tickets.hours", { n: Math.round(sec / 360) / 10 })
  return t("tickets.days", { n: Math.round(sec / 8640) / 10 })
}

export function TicketsPage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }
  return <TicketsEditor key={guildId} guildId={guildId} />
}

function TicketsEditor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [form, setForm] = useState<Form | null>(null)
  const [base, setBase] = useState<Form | null>(null)
  const [presets, setPresets] = useState<string[]>([])
  const [limits, setLimits] = useState<{ topics: number; questions: number }>({ topics: 25, questions: 5 })
  const [ov, setOv] = useState<TicketOverview | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("overview")
  const [pv, setPv] = useState<Pv>("ticket")
  const [selCat, setSelCat] = useState<string | null>(null)
  const [selTicket, setSelTicket] = useState<TicketRow | null>(null)
  const [transcript, setTranscript] = useState<{ ticket: TicketRow; messages: TranscriptMessage[] } | null>(null)
  const [panelCh, setPanelCh] = useState<string | null>(null)
  const [busy, setBusy] = useState<"save" | "panel" | "preset" | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([getTicketSettings(guildId), getTicketOverview(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
      .then(([st, o, ch, r]) => {
        if (!alive) return
        const f = { s: st.settings, cats: withKeys(st.categories) }
        setForm(f)
        setBase(f)
        setPresets(st.presets)
        if (st.limits) setLimits(st.limits)
        setOv(o)
        setChannels(ch)
        setRoles(r.filter((x) => x.id !== guildId))
        setPanelCh(st.settings.panelChannelId)
        setSelCat(f.cats[0]?.key ?? null)
        setSelTicket(o.open[0] ?? null)
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : e instanceof Error ? e.message : t("tickets.loadError")))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(() => {
    if (!selTicket || selTicket.status !== "closed") return setTranscript(null)
    let alive = true
    getTicketTranscript(guildId, selTicket.id)
      .then((d) => alive && setTranscript(d))
      .catch(() => alive && setTranscript(null))
    return () => {
      alive = false
    }
  }, [guildId, selTicket])

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 6000)
  }

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!form || !base || !ov) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const f = form
  const dirty = !same(form, base)
  const set = (p: Partial<TicketSettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setForm((x) => (x ? { ...x, s: { ...x.s, ...p } } : x))
  }
  const setCats = (cats: Cat[]) => {
    setFlash((x) => (x && x.ok ? null : x))
    setForm((x) => (x ? { ...x, cats } : x))
  }
  const setCat = (key: string, p: Partial<Cat>) => setCats(f.cats.map((c) => (c.key === key ? { ...c, ...p } : c)))
  const textCh = channels.filter((c) => c.type === 0)
  const discordCats = channels.filter((c) => c.type === 4)

  function problems(): string[] {
    const out: string[] = []
    f.cats.forEach((c, i) => {
      if (!c.name.trim()) out.push(t("tickets.err.name", { n: i + 1 }))
      if (c.mode === "thread" && !c.threadChannelId) out.push(t("tickets.err.thread", { name: c.name || i + 1 }))
      if (!c.staffRoleIds.length) out.push(t("tickets.err.staff", { name: c.name || i + 1 }))
      if (c.isApplication && !c.approveRoleId) out.push(t("tickets.err.approveRole", { name: c.name || i + 1 }))
    })
    if (f.s.autoClose && f.s.warnHours >= f.s.closeHours) out.push(t("tickets.err.warn"))
    if (f.s.hoursOn && f.s.hoursFrom === f.s.hoursTo) out.push(t("tickets.err.hours"))
    return out
  }

  async function save() {
    if (busy) return
    const p = problems()
    if (p.length) return say(false, p[0])
    setBusy("save")
    try {
      let s = base!.s
      if (!same(f.s, base!.s)) {
        const patch: Partial<TicketSettingsWire> = {}
        for (const k of Object.keys(f.s) as (keyof TicketSettingsWire)[]) if (!same(f.s[k], base!.s[k])) (patch as Record<string, unknown>)[k] = f.s[k]
        s = await saveTicketSettings(guildId, patch)
      }
      let cats = base!.cats
      if (!same(f.cats, base!.cats)) {
        const savedCats = withKeys(await saveTicketCategories(guildId, stripKeys(f.cats)))
        // keep the selection on the same position
        const idx = f.cats.findIndex((c) => c.key === selCat)
        cats = savedCats
        setSelCat(savedCats[Math.max(0, idx)]?.key ?? null)
      }
      const next = { s, cats }
      setForm(next)
      setBase(next)
      say(true, s.panelMessageId && !same(f.cats, base!.cats) ? t("tickets.savedRepublish") : t("tickets.saved"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function publish() {
    if (dirty) return say(false, t("tickets.saveFirst"))
    if (!panelCh) return say(false, t("tickets.err.panelCh"))
    setBusy("panel")
    try {
      const s = await publishTicketPanel(guildId, panelCh)
      const next = { s, cats: base!.cats }
      setForm(next)
      setBase(next)
      say(true, t("tickets.published"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function preset(key: string) {
    if (dirty) return say(false, t("tickets.saveFirst"))
    setBusy("preset")
    try {
      const cats = withKeys(await applyTicketPreset(guildId, key))
      const next = { s: base!.s, cats }
      setForm(next)
      setBase(next)
      setSelCat(cats[cats.length - 1]?.key ?? null)
      setTab("categories")
      setPv("ticket")
      say(true, t("tickets.presetAdded"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  const cat = f.cats.find((c) => c.key === selCat) ?? null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <TicketIcon className="h-7 w-7 text-violet-400" />
            {t("tickets.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("tickets.sub")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Seg value={f.s.enabled ? "on" : "off"} options={[{ v: "off", label: t("tickets.off") }, { v: "on", label: t("tickets.on") }]} onChange={(v) => set({ enabled: v === "on" })} />
          <span className="max-w-[300px] text-right text-[11px] text-white/40">{f.s.enabled ? t("tickets.onHint") : t("tickets.offHint")}</span>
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
              setPv(({ overview: "ticket", panel: "panel", categories: "ticket", archive: "transcript", automation: "ticket", settings: "card" } as const)[k])
              if (k === "archive") setSelTicket(null)
              else if (selTicket?.status === "closed") setSelTicket(ov.open[0] ?? null)
            }}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {t(`tickets.tab.${k}`)}
            {k === "overview" && ov.open.length > 0 && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tab === k ? "bg-black/20 text-black/75" : "bg-violet-400/20 text-violet-200")}>{ov.open.length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {!f.s.enabled && tab !== "overview" && tab !== "archive" && <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("tickets.offBanner")}</p>}
          {tab === "overview" && (
            <OverviewTab
              ov={ov}
              sel={selTicket}
              onPick={(x) => {
                setSelTicket(x)
                setPv("ticket")
              }}
              lang={lang}
            />
          )}
          {tab === "panel" && <PanelTab f={f} set={set} channels={textCh} panelCh={panelCh} setPanelCh={setPanelCh} onPublish={() => void publish()} busy={busy} presets={presets} onPreset={(k) => void preset(k)} />}
          {tab === "categories" && <CategoriesTab f={f} setCats={setCats} setCat={setCat} sel={selCat} setSel={setSelCat} roles={roles} textCh={textCh} discordCats={discordCats} limits={limits} />}
          {tab === "archive" && (
            <ArchiveTab
              guildId={guildId}
              cats={f.cats}
              sel={selTicket}
              onPick={(x) => {
                setSelTicket(x)
                setPv("transcript")
              }}
              lang={lang}
            />
          )}
          {tab === "automation" && <AutomationTab f={f} set={set} roles={roles} />}
          {tab === "settings" && <SettingsTab f={f} set={set} roles={roles} textCh={textCh} />}
        </div>
        <aside className="lc-msg-preview min-w-0 space-y-2">
          <Preview pv={pv} setPv={setPv} f={f} cat={tab === "categories" ? cat : null} ticket={selTicket} transcript={transcript} panelChName={textCh.find((c) => c.id === panelCh)?.name} />
        </aside>
      </div>

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : "text-amber-300")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
              <span className="min-w-0">{flash ? flash.text : t("tickets.dirty")}</span>
            </span>
            <button type="button" onClick={() => setForm(base)} disabled={!dirty || !!busy} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
              {t("tickets.undo")}
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || !!busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("tickets.save")}
            </button>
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
        {ours && <span className="rounded-md bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black/80">{t("tickets.ours")}</span>}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button key={String(o.v)} type="button" onClick={() => onChange(o.v)} className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-amber-300" : "bg-white/15")}>
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm text-white/80">
      <Switch checked={checked} onChange={onChange} label={label} />
      <span>{label}</span>
    </label>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">{children}</div>
}

function Num({ value, onChange, min, max, label }: { value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return <input type="number" aria-label={label} className={cn(fieldCls, "w-20 py-1.5")} value={value} min={min} max={max} onChange={(e) => onChange(Math.min(max, Math.max(min, Math.round(Number(e.target.value) || min))))} />
}

function Pick({ value, onChange, options, none, label, w = "w-56" }: { value: string | null; onChange: (v: string | null) => void; options: { id: string; name: string }[]; none: string; label: string; w?: string }) {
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
          <button type="button" aria-label="×" onClick={() => onChange(ids.filter((x) => x !== id))} className="rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white">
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

function Status({ s }: { s: TicketRow["status"] }) {
  const { t } = useTranslation()
  const c = STATUS_COLOR[s]
  return (
    <span className="inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold" style={{ color: c, background: `${c}22` }}>
      {t(`tickets.status.${s}`)}
    </span>
  )
}

function TicketTable({ rows, sel, onPick, lang, closed }: { rows: TicketRow[]; sel: TicketRow | null; onPick: (x: TicketRow) => void; lang: string; closed?: boolean }) {
  const { t } = useTranslation()
  if (!rows.length) return <p className="py-6 text-center text-sm text-white/45">{closed ? t("tickets.noClosed") : t("tickets.noOpen")}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed text-left text-sm">
        <colgroup>
          <col className="w-14" />
          <col className="w-[28%]" />
          <col />
          <col className="w-32" />
          <col className="w-32" />
        </colgroup>
        <thead className="text-[11px] uppercase tracking-wider text-white/40">
          <tr>
            <th className="px-2 py-1.5">#</th>
            <th className="truncate px-2 py-1.5">{t("tickets.col.member")}</th>
            <th className="truncate px-2 py-1.5">{t("tickets.col.topic")}</th>
            <th className="truncate px-2 py-1.5">{t("tickets.col.status")}</th>
            <th className="truncate px-2 py-1.5">{t("tickets.col.by")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => {
            const waiting = !closed && waitingLong(x)
            return (
              <tr key={x.id} onClick={() => onPick(x)} className={cn("cursor-pointer border-t border-white/5 hover:bg-white/[0.04]", sel?.id === x.id && "bg-violet-500/10")}>
                <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-white/50">#{x.number}</td>
                <td className="px-2 py-2">
                  <b className="block truncate font-semibold text-white">
                    {x.priority ? "⭐ " : ""}@{x.userTag}
                  </b>
                  <span className="block truncate text-[11px] text-white/40">{ago(closed && x.closedAt ? x.closedAt : x.createdAt, lang)}</span>
                </td>
                <td className="truncate whitespace-nowrap px-2 py-2 text-white/75">
                  {x.categoryEmoji} {x.categoryName}
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <Status s={x.status} />
                  {waiting && <span className="block text-[11px] text-orange-300">{t("tickets.noReply")}</span>}
                  {x.rating ? <span className="block text-[11px] text-amber-200">{"★".repeat(x.rating)}</span> : null}
                </td>
                <td className="truncate whitespace-nowrap px-2 py-2 text-white/70">{x.claimedTag ?? <span className="text-white/30">—</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ── tabs ──────────────────────────────────────────────────

function OverviewTab({ ov, sel, onPick, lang }: { ov: TicketOverview; sel: TicketRow | null; onPick: (x: TicketRow) => void; lang: string }) {
  const { t } = useTranslation()
  const diff = ov.closed7 - ov.closedPrev
  const kpis = [
    { n: String(ov.open.length), l: t("tickets.kpi.open"), s: ov.waitingLong ? t("tickets.kpi.waiting", { n: ov.waitingLong }) : t("tickets.kpi.allAnswered") },
    { n: dur(ov.firstResponseSec, t), l: t("tickets.kpi.frt"), s: t("tickets.kpi.days7") },
    { n: String(ov.closed7), l: t("tickets.kpi.closed"), s: t("tickets.kpi.vsPrev", { d: diff >= 0 ? `+${diff}` : String(diff) }) },
    { n: ov.rating ? `${ov.rating.toFixed(1)} ★` : "—", l: t("tickets.kpi.rating"), s: t("tickets.kpi.reviews", { count: ov.ratings }) },
  ]
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.l} className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
            <b className="block text-3xl font-bold tabular-nums text-white">{k.n}</b>
            <span className="block text-sm text-white/70">{k.l}</span>
            <small className="line-clamp-2 text-xs text-white/40">{k.s}</small>
          </div>
        ))}
      </div>
      <Section title={t("tickets.queue")} sub={t("tickets.queueSub")}>
        <TicketTable rows={ov.open} sel={sel} onPick={onPick} lang={lang} />
      </Section>
      <Section title={t("tickets.team")} sub={t("tickets.days30")}>
        {ov.team.length === 0 ? (
          <p className="text-sm text-white/45">{t("tickets.noTeam")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {ov.team.map((m) => (
              <div key={m.tag} className="rounded-xl border border-white/5 bg-black/20 p-3 text-sm">
                <b className="block truncate text-white">🛡 {m.tag}</b>
                <span className="block text-xs text-white/50">
                  {t("tickets.teamLine", { count: m.n, frt: dur(m.frtSec, t) })}
                  {m.rating ? ` · ★ ${m.rating.toFixed(1)}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  )
}

function PanelTab({
  f,
  set,
  channels,
  panelCh,
  setPanelCh,
  onPublish,
  busy,
  presets,
  onPreset,
}: {
  f: Form
  set: (p: Partial<TicketSettingsWire>) => void
  channels: Channel[]
  panelCh: string | null
  setPanelCh: (v: string | null) => void
  onPublish: () => void
  busy: string | null
  presets: string[]
  onPreset: (k: string) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <Section title={t("tickets.panel")} sub={t("tickets.panelSub")}>
        <Row>
          {t("tickets.channel")}
          <Pick value={panelCh} onChange={setPanelCh} options={channels.map((c) => ({ id: c.id, name: `# ${c.name}` }))} none={t("tickets.pickChannel")} label={t("tickets.channel")} />
          {t("tickets.look")}
          <Seg value={f.s.panelStyle} options={[{ v: "buttons" as const, label: t("tickets.buttons") }, { v: "menu" as const, label: t("tickets.menu") }]} onChange={(panelStyle) => set({ panelStyle })} />
        </Row>
        <label className="block space-y-1 text-[11px] text-white/45">
          <span>{t("tickets.panelTitle")}</span>
          <input className={cn(fieldCls, "w-full")} value={f.s.panelTitle} maxLength={200} onChange={(e) => set({ panelTitle: e.target.value })} />
        </label>
        <label className="block space-y-1 text-[11px] text-white/45">
          <span>{t("tickets.panelText")}</span>
          <textarea className={cn(fieldCls, "h-20 w-full resize-y")} value={f.s.panelText} maxLength={1500} onChange={(e) => set({ panelText: e.target.value })} />
        </label>
        <Row>
          {t("tickets.color")}
          <input type="color" aria-label={t("tickets.color")} value={f.s.panelColor} onChange={(e) => set({ panelColor: e.target.value })} className="h-8 w-12 cursor-pointer rounded border border-white/10 bg-transparent" />
        </Row>
        <p className="text-xs text-white/40">{t("tickets.panelHint")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onPublish} disabled={!!busy || !f.s.enabled} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40">
            {busy === "panel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {f.s.panelMessageId ? t("tickets.update") : t("tickets.publish")}
          </button>
          {!f.s.enabled && <span className="text-xs text-white/45">{t("tickets.enableFirst")}</span>}
          {f.s.panelMessageId && f.s.enabled && <span className="text-xs text-emerald-300/80">{t("tickets.panelLive")}</span>}
        </div>
      </Section>
      <Section title={t("tickets.presets")} sub={t("tickets.presetsSub")} ours>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {presets.map((k) => (
            <button key={k} type="button" disabled={!!busy} onClick={() => onPreset(k)} className="rounded-xl border border-white/5 bg-black/20 p-3 text-left hover:border-white/20 disabled:opacity-50">
              <b className="block text-sm text-white">
                {PRESET_ICON[k] ?? "🎫"} {t(`tickets.preset.${k}.name`)}
              </b>
              <span className="block text-xs text-white/45">{t(`tickets.preset.${k}.list`)}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-white/40">{t("tickets.presetHint")}</p>
      </Section>
    </>
  )
}

function CategoriesTab({
  f,
  setCats,
  setCat,
  sel,
  setSel,
  roles,
  textCh,
  discordCats,
  limits,
}: {
  f: Form
  limits: { topics: number; questions: number }
  setCats: (c: Cat[]) => void
  setCat: (key: string, p: Partial<Cat>) => void
  sel: string | null
  setSel: (k: string | null) => void
  roles: GuildRole[]
  textCh: Channel[]
  discordCats: Channel[]
}) {
  const { t } = useTranslation()
  const { premium } = usePremium()
  const openPremium = usePremiumModal()
  const c = f.cats.find((x) => x.key === sel) ?? null
  function add() {
    const key = `new-${++keySeq}`
    setCats([
      ...f.cats,
      { key, emoji: "🎫", name: t("tickets.newCatName"), description: "", staffRoleIds: [], mode: "channel", parentId: null, threadChannelId: null, naming: "ticket-{number}", welcome: "Hi {user}! Thanks for reaching out — describe your issue and the team will reply soon.", questions: [], isApplication: false, approveRoleId: null },
    ])
    setSel(key)
  }
  function move(dir: -1 | 1) {
    if (!c) return
    const i = f.cats.findIndex((x) => x.key === c.key)
    const j = i + dir
    if (j < 0 || j >= f.cats.length) return
    const next = [...f.cats]
    ;[next[i], next[j]] = [next[j], next[i]]
    setCats(next)
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {f.cats.map((x) => (
          <button key={x.key} type="button" onClick={() => setSel(x.key)} className={cn("min-w-0 rounded-xl border p-3 text-left", x.key === sel ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/5 bg-[#11111c] hover:border-white/15")}>
            <span className="text-lg">{x.emoji}</span>
            <b className="block truncate text-xs text-white">{x.name}</b>
            <small className="block truncate text-[11px] text-white/45">
              {x.mode === "thread" ? t("tickets.thread") : t("tickets.channelMode")} · {t("tickets.qCount", { count: x.questions.length })}
              {x.isApplication ? ` · ${t("tickets.application")}` : ""}
            </small>
          </button>
        ))}
        {f.cats.length >= limits.topics && !premium && (
          <button type="button" onClick={openPremium} className="flex min-h-[74px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-amber-300/25 text-xs text-white/60 hover:border-amber-300/50">
            <PremiumChip />
            {t("tickets.moreTopics")}
          </button>
        )}
        {f.cats.length < limits.topics && (
          <button type="button" onClick={add} className="flex min-h-[74px] flex-col items-center justify-center rounded-xl border border-dashed border-white/15 text-sm text-white/60 hover:border-white/30">
            <Plus className="h-4 w-4" />
            {t("tickets.addCat")}
          </button>
        )}
      </div>
      {!premium && <p className="flex flex-wrap items-center gap-2 text-xs text-white/50"><PremiumChip /> {t("tickets.freeTopics")}</p>}
      {!c && <p className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-6 text-center text-sm text-white/50">{t("tickets.noCats")}</p>}
      {c && (
        <>
          <Section title={`${c.emoji} ${c.name}`}>
            <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-2">
              <label className="space-y-1 text-[11px] text-white/45">
                <span>{t("tickets.emoji")}</span>
                <input className={cn(fieldCls, "w-full")} value={c.emoji} maxLength={64} onChange={(e) => setCat(c.key, { emoji: e.target.value })} />
              </label>
              <label className="space-y-1 text-[11px] text-white/45">
                <span>{t("tickets.name")}</span>
                <input className={cn(fieldCls, "w-full")} value={c.name} maxLength={80} onChange={(e) => setCat(c.key, { name: e.target.value })} />
              </label>
            </div>
            <label className="block space-y-1 text-[11px] text-white/45">
              <span>{t("tickets.desc")}</span>
              <input className={cn(fieldCls, "w-full")} value={c.description} maxLength={100} onChange={(e) => setCat(c.key, { description: e.target.value })} />
            </label>
            <p className="text-xs text-white/45">{t("tickets.staff")}</p>
            <Chips ids={c.staffRoleIds} all={roles} onChange={(staffRoleIds) => setCat(c.key, { staffRoleIds })} prefix="@" add={t("tickets.add")} />
            <Row>
              {t("tickets.where")}
              <Seg
                value={c.mode}
                options={[
                  { v: "channel" as const, label: t("tickets.channelMode") },
                  {
                    v: "thread" as const,
                    label: (
                      <>
                        {t("tickets.thread")} <span className="ml-1 rounded bg-amber-300 px-1 text-[9px] font-bold uppercase text-black/80">{t("tickets.ours")}</span>
                      </>
                    ),
                  },
                ]}
                onChange={(mode) => setCat(c.key, { mode })}
              />
            </Row>
            <p className="text-xs text-white/40">{c.mode === "thread" ? t("tickets.threadHint") : t("tickets.channelHint")}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {c.mode === "channel" ? (
                <label className="space-y-1 text-[11px] text-white/45">
                  <span>{t("tickets.discordCat")}</span>
                  <Pick value={c.parentId} onChange={(parentId) => setCat(c.key, { parentId })} options={discordCats.map((x) => ({ id: x.id, name: x.name }))} none={t("tickets.noParent")} label={t("tickets.discordCat")} w="w-full" />
                </label>
              ) : (
                <label className="space-y-1 text-[11px] text-white/45">
                  <span>{t("tickets.threadCh")}</span>
                  <Pick value={c.threadChannelId} onChange={(threadChannelId) => setCat(c.key, { threadChannelId })} options={textCh.map((x) => ({ id: x.id, name: `# ${x.name}` }))} none={t("tickets.pickChannel")} label={t("tickets.threadCh")} w="w-full" />
                </label>
              )}
              <label className="space-y-1 text-[11px] text-white/45">
                <span>{t("tickets.naming")}</span>
                <input className={cn(fieldCls, "w-full")} value={c.naming} maxLength={60} onChange={(e) => setCat(c.key, { naming: e.target.value })} />
              </label>
            </div>
            <label className="block space-y-1 text-[11px] text-white/45">
              <span>{t("tickets.welcome")}</span>
              <textarea className={cn(fieldCls, "h-20 w-full resize-y")} value={c.welcome} maxLength={1500} onChange={(e) => setCat(c.key, { welcome: e.target.value })} />
            </label>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
              {t("tickets.insert")}
              {VARS.map((v) => (
                <button key={v} type="button" onClick={() => setCat(c.key, { welcome: c.welcome + v })} className="rounded-md bg-violet-500/15 px-1.5 py-0.5 font-mono text-violet-200 hover:bg-violet-500/25">
                  {v}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => move(-1)} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70">
                ← {t("tickets.moveLeft")}
              </button>
              <button type="button" onClick={() => move(1)} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70">
                {t("tickets.moveRight")} →
              </button>
              <button
                type="button"
                onClick={() => {
                  const rest = f.cats.filter((x) => x.key !== c.key)
                  setCats(rest)
                  setSel(rest[0]?.key ?? null)
                }}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-400/20 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("tickets.removeCat")}
              </button>
            </div>
          </Section>
          <Section title={t("tickets.form")} sub={t("tickets.formSub")}>
            {c.questions.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-violet-500/25 text-xs font-bold text-violet-100">{i + 1}</span>
                <input className={cn(fieldCls, "min-w-0 flex-1 py-1.5")} value={q} maxLength={45} onChange={(e) => setCat(c.key, { questions: c.questions.map((x, j) => (j === i ? e.target.value : x)) })} />
                <button type="button" aria-label={t("tickets.remove")} onClick={() => setCat(c.key, { questions: c.questions.filter((_, j) => j !== i) })} className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-red-300">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
            {c.questions.length < limits.questions && (
              <button type="button" onClick={() => setCat(c.key, { questions: [...c.questions, ""] })} className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-white/15 px-3 py-2 text-sm text-white/70">
                <Plus className="h-4 w-4" />
                {t("tickets.addQ")}
              </button>
            )}
            <p className="text-xs text-white/40">{t("tickets.formHint")}</p>
          </Section>
          <Section title={t("tickets.app")} sub={t("tickets.appSub")} ours>
            <PremiumGate className="space-y-3">
            <Toggle checked={c.isApplication} onChange={(isApplication) => setCat(c.key, { isApplication })} label={t("tickets.appOn")} />
            {c.isApplication && (
              <>
                <Row>
                  {t("tickets.approveRole")}
                  <Pick value={c.approveRoleId} onChange={(approveRoleId) => setCat(c.key, { approveRoleId })} options={roles.map((r) => ({ id: r.id, name: `@${r.name}` }))} none={t("tickets.pickRole")} label={t("tickets.approveRole")} />
                </Row>
                <p className="text-xs text-white/40">{t("tickets.appHint")}</p>
              </>
            )}
            </PremiumGate>
          </Section>
        </>
      )}
    </>
  )
}

function ArchiveTab({ guildId, cats, sel, onPick, lang }: { guildId: string; cats: Cat[]; sel: TicketRow | null; onPick: (x: TicketRow) => void; lang: string }) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [cat, setCat] = useState("")
  const [page, setPage] = useState(0)
  const [data, setData] = useState<{ rows: TicketRow[]; total: number; pages: number } | null>(null)
  useEffect(() => {
    let alive = true
    const h = setTimeout(() => {
      getTicketList(guildId, { status: "closed", q: q.trim() || undefined, category: cat || undefined, page })
        .then((d) => alive && setData(d))
        .catch(() => alive && setData({ rows: [], total: 0, pages: 0 }))
    }, 250)
    return () => {
      alive = false
      clearTimeout(h)
    }
  }, [guildId, q, cat, page])
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input className={cn(fieldCls, "w-full pl-9")} placeholder={t("tickets.search")} value={q} onChange={(e) => (setQ(e.target.value), setPage(0))} />
        </div>
        <select aria-label={t("tickets.col.topic")} className={cn(fieldCls, "w-52 py-2")} value={cat} onChange={(e) => (setCat(e.target.value), setPage(0))}>
          <option value="">{t("tickets.allTopics")}</option>
          {cats
            .filter((c) => c.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.emoji} {c.name}
              </option>
            ))}
        </select>
      </div>
      <Section title={t("tickets.closed")} sub={data ? t("tickets.total", { n: data.total }) : undefined}>
        {!data ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-white/40" /> : <TicketTable rows={data.rows} sel={sel} onPick={onPick} lang={lang} closed />}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm text-white/60">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-30">
              ←
            </button>
            {page + 1} / {data.pages}
            <button type="button" disabled={page + 1 >= data.pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-30">
              →
            </button>
          </div>
        )}
      </Section>
      <p className="text-xs text-white/40">{t("tickets.archiveHint")}</p>
    </>
  )
}

function AutomationTab({ f, set, roles }: { f: Form; set: (p: Partial<TicketSettingsWire>) => void; roles: GuildRole[] }) {
  const { t } = useTranslation()
  const s = f.s
  const tzs = Array.from(new Set([...TZS, Intl.DateTimeFormat().resolvedOptions().timeZone, s.hoursTz]))
  const { premium } = usePremium()
  return (
    <>
      {!premium && <p className="flex flex-wrap items-center gap-2 text-xs text-white/50"><PremiumChip /> {t("tickets.automationFree")}</p>}
      <PremiumGate className="space-y-4">
      <Section title={t("tickets.inactive")}>
        <Toggle checked={s.autoClose} onChange={(autoClose) => set({ autoClose })} label={t("tickets.autoClose")} />
        {s.autoClose && (
          <Row>
            {t("tickets.warnAfter")}
            <Num value={s.warnHours} min={1} max={336} onChange={(warnHours) => set({ warnHours })} label={t("tickets.warnAfter")} />
            {t("tickets.closeAfter")}
            <Num value={s.closeHours} min={2} max={720} onChange={(closeHours) => set({ closeHours })} label={t("tickets.closeAfter")} />
            {t("tickets.hShort")}
          </Row>
        )}
        <p className="text-xs text-white/40">{t("tickets.autoCloseHint")}</p>
        <Row>
          {t("tickets.deleteAfter")}
          <Num value={s.deleteAfterHours} min={0} max={720} onChange={(deleteAfterHours) => set({ deleteAfterHours })} label={t("tickets.deleteAfter")} />
          {t("tickets.hShort")}
        </Row>
        <p className="text-xs text-white/40">{t("tickets.deleteHint")}</p>
      </Section>
      <Section title={t("tickets.nudgeTitle")} sub={t("tickets.nudgeSub")} ours>
        <Toggle checked={s.nudge} onChange={(nudge) => set({ nudge })} label={t("tickets.nudgeOn")} />
        {s.nudge && (
          <Row>
            {t("tickets.after")}
            <Num value={s.nudgeMin} min={5} max={1440} onChange={(nudgeMin) => set({ nudgeMin })} label={t("tickets.after")} />
            {t("tickets.minPing")}
            <Pick value={s.nudgeRoleId} onChange={(nudgeRoleId) => set({ nudgeRoleId })} options={roles.map((r) => ({ id: r.id, name: `@${r.name}` }))} none={t("tickets.topicStaff")} label={t("tickets.minPing")} w="w-52" />
          </Row>
        )}
      </Section>
      <Section title={t("tickets.hoursTitle")} ours>
        <Toggle checked={s.hoursOn} onChange={(hoursOn) => set({ hoursOn })} label={t("tickets.hoursOn")} />
        {s.hoursOn && (
          <Row>
            {t("tickets.from")}
            <input type="time" aria-label={t("tickets.from")} className={cn(fieldCls, "w-28 py-1.5")} value={s.hoursFrom} onChange={(e) => set({ hoursFrom: e.target.value })} />
            {t("tickets.to")}
            <input type="time" aria-label={t("tickets.to")} className={cn(fieldCls, "w-28 py-1.5")} value={s.hoursTo} onChange={(e) => set({ hoursTo: e.target.value })} />
            <select aria-label="tz" className={cn(fieldCls, "w-52 py-1.5")} value={s.hoursTz} onChange={(e) => set({ hoursTz: e.target.value })}>
              {tzs.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </Row>
        )}
      </Section>
      <Section title={t("tickets.prioTitle")} ours>
        <p className="text-xs text-white/45">{t("tickets.prioHint")}</p>
        <Chips ids={s.priorityRoleIds} all={roles} onChange={(priorityRoleIds) => set({ priorityRoleIds })} prefix="@" add={t("tickets.add")} />
      </Section>
      <Section title={t("tickets.snippets")} sub={t("tickets.snippetsSub")} ours>
        {s.snippets.map((x, i) => (
          <div key={i} className="flex items-center gap-2">
            <input aria-label={t("tickets.snippetName")} className={cn(fieldCls, "w-28 py-1.5 font-mono text-amber-200")} value={x.name} maxLength={40} onChange={(e) => set({ snippets: s.snippets.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
            <input aria-label={t("tickets.snippetText")} className={cn(fieldCls, "min-w-0 flex-1 py-1.5")} value={x.text} maxLength={1800} onChange={(e) => set({ snippets: s.snippets.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) })} />
            <button type="button" aria-label={t("tickets.remove")} onClick={() => set({ snippets: s.snippets.filter((_, j) => j !== i) })} className="rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-red-300">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {s.snippets.length < 25 && (
          <button type="button" onClick={() => set({ snippets: [...s.snippets, { name: `reply${s.snippets.length + 1}`, text: "" }] })} className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-white/15 px-3 py-2 text-sm text-white/70">
            <Plus className="h-4 w-4" />
            {t("tickets.addSnippet")}
          </button>
        )}
      </Section>
      </PremiumGate>
    </>
  )
}

function SettingsTab({ f, set, roles, textCh }: { f: Form; set: (p: Partial<TicketSettingsWire>) => void; roles: GuildRole[]; textCh: Channel[] }) {
  const { t } = useTranslation()
  const s = f.s
  return (
    <>
      <Section title={t("tickets.logTitle")}>
        <Pick value={s.logChannelId} onChange={(logChannelId) => set({ logChannelId })} options={textCh.map((c) => ({ id: c.id, name: `# ${c.name}` }))} none={t("tickets.noLog")} label={t("tickets.logTitle")} />
        <p className="text-xs text-white/40">{t("tickets.logHint")}</p>
      </Section>
      <Section title={t("tickets.limits")}>
        <Row>
          {t("tickets.maxOpen")}
          <Num value={s.maxOpen} min={1} max={10} onChange={(maxOpen) => set({ maxOpen })} label={t("tickets.maxOpen")} />
        </Row>
        <Row>
          {t("tickets.cooldown")}
          <Num value={s.cooldownMin} min={0} max={1440} onChange={(cooldownMin) => set({ cooldownMin })} label={t("tickets.cooldown")} />
          {t("tickets.minShort")}
        </Row>
        <Row>
          {t("tickets.blocked")}
          <Pick value={s.blockedRoleId} onChange={(blockedRoleId) => set({ blockedRoleId })} options={roles.map((r) => ({ id: r.id, name: `@${r.name}` }))} none={t("tickets.nobody")} label={t("tickets.blocked")} />
        </Row>
      </Section>
      <Section title={t("tickets.staffWork")}>
        <Toggle checked={s.claimLock} onChange={(claimLock) => set({ claimLock })} label={t("tickets.claimLock")} />
        <Toggle checked={s.memberCard} onChange={(memberCard) => set({ memberCard })} label={t("tickets.memberCard")} />
        <p className="text-xs text-white/40">{t("tickets.memberCardHint")}</p>
      </Section>
      <Section title={t("tickets.afterClose")}>
        <Toggle checked={s.dmTranscript} onChange={(dmTranscript) => set({ dmTranscript })} label={t("tickets.dmTranscript")} />
        <Toggle checked={s.rating} onChange={(rating) => set({ rating })} label={t("tickets.ratingOn")} />
        <p className="text-xs text-white/40">{t("tickets.transcriptHint")}</p>
      </Section>
      <Section title={t("tickets.commands")}>
        <div className="flex flex-wrap gap-1.5">
          {["/ticket close", "/ticket claim", "/ticket transfer", "/ticket add", "/ticket remove", "/ticket rename", "/ticket priority", "/ticket reply"].map((c) => (
            <code key={c} className="rounded-md bg-black/40 px-2 py-0.5 text-xs text-white/80">
              {c}
            </code>
          ))}
        </div>
        <p className="text-xs text-white/40">{t("tickets.commandsHint")}</p>
      </Section>
    </>
  )
}

// ── Discord preview ───────────────────────────────────────

function Preview({
  pv,
  setPv,
  f,
  cat,
  ticket,
  transcript,
  panelChName,
}: {
  pv: Pv
  setPv: (p: Pv) => void
  f: Form
  cat: Cat | null
  ticket: TicketRow | null
  transcript: { ticket: TicketRow; messages: TranscriptMessage[] } | null
  panelChName?: string
}) {
  const { t } = useTranslation()
  const s = f.s
  const btn = (label: string, color = "#4e5058", key?: string) => (
    <span key={key ?? label} className="rounded px-2.5 py-1 text-[13px] font-medium" style={{ background: color, color: "#fff" }}>
      {label}
    </span>
  )
  const live = !cat && ticket && ticket.status !== "closed" ? ticket : null
  const sampleCat = cat ?? f.cats.find((c) => c.id === live?.categoryId) ?? f.cats[0] ?? null
  const answers = cat ? cat.questions.filter(Boolean).map((q) => ({ q, a: "…" })) : (live?.answers ?? sampleCat?.questions.filter(Boolean).map((q) => ({ q, a: "…" })) ?? [])
  const number = live?.number ?? 1
  const user = live?.userTag ?? "nebula_fox"
  const naming = (sampleCat?.naming ?? "ticket-{number}").replaceAll("{number}", String(number).padStart(4, "0")).replaceAll("{username}", user).replaceAll("{user}", user)
  const where = pv === "panel" ? `# ${panelChName ?? "tickets"}` : pv === "ticket" ? `${sampleCat?.mode === "thread" ? "🧵" : "#"} ${naming}` : pv === "card" ? t("tickets.pv.onlyYou") : pv === "rating" ? t("tickets.pv.dms") : "lvl-up.bot/t/…"
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("tickets.pv.title")}</p>
      <div className="flex flex-wrap gap-1.5">
        {(["panel", "ticket", "card", "transcript", "rating"] as Pv[]).map((k) => (
          <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", pv === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
            {t(`tickets.pv.${k}`)}
          </button>
        ))}
      </div>
      {pv === "transcript" ? (
        <TranscriptPreview data={transcript} />
      ) : (
        <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
          <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
            {where}
          </div>
          <div className="flex gap-3">
            <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
                Level UP
                <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                  APP
                </span>
              </div>
              {pv === "panel" && (
                <>
                  <div className="rounded-[4px] p-3" style={{ background: "#2b2d31", borderLeft: `4px solid ${s.panelColor}` }}>
                    <b className="block text-[15px]" style={{ color: "#f2f3f5" }}>
                      {s.panelTitle}
                    </b>
                    <p className="mt-1 whitespace-pre-wrap text-[13px]" style={{ color: "#dbdee1" }}>
                      {s.panelText}
                    </p>
                  </div>
                  {s.panelStyle === "menu" ? (
                    <div className="flex justify-between rounded-[4px] px-3 py-2 text-[14px]" style={{ background: "#1e1f22", color: "#949ba4" }}>
                      Choose a topic… <span>▾</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">{f.cats.length ? f.cats.map((c) => btn(`${c.emoji} ${c.name}`, "#4e5058", c.key)) : <span className="text-[12px]" style={{ color: "#f0b232" }}>{t("tickets.pv.noCats")}</span>}</div>
                  )}
                </>
              )}
              {pv === "ticket" && sampleCat && (
                <>
                  <p className="text-[14px]" style={{ color: "#c9cdfb" }}>
                    @{user} {sampleCat.staffRoleIds.length ? "@team" : ""}
                  </p>
                  <div className="space-y-2 rounded-[4px] p-3 text-[13px]" style={{ background: "#2b2d31", borderLeft: `4px solid ${live?.priority ? "#ffda78" : "#b4a6ff"}`, color: "#dbdee1" }}>
                    <b className="block text-[14px]" style={{ color: "#f2f3f5" }}>
                      {sampleCat.emoji} {sampleCat.name} · #{number}
                      {live?.priority ? " · ⭐ priority" : ""}
                    </b>
                    <p className="whitespace-pre-wrap">{sampleCat.welcome.replaceAll("{user}", `@${user}`).replaceAll("{number}", String(number)).replaceAll("{category}", sampleCat.name).replaceAll("{staff}", "the team")}</p>
                    {answers.map((a, i) => (
                      <div key={i}>
                        <b className="block text-[12px]" style={{ color: "#f2f3f5" }}>
                          {a.q}
                        </b>
                        <span>{a.a}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sampleCat.isApplication ? [btn("✅ Approve", "#248046"), btn("⛔ Deny")] : btn("🙋 Claim")}
                    {s.memberCard && btn("👤 Who is this")}
                    {btn("🔒 Close", "#da373c")}
                  </div>
                  {s.hoursOn && <p className="text-[13px]" style={{ color: "#dbdee1" }}>🌙 We're outside working hours right now — the team replies from {s.hoursFrom} ({s.hoursTz}).</p>}
                </>
              )}
              {pv === "ticket" && !sampleCat && <p className="text-[12px]" style={{ color: "#f0b232" }}>{t("tickets.pv.noCats")}</p>}
              {pv === "card" && (
                <div className="space-y-2 rounded-[4px] p-3 text-[13px]" style={{ background: "#2b2d31", borderLeft: "4px solid #b4a6ff", color: "#dbdee1" }}>
                  <b className="block" style={{ color: "#f2f3f5" }}>
                    Who is {user}
                  </b>
                  <div className="grid grid-cols-3 gap-2 text-[12px]">
                    {[
                      ["Level", "10"],
                      ["Mod points", "4"],
                      ["Tickets", "3"],
                      ["On the server since", "12 days ago"],
                      ["Account created", "41 days ago"],
                      ["Twitch", user],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <span className="block text-[11px] font-semibold" style={{ color: "#949ba4" }}>
                          {k}
                        </span>
                        {v}
                      </div>
                    ))}
                  </div>
                  <p className="text-[12px]">
                    <b>Recent cases</b>
                    <br />
                    `#42` timeout — Spam
                  </p>
                  <p className="text-[12px]">
                    <b>Previous tickets</b>
                    <br />
                    `#198` ❓ Help · ★★★★★
                  </p>
                  <p className="text-[11px]" style={{ color: "#949ba4" }}>
                    👁 Only you can see this
                  </p>
                </div>
              )}
              {pv === "rating" && (
                <>
                  <p className="text-[14px]" style={{ color: "#dbdee1" }}>
                    Your ticket <b>#{number}</b> was closed.{s.rating ? " How did we do?" : ""}
                  </p>
                  {s.rating && <div className="flex flex-wrap gap-1.5">{[1, 2, 3, 4, 5].map((n) => btn("⭐".repeat(n), n === 5 ? "#248046" : "#4e5058", String(n)))}</div>}
                  {s.dmTranscript && <div className="flex flex-wrap gap-1.5">{btn("📄 Transcript")}</div>}
                  {!s.rating && !s.dmTranscript && <p className="text-[12px]" style={{ color: "#f0b232" }}>{t("tickets.pv.noDm")}</p>}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <p className="text-xs leading-relaxed text-white/45">{t(`tickets.pv.hint.${pv}`)}</p>
    </>
  )
}

function TranscriptPreview({ data }: { data: { ticket: TicketRow; messages: TranscriptMessage[] } | null }) {
  const { t } = useTranslation()
  if (!data) return <p className="rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-8 text-center text-sm text-white/50">{t("tickets.pv.pickClosed")}</p>
  const tk = data.ticket
  return (
    <div className="max-h-[560px] space-y-3 overflow-y-auto rounded-2xl bg-[#f7f4ff] p-4 text-[#2a2550]">
      <div className="flex items-center gap-2 border-b border-[#ddd6ff] pb-2">
        <div className="min-w-0 flex-1">
          <b className="block text-base">
            #{tk.number} · {tk.categoryEmoji} {tk.categoryName}
          </b>
          <span className="block truncate text-xs text-[#6b63a8]">
            @{tk.userTag}
            {tk.claimedTag ? ` · ${tk.claimedTag}` : ""}
            {tk.closeReason ? ` · ${tk.closeReason}` : ""}
          </span>
        </div>
        {tk.rating ? <span className="shrink-0 rounded-md bg-amber-200 px-1.5 py-0.5 text-xs font-bold text-amber-900">{"★".repeat(tk.rating)}</span> : null}
      </div>
      {data.messages.length === 0 && <p className="text-xs text-[#6b63a8]">{t("tickets.pv.empty")}</p>}
      {data.messages.slice(0, 60).map((m, i) => (
        <div key={i} className="flex gap-2.5">
          {m.authorAvatar ? <img src={m.authorAvatar} alt="" className="h-8 w-8 shrink-0 rounded-full" /> : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#b4a6ff] text-[11px] font-bold text-white">{m.authorName.slice(0, 2)}</span>}
          <div className="min-w-0">
            <b className="text-[13px]">{m.authorName}</b> {m.isStaff && <span className="rounded bg-[#e8a63e] px-1 text-[9px] font-bold uppercase text-white">team</span>}
            <small className="ml-1 text-[11px] text-[#8a84b8]">{new Date(m.createdAt).toLocaleString()}</small>
            {m.content && <p className="whitespace-pre-wrap break-words text-[13px]">{m.content}</p>}
            {m.embeds.map((e, j) => (
              <div key={j} className="mt-1 rounded border-l-4 border-[#b4a6ff] bg-white/70 px-2 py-1 text-[12px]">
                {e.title && <b className="block">{e.title}</b>}
                {e.description && <p className="whitespace-pre-wrap">{e.description}</p>}
              </div>
            ))}
            {m.attachments.map((a, j) =>
              a.contentType?.startsWith("image/") ? (
                <img key={j} src={a.url} alt={a.name} className="mt-1 max-h-40 rounded" />
              ) : (
                <a key={j} href={a.url} target="_blank" rel="noreferrer" className="mt-1 block text-[12px] text-[#4b3fc0] underline">
                  📎 {a.name}
                </a>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
