import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Check, Gift, ImagePlus, Loader2, Play, Plus, Search, Trash2, Undo2, Wand2, X } from "lucide-react"

import {
  ApiError,
  cancelGiveaway,
  createGiveaway,
  deleteGiveawayTemplate,
  editGiveaway,
  endGiveaway,
  getChannels,
  getGiveawayEntries,
  getGiveawayList,
  getGiveawayOverview,
  getGiveawaySettings,
  getGiveawayTemplates,
  getGuildRoles,
  rerollGiveaway,
  runGiveawayTemplate,
  saveGiveawaySettings,
  saveGiveawayTemplate,
  uploadFile,
  type Channel,
  type GiveawayDraftWire,
  type GiveawayOverview,
  type GiveawayRow,
  type GiveawaySettingsWire,
  type GiveawayTemplateWire,
  type GuildRole,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, PremiumGate, usePremiumModal } from "@/components/premium"
import { BOT_AVATAR } from "@/lib/bot-avatar"

type Tab = "active" | "create" | "templates" | "history" | "settings"
type Pv = "post" | "enter" | "winners" | "dm"
type TplMeta = Omit<GiveawayTemplateWire, "draft" | "lastRunAt" | "id"> & { id: string | null; codesTotal: number }
type Entries = { id: string; total: number; rows: { userId: string; userTag: string; tickets: number }[] }
type Say = (ok: boolean, text: string) => void
type T = (k: string, o?: Record<string, unknown>) => string

const TABS: Tab[] = ["active", "create", "templates", "history", "settings"]
const DURATIONS = [30, 60, 180, 360, 720, 1440, 2880, 4320, 10080, 20160, 43200]
const TZS = [
  "UTC",
  "Europe/Kyiv",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Madrid",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Asia/Tokyo",
]
const STATUS_COLOR: Record<GiveawayRow["status"], string> = { live: "#8ddac5", scheduled: "#b4a6ff", ended: "#9a96c4", cancelled: "#ff9a8a" }
const VARS = ["{prize}", "{server}", "{host}", "{claim}"]
const DEFAULT_DM = "🎉 You won **{prize}** on **{server}**!{claim}"
const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")

function emptyDraft(color: string): GiveawayDraftWire {
  return {
    prize: "",
    description: "",
    imageUrl: null,
    color,
    winnerCount: 1,
    durationMin: 1440,
    channelId: null,
    pingRoleId: null,
    req: { roleId: null, level: 0, msgs7: 0, watchMin: 0, accountDays: 0, joinedBefore: false, clean: false, linked: false },
    bonus: [],
    levelBonus: false,
    claim: false,
    claimHours: 24,
    codes: [],
    endWithStream: false,
  }
}
const emptyTpl = (): TplMeta => ({
  id: null,
  name: "",
  trigger: "manual",
  weekday: 0,
  time: "18:00",
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  goalName: null,
  active: true,
  codesTotal: 0,
})

/** Local "YYYY-MM-DDTHH:mm" for datetime-local inputs. */
function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
/** ISO time `min` minutes from now. */
function fromNow(min: number): string {
  return new Date(Date.now() + min * 60_000).toISOString()
}
function rel(iso: string | null, lang: string): string {
  if (!iso) return "—"
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" })
  const a = Math.abs(s)
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute")
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour")
  return rtf.format(Math.round(s / 86400), "day")
}
function durLabel(min: number, t: T): string {
  if (min % 10080 === 0) return t("giveaways.dur.w", { count: min / 10080 })
  if (min % 1440 === 0) return t("giveaways.dur.d", { count: min / 1440 })
  if (min % 60 === 0) return t("giveaways.dur.h", { count: min / 60 })
  return t("giveaways.dur.m", { count: min })
}
/** Bot-language requirement lines (what the post in Discord says). */
function reqLines(d: Pick<GiveawayDraftWire, "req">, roleName: (id: string) => string): string[] {
  const r = d.req
  return [
    r.roleId && `role @${roleName(r.roleId)}`,
    r.level > 0 && `level ${r.level}+`,
    r.msgs7 > 0 && `${r.msgs7} messages in 7 days`,
    r.watchMin > 0 && `${r.watchMin} min of streams watched (30 days)`,
    r.accountDays > 0 && `account ${r.accountDays}+ days old`,
    r.joinedBefore && "on the server before the start",
    r.clean && "no punishments in 30 days",
    r.linked && "linked Twitch account",
  ].filter(Boolean) as string[]
}
/** Short dashboard summary for tables. */
function shortReq(d: Pick<GiveawayDraftWire, "req">, t: T): string {
  const r = d.req
  const parts = [
    r.level > 0 && t("giveaways.short.level", { n: r.level }),
    r.watchMin > 0 && t("giveaways.short.watch", { n: r.watchMin }),
    r.accountDays > 0 && t("giveaways.short.account", { n: r.accountDays }),
    r.roleId && t("giveaways.short.role"),
    r.msgs7 > 0 && t("giveaways.short.msgs", { n: r.msgs7 }),
  ].filter(Boolean)
  return parts.length ? parts.join(" · ") : t("giveaways.short.anyone")
}

export function GiveawaysPage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }
  return <GiveawaysEditor key={guildId} guildId={guildId} />
}

function GiveawaysEditor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [s, setS] = useState<GiveawaySettingsWire | null>(null)
  const [base, setBase] = useState<GiveawaySettingsWire | null>(null)
  const [goals, setGoals] = useState<string[]>([])
  const [ov, setOv] = useState<GiveawayOverview | null>(null)
  const [tpls, setTpls] = useState<GiveawayTemplateWire[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("active")
  const [pv, setPv] = useState<Pv>("post")
  const [sel, setSel] = useState<GiveawayRow | null>(null)
  const [draft, setDraft] = useState<GiveawayDraftWire | null>(null)
  const [codesText, setCodesText] = useState("")
  const [tpl, setTpl] = useState<TplMeta | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([
      getGiveawaySettings(guildId),
      getGiveawayOverview(guildId),
      getGiveawayTemplates(guildId),
      getChannels(guildId).catch(() => [] as Channel[]),
      getGuildRoles(guildId).catch(() => [] as GuildRole[]),
    ])
      .then(([st, o, tp, ch, r]) => {
        if (!alive) return
        setS(st.settings)
        setBase(st.settings)
        setGoals(st.goals)
        setOv(o)
        setTpls(tp)
        setChannels(ch)
        setRoles(r.filter((x) => x.id !== guildId))
        setDraft(emptyDraft(st.settings.defaultColor))
        setSel(o.running[0] ?? null)
      })
      .catch(
        (e) =>
          alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : e instanceof Error ? e.message : t("giveaways.loadError")),
      )
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  const say: Say = (ok, text) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 6000)
  }

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!s || !base || !ov || !draft) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const dirty = !same(s, base)
  const set = (p: Partial<GiveawaySettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? "role"

  async function refresh(keepSel?: string) {
    const o = await getGiveawayOverview(guildId).catch(() => null)
    if (!o) return
    setOv(o)
    if (keepSel) setSel([...o.running, ...o.recent].find((g) => g.id === keepSel) ?? null)
  }

  async function act(key: string, fn: () => Promise<GiveawayRow>, okText: string) {
    if (busy) return
    setBusy(key)
    try {
      const g = await fn()
      say(true, okText)
      await refresh(g.id)
      setSel((x) => (x?.id === g.id ? x : g))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function saveSettings() {
    if (busy) return
    setBusy("save")
    try {
      const patch: Partial<GiveawaySettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof GiveawaySettingsWire)[]) if (!same(s![k], base![k])) (patch as Record<string, unknown>)[k] = s![k]
      const next = await saveGiveawaySettings(guildId, patch)
      setS(next)
      setBase(next)
      say(true, t("giveaways.saved"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  const fullDraft = (): GiveawayDraftWire => ({
    ...draft!,
    codes: codesText
      .split("\n")
      .map((c) => c.trim())
      .filter(Boolean),
  })

  async function startDraft(mode: "now" | "schedule", startsAt: string) {
    if (busy) return
    if (dirty) return say(false, t("giveaways.saveFirst"))
    if (!s!.enabled) return say(false, t("giveaways.err.off"))
    if (!draft!.prize.trim()) return say(false, t("giveaways.err.prize"))
    if (!draft!.channelId) return say(false, t("giveaways.err.channel"))
    if (mode === "schedule" && (!startsAt || new Date(startsAt).getTime() < Date.now())) return say(false, t("giveaways.err.when"))
    setBusy("start")
    try {
      const g = await createGiveaway(guildId, fullDraft(), mode, mode === "schedule" ? new Date(startsAt).toISOString() : undefined)
      say(true, mode === "now" ? t("giveaways.started", { n: g.number }) : t("giveaways.scheduled", { n: g.number }))
      setDraft(emptyDraft(s!.defaultColor))
      setCodesText("")
      await refresh(g.id)
      setSel(g)
      setTab("active")
      setPv("post")
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function saveTpl() {
    if (busy || !tpl) return
    if (!draft!.prize.trim()) return say(false, t("giveaways.err.prize"))
    if (!draft!.channelId) return say(false, t("giveaways.err.channel"))
    if (tpl.trigger === "goal" && !tpl.goalName) return say(false, t("giveaways.err.goal"))
    setBusy("tpl")
    try {
      const { id, codesTotal: _c, ...meta } = tpl // eslint-disable-line @typescript-eslint/no-unused-vars
      const saved = await saveGiveawayTemplate(guildId, id, { ...meta, name: meta.name.trim() || draft!.prize.slice(0, 80), draft: fullDraft() })
      setTpls(await getGiveawayTemplates(guildId))
      setTpl(null)
      setDraft(emptyDraft(s!.defaultColor))
      setCodesText("")
      setTab("templates")
      say(true, t("giveaways.tplSaved", { name: saved.name }))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  function editTpl(x: GiveawayTemplateWire) {
    const { codesTotal, ...d } = x.draft
    setDraft({ ...d, codes: [] })
    setCodesText("")
    setTpl({ id: x.id, name: x.name, trigger: x.trigger, weekday: x.weekday, time: x.time, tz: x.tz, goalName: x.goalName, active: x.active, codesTotal: codesTotal ?? 0 })
    setTab("create")
    setPv("post")
  }

  const firstTpl = tab === "templates" ? tpls[0] : undefined
  const preview: { g: PvGiveaway; row: GiveawayRow | null } = firstTpl
    ? { g: { ...firstTpl.draft, number: 0, status: "live", endsAt: fromNow(firstTpl.draft.durationMin), hostTag: "Level UP", entrants: 0, winners: [] }, row: null }
    : tab === "create"
      ? { g: { ...fullDraft(), number: 0, status: "live", endsAt: fromNow(draft.durationMin), hostTag: "you", entrants: 0, winners: [] }, row: null }
      : sel
        ? { g: { ...sel, entrants: sel.entrants ?? sel.drawProof?.entrants ?? 0 }, row: sel }
        : {
            g: { ...fullDraft(), prize: draft.prize || "Custom Twitch overlay pack", number: 1, status: "live", endsAt: fromNow(1440), hostTag: "you", entrants: 0, winners: [] },
            row: null,
          }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Gift className="h-7 w-7 text-violet-400" />
            {t("giveaways.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("giveaways.sub")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Seg
            value={s.enabled ? "on" : "off"}
            options={[
              { v: "off", label: t("giveaways.off") },
              { v: "on", label: t("giveaways.on") },
            ]}
            onChange={(v) => set({ enabled: v === "on" })}
          />
          <span className="max-w-[300px] text-right text-[11px] text-white/40">{s.enabled ? t("giveaways.onHint") : t("giveaways.offHint")}</span>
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
              if (k === "active") {
                setSel(ov.running[0] ?? ov.recent[0] ?? null)
                setPv(ov.running.length ? "post" : "winners")
              } else if (k === "history") {
                setSel(null)
                setPv("winners")
              } else if (k === "settings") setPv("dm")
              else setPv("post")
            }}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {t(`giveaways.tab.${k}`)}
            {k === "active" && ov.running.length > 0 && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tab === k ? "bg-black/20 text-black/75" : "bg-violet-400/20 text-violet-200")}>
                {ov.running.length}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {!s.enabled && tab !== "history" && (
            <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">{t("giveaways.offBanner")}</p>
          )}
          {tab === "active" && (
            <ActiveTab
              guildId={guildId}
              ov={ov}
              sel={sel}
              onPick={(g) => {
                setSel(g)
                setPv(g.status === "ended" || g.status === "cancelled" ? "winners" : "post")
              }}
              lang={lang}
              busy={busy}
              act={act}
            />
          )}
          {tab === "create" && (
            <CreateTab
              d={draft}
              setD={(p) => setDraft((x) => (x ? { ...x, ...p } : x))}
              codesText={codesText}
              setCodesText={setCodesText}
              tpl={tpl}
              setTpl={setTpl}
              goals={goals}
              textCh={textCh}
              roles={roles}
              busy={busy}
              say={say}
              onStart={(m, at) => void startDraft(m, at)}
              onSaveTpl={() => void saveTpl()}
              onReset={() => {
                setDraft(emptyDraft(s.defaultColor))
                setCodesText("")
                setTpl(null)
              }}
            />
          )}
          {tab === "templates" && (
            <TemplatesTab
              tpls={tpls}
              busy={busy}
              onNew={() => {
                setDraft(emptyDraft(s.defaultColor))
                setCodesText("")
                setTpl(emptyTpl())
                setTab("create")
                setPv("post")
              }}
              onEdit={editTpl}
              onRun={(x) =>
                void act(
                  `run-${x.id}`,
                  async () => {
                    const g = await runGiveawayTemplate(guildId, x.id)
                    setTab("active")
                    return g
                  },
                  t("giveaways.tplRun", { name: x.name }),
                )
              }
              onDelete={async (x) => {
                try {
                  await deleteGiveawayTemplate(guildId, x.id)
                  setTpls((l) => l.filter((y) => y.id !== x.id))
                  say(true, t("giveaways.tplDeleted"))
                } catch (e) {
                  say(false, errText(e))
                }
              }}
            />
          )}
          {tab === "history" && (
            <HistoryTab
              guildId={guildId}
              sel={sel}
              onPick={(g) => {
                setSel(g)
                setPv("winners")
              }}
              lang={lang}
              busy={busy}
              act={act}
            />
          )}
          {tab === "settings" && <SettingsTab s={s} set={set} roles={roles} textCh={textCh} />}
        </div>
        <aside className="lc-msg-preview min-w-0 space-y-2">
          <Preview
            pv={pv}
            setPv={setPv}
            g={preview.g}
            s={s}
            channelName={textCh.find((c) => c.id === preview.g.channelId)?.name}
            roleName={roleName}
            isSample={!preview.row && tab !== "create"}
          />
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
              <span className="min-w-0">{flash ? flash.text : t("giveaways.dirty")}</span>
            </span>
            {dirty && (
              <>
                <button
                  type="button"
                  onClick={() => setS(base)}
                  disabled={!!busy}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
                >
                  <Undo2 className="h-4 w-4" />
                  {t("giveaways.undo")}
                </button>
                <button
                  type="button"
                  onClick={() => void saveSettings()}
                  disabled={!!busy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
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

// ── shared bits ───────────────────────────────────────────

function Section({ title, sub, ours, children }: { title: string; sub?: string; ours?: boolean; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-white">
        {title}
        {ours && <span className="rounded-md bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black/80">{t("giveaways.ours")}</span>}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

function Seg<V extends string | number>({ value, options, onChange }: { value: V; options: { v: V; label: ReactNode }[]; onChange: (v: V) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={String(o.v)}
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
      className={cn(fieldCls, "w-20 py-1.5")}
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

function Status({ s }: { s: GiveawayRow["status"] }) {
  const { t } = useTranslation()
  const c = STATUS_COLOR[s]
  return (
    <span className="inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold" style={{ color: c, background: `${c}22` }}>
      {t(`giveaways.status.${s}`)}
    </span>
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

function GiveawayTable({ rows, sel, onPick, lang, empty }: { rows: GiveawayRow[]; sel: GiveawayRow | null; onPick: (g: GiveawayRow) => void; lang: string; empty: string }) {
  const { t } = useTranslation()
  if (!rows.length) return <p className="py-6 text-center text-sm text-white/45">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed text-left text-sm">
        <colgroup>
          <col className="w-14" />
          <col />
          <col className="w-28" />
          <col className="w-24" />
          <col className="w-36" />
        </colgroup>
        <thead className="text-[11px] uppercase tracking-wider text-white/40">
          <tr>
            <th className="px-2 py-1.5">#</th>
            <th className="px-2 py-1.5">{t("giveaways.col.prize")}</th>
            <th className="px-2 py-1.5">{t("giveaways.col.status")}</th>
            <th className="px-2 py-1.5">{t("giveaways.col.entrants")}</th>
            <th className="px-2 py-1.5">{t("giveaways.col.end")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => {
            const over = g.status === "ended" || g.status === "cancelled"
            const n = g.entrants ?? g.drawProof?.entrants
            return (
              <tr key={g.id} onClick={() => onPick(g)} className={cn("cursor-pointer border-t border-white/5 hover:bg-white/[0.04]", sel?.id === g.id && "bg-violet-500/10")}>
                <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-white/50">#{g.number}</td>
                <td className="px-2 py-2">
                  <b className="block truncate font-semibold text-white">{g.prize}</b>
                  <span className="block truncate text-[11px] text-white/40">
                    {over
                      ? t("giveaways.wonBy", {
                          names:
                            g.winners
                              .filter((w) => !w.replaced)
                              .map((w) => w.tag)
                              .join(", ") || "—",
                        })
                      : `${t("giveaways.winnersN", { count: g.winnerCount })} · ${shortReq(g, t)}`}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <Status s={g.status} />
                </td>
                <td className="whitespace-nowrap px-2 py-2 font-semibold tabular-nums text-white">{n ?? "—"}</td>
                <td className="truncate whitespace-nowrap px-2 py-2 text-xs text-white/55">
                  {g.status === "scheduled"
                    ? t("giveaways.startsIn", { when: rel(g.startsAt, lang) })
                    : over
                      ? rel(g.endedAt, lang)
                      : g.endWithStream
                        ? t("giveaways.withStream")
                        : rel(g.endsAt, lang)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Actions for the selected giveaway (used on Active and History). */
function Actions({
  guildId,
  g,
  busy,
  act,
}: {
  guildId: string
  g: GiveawayRow
  busy: string | null
  act: (key: string, fn: () => Promise<GiveawayRow>, okText: string) => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const [mode, setMode] = useState<"none" | "edit" | "entries" | "cancel">("none")
  const [edit, setEdit] = useState(() => ({
    prize: g.prize,
    winnerCount: g.winnerCount,
    when: toLocalInput((g.status === "scheduled" ? g.startsAt : g.endsAt) ? new Date((g.status === "scheduled" ? g.startsAt : g.endsAt)!) : new Date(fromNow(60))),
  }))
  const [entries, setEntries] = useState<Entries | null>(null)
  const running = g.status === "live" || g.status === "scheduled"
  const current = g.winners.filter((w) => !w.replaced)

  async function openEntries() {
    setMode("entries")
    if (entries?.id === g.id) return
    try {
      const e = await getGiveawayEntries(guildId, g.id)
      setEntries({ id: g.id, ...e })
    } catch {
      setEntries({ id: g.id, total: 0, rows: [] })
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-white/5 bg-black/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="mr-1 text-sm text-white">
          #{g.number} · {g.prize}
        </b>
        {running && (
          <Btn
            tone="go"
            busy={busy === `end-${g.id}`}
            onClick={() =>
              void act(`end-${g.id}`, () => endGiveaway(guildId, g.id), g.status === "scheduled" ? t("giveaways.started", { n: g.number }) : t("giveaways.ended", { n: g.number }))
            }
          >
            {g.status === "scheduled" ? <Play className="h-3.5 w-3.5" /> : "■"} {g.status === "scheduled" ? t("giveaways.startNow") : t("giveaways.endNow")}
          </Btn>
        )}
        {running && <Btn onClick={() => setMode(mode === "edit" ? "none" : "edit")}>✏️ {t("giveaways.edit")}</Btn>}
        {g.status !== "scheduled" && <Btn onClick={() => void (mode === "entries" ? setMode("none") : openEntries())}>👥 {t("giveaways.entries")}</Btn>}
        {g.status === "ended" && (
          <Btn busy={busy === `rr-${g.id}`} onClick={() => void act(`rr-${g.id}`, () => rerollGiveaway(guildId, g.id), t("giveaways.rerolled"))}>
            🎲 {g.claim ? t("giveaways.rerollUnclaimed") : t("giveaways.rerollAll")}
          </Btn>
        )}
        {running && (
          <Btn tone="danger" onClick={() => setMode(mode === "cancel" ? "none" : "cancel")}>
            🗑 {t("giveaways.cancel")}
          </Btn>
        )}
      </div>

      {mode === "cancel" && running && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-400/20 bg-red-500/5 p-2.5 text-sm text-red-100">
          {t("giveaways.cancelAsk")}
          <Btn
            tone="danger"
            busy={busy === `cancel-${g.id}`}
            onClick={() => void act(`cancel-${g.id}`, () => cancelGiveaway(guildId, g.id), t("giveaways.cancelled", { n: g.number })).then(() => setMode("none"))}
          >
            {t("giveaways.cancelYes")}
          </Btn>
          <Btn onClick={() => setMode("none")}>{t("giveaways.keep")}</Btn>
        </div>
      )}

      {mode === "edit" && running && (
        <div className="space-y-2">
          <input
            className={cn(fieldCls, "w-full")}
            aria-label={t("giveaways.f.prize")}
            value={edit.prize}
            maxLength={200}
            onChange={(e) => setEdit({ ...edit, prize: e.target.value })}
          />
          <Row>
            {t("giveaways.f.winners")}
            <Num value={edit.winnerCount} min={1} max={20} label={t("giveaways.f.winners")} onChange={(v) => setEdit({ ...edit, winnerCount: v })} />
            {g.status === "scheduled" ? t("giveaways.f.startsAt") : t("giveaways.f.endsAt")}
            {!(g.status === "live" && g.endWithStream) && (
              <input type="datetime-local" className={cn(fieldCls, "py-1.5")} value={edit.when} onChange={(e) => setEdit({ ...edit, when: e.target.value })} />
            )}
          </Row>
          <Btn
            tone="go"
            busy={busy === `edit-${g.id}`}
            onClick={() =>
              void act(
                `edit-${g.id}`,
                () =>
                  editGiveaway(guildId, g.id, {
                    prize: edit.prize,
                    winnerCount: edit.winnerCount,
                    ...(g.status === "scheduled" ? { startsAt: new Date(edit.when).toISOString() } : g.endWithStream ? {} : { endsAt: new Date(edit.when).toISOString() }),
                  }),
                t("giveaways.editSaved"),
              ).then(() => setMode("none"))
            }
          >
            {t("giveaways.saveChanges")}
          </Btn>
        </div>
      )}

      {g.status === "ended" && current.length > 0 && (
        <div className="space-y-1.5">
          {current.map((w) => (
            <div key={w.userId} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-white">🏆 {w.tag}</span>
              {g.claim &&
                (w.claimed ? (
                  <span className="text-xs text-emerald-300">✓ {t("giveaways.claimed")}</span>
                ) : (
                  <span className="text-xs text-amber-200">⏳ {t("giveaways.claimBy", { when: rel(w.deadline, i18n.language) })}</span>
                ))}
              {w.hasCode && <span className="text-xs text-white/45">🎁 {t("giveaways.codeSent")}</span>}
              <button
                type="button"
                className="ml-auto text-xs text-white/50 underline-offset-2 hover:text-white hover:underline"
                disabled={!!busy}
                onClick={() => void act(`rr-${g.id}`, () => rerollGiveaway(guildId, g.id, w.userId), t("giveaways.rerolled"))}
              >
                🎲 {t("giveaways.rerollOne")}
              </button>
            </div>
          ))}
          {g.codesTotal > 0 && <p className="text-xs text-white/45">{t("giveaways.codesLeft", { left: g.codesLeft, total: g.codesTotal })}</p>}
        </div>
      )}
      {g.status === "ended" && g.drawProof && (
        <p className="text-[11px] text-white/40">
          {t("giveaways.proofLine", { entrants: g.drawProof.entrants, tickets: g.drawProof.tickets, hash: g.drawProof.listHash.slice(0, 12) })}
        </p>
      )}

      {mode === "entries" && (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-white/5">
          {!entries || entries.id !== g.id ? (
            <Loader2 className="m-3 h-4 w-4 animate-spin text-white/40" />
          ) : entries.rows.length === 0 ? (
            <p className="p-3 text-sm text-white/45">{t("giveaways.noEntries")}</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {entries.rows.map((e) => (
                  <tr key={e.userId} className="border-t border-white/5 first:border-t-0">
                    <td className="truncate px-3 py-1.5 text-white/85">@{e.userTag}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right text-xs text-white/50">{t("giveaways.ticketsN", { count: e.tickets })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {entries && entries.id === g.id && entries.total > entries.rows.length && (
            <p className="px-3 py-1.5 text-xs text-white/40">{t("giveaways.moreEntries", { n: entries.total - entries.rows.length })}</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── tabs ──────────────────────────────────────────────────

function ActiveTab({
  guildId,
  ov,
  sel,
  onPick,
  lang,
  busy,
  act,
}: {
  guildId: string
  ov: GiveawayOverview
  sel: GiveawayRow | null
  onPick: (g: GiveawayRow) => void
  lang: string
  busy: string | null
  act: (key: string, fn: () => Promise<GiveawayRow>, okText: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const st = ov.stats
  const kpis = [
    { n: String(st.live), l: t("giveaways.kpi.live"), s: t("giveaways.kpi.scheduled", { count: st.scheduled }) },
    { n: String(st.entrantsNow), l: t("giveaways.kpi.entrants"), s: t("giveaways.kpi.entrantsSub") },
    { n: String(st.last30), l: t("giveaways.kpi.last30"), s: t("giveaways.kpi.fromStreams", { count: st.fromStreams }) },
    {
      n: st.claimedPct === null ? String(st.winners) : `${st.claimedPct}%`,
      l: st.claimedPct === null ? t("giveaways.kpi.winners") : t("giveaways.kpi.claimed"),
      s: st.claimedPct === null ? t("giveaways.kpi.days30") : t("giveaways.kpi.winnersSub", { count: st.winners }),
    },
  ]
  const selRunning = sel && ov.running.some((g) => g.id === sel.id)
  const selRecent = sel && ov.recent.some((g) => g.id === sel.id)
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
      <Section title={t("giveaways.running")} sub={t("giveaways.runningSub")}>
        <GiveawayTable rows={ov.running} sel={sel} onPick={onPick} lang={lang} empty={t("giveaways.noRunning")} />
        {selRunning && sel && <Actions key={sel.id} guildId={guildId} g={sel} busy={busy} act={act} />}
      </Section>
      <Section title={t("giveaways.recent")} sub={t("giveaways.days30")}>
        <GiveawayTable rows={ov.recent} sel={sel} onPick={onPick} lang={lang} empty={t("giveaways.noRecent")} />
        {selRecent && sel && <Actions key={sel.id} guildId={guildId} g={sel} busy={busy} act={act} />}
      </Section>
    </>
  )
}

function CreateTab({
  d,
  setD,
  codesText,
  setCodesText,
  tpl,
  setTpl,
  goals,
  textCh,
  roles,
  busy,
  say,
  onStart,
  onSaveTpl,
  onReset,
}: {
  d: GiveawayDraftWire
  setD: (p: Partial<GiveawayDraftWire>) => void
  codesText: string
  setCodesText: (v: string) => void
  tpl: TplMeta | null
  setTpl: (v: TplMeta | null) => void
  goals: string[]
  textCh: Channel[]
  roles: GuildRole[]
  busy: string | null
  say: Say
  onStart: (mode: "now" | "schedule", at: string) => void
  onSaveTpl: () => void
  onReset: () => void
}) {
  const { t } = useTranslation()
  const { premium } = usePremium()
  const openPremium = usePremiumModal()
  const [mode, setMode] = useState<"now" | "schedule">("now")
  const [at, setAt] = useState("")
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const r = d.req
  const setReq = (p: Partial<GiveawayDraftWire["req"]>) => setD({ req: { ...r, ...p } })
  const roleOpts = roles.map((x) => ({ id: x.id, name: `@${x.name}` }))
  const durs = DURATIONS.includes(d.durationMin) ? DURATIONS : [...DURATIONS, d.durationMin].sort((a, b) => a - b)
  const codeCount = codesText.split("\n").filter((c) => c.trim()).length

  async function upload(f: File) {
    setUploading(true)
    try {
      const { url } = await uploadFile(f, "giveaway")
      setD({ imageUrl: url })
    } catch (e) {
      say(false, errText(e))
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      {!premium && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-white/50">
          <PremiumChip /> {t("giveaways.freeLine")}
        </p>
      )}
      {tpl && (
        <Section title={tpl.id ? t("giveaways.tplEditing") : t("giveaways.tplNew")} sub={t("giveaways.tplSub")}>
          <Row>
            {t("giveaways.f.tplName")}
            <input
              className={cn(fieldCls, "w-64 py-1.5")}
              value={tpl.name}
              maxLength={80}
              placeholder={d.prize || t("giveaways.f.tplNamePh")}
              onChange={(e) => setTpl({ ...tpl, name: e.target.value })}
            />
          </Row>
          <Seg
            value={tpl.trigger}
            options={(["manual", "weekly", "stream", "goal"] as const).map((v) => ({ v, label: t(`giveaways.trigger.${v}`) }))}
            onChange={(v) => (v !== "manual" && !premium ? openPremium() : setTpl({ ...tpl, trigger: v }))}
          />
          {tpl.trigger === "weekly" && (
            <Row>
              {t("giveaways.f.every")}
              <select
                className={cn(fieldCls, "py-1.5")}
                value={tpl.weekday}
                aria-label={t("giveaways.f.every")}
                onChange={(e) => setTpl({ ...tpl, weekday: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 0].map((n) => (
                  <option key={n} value={n}>
                    {t(`giveaways.weekday.${n}`)}
                  </option>
                ))}
              </select>
              {t("giveaways.f.at")}
              <input type="time" className={cn(fieldCls, "py-1.5")} value={tpl.time} onChange={(e) => setTpl({ ...tpl, time: e.target.value || "18:00" })} />
              <select className={cn(fieldCls, "py-1.5")} value={tpl.tz} aria-label="Time zone" onChange={(e) => setTpl({ ...tpl, tz: e.target.value })}>
                {(TZS.includes(tpl.tz) ? TZS : [tpl.tz, ...TZS]).map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </Row>
          )}
          {tpl.trigger === "stream" && <p className="text-xs text-white/45">{t("giveaways.trigger.streamHint")}</p>}
          {tpl.trigger === "goal" &&
            (goals.length ? (
              <Row>
                {t("giveaways.f.goal")}
                <Pick
                  value={tpl.goalName}
                  onChange={(v) => setTpl({ ...tpl, goalName: v })}
                  options={goals.map((g) => ({ id: g, name: g }))}
                  none={t("giveaways.f.pickGoal")}
                  label={t("giveaways.f.goal")}
                />
              </Row>
            ) : (
              <p className="text-xs text-amber-200/80">{t("giveaways.noGoals")}</p>
            ))}
          {tpl.trigger === "manual" && <p className="text-xs text-white/45">{t("giveaways.trigger.manualHint")}</p>}
          <Toggle checked={tpl.active} onChange={(v) => setTpl({ ...tpl, active: v })} label={t("giveaways.f.tplActive")} />
        </Section>
      )}

      <Section title={t("giveaways.sec.prize")}>
        <label className="block space-y-1">
          <span className="text-xs text-white/50">{t("giveaways.f.prize")}</span>
          <input className={cn(fieldCls, "w-full")} value={d.prize} maxLength={200} placeholder="Custom Twitch overlay pack 🎨" onChange={(e) => setD({ prize: e.target.value })} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-white/50">{t("giveaways.f.description")}</span>
          <textarea className={cn(fieldCls, "min-h-[64px] w-full")} value={d.description} maxLength={1000} onChange={(e) => setD({ description: e.target.value })} />
        </label>
        <Row>
          {t("giveaways.f.winners")}
          <Num value={d.winnerCount} min={1} max={20} label={t("giveaways.f.winners")} onChange={(v) => setD({ winnerCount: v })} />
          {t("giveaways.f.duration")}
          <select className={cn(fieldCls, "py-1.5")} value={d.durationMin} aria-label={t("giveaways.f.duration")} onChange={(e) => setD({ durationMin: Number(e.target.value) })}>
            {durs.map((m) => (
              <option key={m} value={m}>
                {durLabel(m, t)}
              </option>
            ))}
          </select>
        </Row>
        <Row>
          {t("giveaways.f.channel")}
          <Pick
            value={d.channelId}
            onChange={(v) => setD({ channelId: v })}
            options={textCh.map((c) => ({ id: c.id, name: `# ${c.name}` }))}
            none={t("giveaways.f.pickChannel")}
            label={t("giveaways.f.channel")}
          />
          {t("giveaways.f.ping")}
          <Pick value={d.pingRoleId} onChange={(v) => setD({ pingRoleId: v })} options={roleOpts} none={t("giveaways.f.noPing")} label={t("giveaways.f.ping")} w="w-48" />
        </Row>
        <Row>
          {t("giveaways.f.image")}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
          />
          <Btn busy={uploading} onClick={() => fileRef.current?.click()}>
            <ImagePlus className="h-3.5 w-3.5" /> {d.imageUrl ? t("giveaways.f.replaceImage") : t("giveaways.f.upload")}
          </Btn>
          {d.imageUrl && (
            <button type="button" className="text-xs text-white/50 hover:text-white" onClick={() => setD({ imageUrl: null })}>
              {t("giveaways.f.removeImage")}
            </button>
          )}
          {t("giveaways.f.color")}
          <input
            type="color"
            aria-label={t("giveaways.f.color")}
            className="h-8 w-10 cursor-pointer rounded border border-white/10 bg-transparent"
            value={d.color}
            onChange={(e) => setD({ color: e.target.value })}
          />
        </Row>
      </Section>

      <Section title={t("giveaways.sec.who")} sub={t("giveaways.sec.whoSub")}>
        <Row>
          {t("giveaways.f.role")}
          <Pick value={r.roleId} onChange={(v) => setReq({ roleId: v })} options={roleOpts} none={t("giveaways.f.anyone")} label={t("giveaways.f.role")} />
        </Row>
        <Row>
          {t("giveaways.f.level")}
          <Num value={r.level} min={0} max={500} label={t("giveaways.f.level")} onChange={(v) => setReq({ level: v })} />
          {t("giveaways.f.msgs7")}
          <Num value={r.msgs7} min={0} max={10000} label={t("giveaways.f.msgs7")} onChange={(v) => setReq({ msgs7: v })} />
        </Row>
        <PremiumGate>
          <Row>
            {t("giveaways.f.watch")}
            <Num value={r.watchMin} min={0} max={100000} label={t("giveaways.f.watch")} onChange={(v) => setReq({ watchMin: v })} />
            {t("giveaways.f.watchUnit")}
          </Row>
        </PremiumGate>
        <Row>
          {t("giveaways.f.account")}
          <Num value={r.accountDays} min={0} max={3650} label={t("giveaways.f.account")} onChange={(v) => setReq({ accountDays: v })} />
          {t("giveaways.f.days")}
        </Row>
        <Toggle checked={r.joinedBefore} onChange={(v) => setReq({ joinedBefore: v })} label={t("giveaways.f.joinedBefore")} hint={t("giveaways.f.joinedBeforeHint")} />
        <Toggle checked={r.clean} onChange={(v) => setReq({ clean: v })} label={t("giveaways.f.clean")} hint={t("giveaways.f.cleanHint")} />
        <Toggle checked={r.linked} onChange={(v) => setReq({ linked: v })} label={t("giveaways.f.linked")} hint={t("giveaways.f.linkedHint")} />
        <p className="text-xs text-white/40">{t("giveaways.zeroHint")}</p>
      </Section>

      <Section title={t("giveaways.sec.bonus")} sub={t("giveaways.sec.bonusSub")} ours>
        <PremiumGate className="space-y-3">
        {d.bonus.map((b, i) => (
          <Row key={i}>
            <Pick
              value={b.roleId}
              onChange={(v) => setD({ bonus: d.bonus.map((x, j) => (j === i ? { ...x, roleId: v ?? "" } : x)) })}
              options={roleOpts}
              none={t("giveaways.f.pickRole")}
              label={t("giveaways.f.role")}
              w="w-48"
            />
            {t("giveaways.f.extra")}
            <Num value={b.entries} min={1} max={10} label={t("giveaways.f.extra")} onChange={(v) => setD({ bonus: d.bonus.map((x, j) => (j === i ? { ...x, entries: v } : x)) })} />
            <button
              type="button"
              aria-label="×"
              className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white"
              onClick={() => setD({ bonus: d.bonus.filter((_, j) => j !== i) })}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </Row>
        ))}
        {d.bonus.length < 10 && (
          <Btn onClick={() => setD({ bonus: [...d.bonus, { roleId: "", entries: 1 }] })}>
            <Plus className="h-3.5 w-3.5" /> {t("giveaways.f.addBonus")}
          </Btn>
        )}
        <Toggle checked={d.levelBonus} onChange={(v) => setD({ levelBonus: v })} label={t("giveaways.f.levelBonus")} hint={t("giveaways.f.levelBonusHint")} />
        </PremiumGate>
      </Section>

      <Section title={t("giveaways.sec.delivery")} sub={t("giveaways.sec.deliverySub")} ours>
        <PremiumGate className="space-y-3">
        <Toggle checked={d.claim} onChange={(v) => setD({ claim: v })} label={t("giveaways.f.claim")} hint={t("giveaways.f.claimHint")} />
        {d.claim && (
          <Row>
            {t("giveaways.f.claimWithin")}
            <Num value={d.claimHours} min={1} max={168} label={t("giveaways.f.claimWithin")} onChange={(v) => setD({ claimHours: v })} />
            {t("giveaways.f.hours")}
          </Row>
        )}
        <label className="block space-y-1">
          <span className="text-xs text-white/50">
            {t("giveaways.f.codes")}
            {tpl?.id && tpl.codesTotal > 0 && !codeCount
              ? ` · ${t("giveaways.f.codesKept", { count: tpl.codesTotal })}`
              : codeCount
                ? ` · ${t("giveaways.f.codesN", { count: codeCount })}`
                : ""}
          </span>
          <textarea
            className={cn(fieldCls, "min-h-[64px] w-full font-mono text-xs")}
            value={codesText}
            placeholder={"LVLUP-7F3K-Q9\nLVLUP-2M8D-X4"}
            onChange={(e) => setCodesText(e.target.value)}
          />
          <span className="block text-xs text-white/40">{t("giveaways.f.codesHint")}</span>
        </label>
        </PremiumGate>
      </Section>

      <Section title={t("giveaways.sec.stream")} ours>
        <PremiumGate>
          <Toggle checked={d.endWithStream} onChange={(v) => setD({ endWithStream: v })} label={t("giveaways.f.endWithStream")} hint={t("giveaways.f.endWithStreamHint")} />
        </PremiumGate>
      </Section>

      <Section title={tpl ? t("giveaways.sec.saveTpl") : t("giveaways.sec.start")}>
        {tpl ? (
          <div className="flex flex-wrap gap-2">
            <Btn tone="go" busy={busy === "tpl"} onClick={onSaveTpl}>
              <Wand2 className="h-3.5 w-3.5" /> {t("giveaways.saveTpl")}
            </Btn>
            <Btn onClick={onReset}>{t("giveaways.discard")}</Btn>
          </div>
        ) : (
          <>
            <Seg
              value={mode}
              options={[
                { v: "now" as const, label: t("giveaways.mode.now") },
                { v: "schedule" as const, label: t("giveaways.mode.schedule") },
              ]}
              onChange={setMode}
            />
            {mode === "schedule" && (
              <Row>
                {t("giveaways.f.startsAt")}
                <input type="datetime-local" className={cn(fieldCls, "py-1.5")} value={at} onChange={(e) => setAt(e.target.value)} />
              </Row>
            )}
            <div className="flex flex-wrap gap-2">
              <Btn tone="go" busy={busy === "start"} onClick={() => onStart(mode, at)}>
                🎉 {mode === "now" ? t("giveaways.startBtn") : t("giveaways.scheduleBtn")}
              </Btn>
              <Btn onClick={() => setTpl(emptyTpl())}>{t("giveaways.asTpl")}</Btn>
            </div>
          </>
        )}
      </Section>
    </>
  )
}

function TemplatesTab({
  tpls,
  busy,
  onNew,
  onEdit,
  onRun,
  onDelete,
}: {
  tpls: GiveawayTemplateWire[]
  busy: string | null
  onNew: () => void
  onEdit: (x: GiveawayTemplateWire) => void
  onRun: (x: GiveawayTemplateWire) => void
  onDelete: (x: GiveawayTemplateWire) => Promise<void>
}) {
  const { t } = useTranslation()
  const [confirm, setConfirm] = useState<string | null>(null)
  const when = (x: GiveawayTemplateWire) =>
    x.trigger === "weekly"
      ? t("giveaways.when.weekly", { day: t(`giveaways.weekday.${x.weekday}`), time: x.time, tz: x.tz })
      : x.trigger === "stream"
        ? t("giveaways.when.stream")
        : x.trigger === "goal"
          ? t("giveaways.when.goal", { goal: x.goalName ?? "?" })
          : t("giveaways.when.manual")
  return (
    <>
      <Section title={t("giveaways.tplTitle")} sub={t("giveaways.tplTitleSub")}>
        {tpls.length === 0 && <p className="py-3 text-sm text-white/45">{t("giveaways.noTpls")}</p>}
        {tpls.map((x) => (
          <div key={x.id} className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 p-3", !x.active && "opacity-60")}>
            <div className="min-w-0 flex-1">
              <b className="text-sm text-white">{x.name}</b>
              <span className="text-xs text-white/45">
                {" "}
                · {t("giveaways.winnersN", { count: x.draft.winnerCount })} · {x.draft.endWithStream ? t("giveaways.withStream") : durLabel(x.draft.durationMin, t)} ·{" "}
                {shortReq(x.draft, t)}
              </span>
              <span className="block text-xs italic text-white/55">
                🗓 {when(x)}
                {!x.active && ` · ${t("giveaways.paused")}`}
              </span>
            </div>
            <Btn busy={busy === `run-${x.id}`} onClick={() => onRun(x)}>
              {t("giveaways.runNow")}
            </Btn>
            <Btn onClick={() => onEdit(x)}>{t("giveaways.edit")}</Btn>
            {confirm === x.id ? (
              <Btn tone="danger" onClick={() => void onDelete(x).then(() => setConfirm(null))}>
                {t("giveaways.deleteYes")}
              </Btn>
            ) : (
              <button type="button" aria-label={t("giveaways.delete")} className="rounded p-1.5 text-white/40 hover:bg-white/10 hover:text-white" onClick={() => setConfirm(x.id)}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-white/15 px-3 py-2.5 text-sm font-medium text-white/80 hover:bg-white/5"
        >
          <Plus className="h-4 w-4" /> {t("giveaways.newTpl")}
        </button>
      </Section>
      <Section title={t("giveaways.goalRewardTitle")} ours>
        <p className="text-sm text-white/55">{t("giveaways.goalRewardText")}</p>
      </Section>
    </>
  )
}

function HistoryTab({
  guildId,
  sel,
  onPick,
  lang,
  busy,
  act,
}: {
  guildId: string
  sel: GiveawayRow | null
  onPick: (g: GiveawayRow) => void
  lang: string
  busy: string | null
  act: (key: string, fn: () => Promise<GiveawayRow>, okText: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [page, setPage] = useState(0)
  const [data, setData] = useState<{ rows: GiveawayRow[]; pages: number; total: number } | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    const id = setTimeout(() => {
      getGiveawayList(guildId, { q: q.trim() || undefined, page })
        .then((d) => alive && setData(d))
        .catch(() => alive && setData({ rows: [], pages: 0, total: 0 }))
    }, 250)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [guildId, q, page, tick])
  const wrapped = async (key: string, fn: () => Promise<GiveawayRow>, okText: string) => {
    await act(key, fn, okText)
    setTick((x) => x + 1)
  }
  const current = sel && data?.rows.find((g) => g.id === sel.id)
  return (
    <>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-white/35" />
        <input
          className={cn(fieldCls, "w-full pl-9")}
          placeholder={t("giveaways.searchPh")}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(0)
          }}
        />
      </div>
      <Section title={t("giveaways.historyTitle")} sub={data ? t("giveaways.totalN", { count: data.total }) : undefined}>
        {!data ? (
          <Loader2 className="mx-auto my-4 h-5 w-5 animate-spin text-white/40" />
        ) : (
          <GiveawayTable rows={data.rows} sel={sel} onPick={onPick} lang={lang} empty={q ? t("giveaways.noMatch") : t("giveaways.noHistory")} />
        )}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-center gap-3 text-sm text-white/60">
            <Btn disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              ←
            </Btn>
            {page + 1} / {data.pages}
            <Btn disabled={page + 1 >= data.pages} onClick={() => setPage((p) => p + 1)}>
              →
            </Btn>
          </div>
        )}
        {current && <Actions key={current.id} guildId={guildId} g={current} busy={busy} act={wrapped} />}
      </Section>
      <Section title={t("giveaways.fairTitle")} ours>
        <p className="text-sm text-white/55">{t("giveaways.fairText")}</p>
      </Section>
    </>
  )
}

function SettingsTab({ s, set, roles, textCh }: { s: GiveawaySettingsWire; set: (p: Partial<GiveawaySettingsWire>) => void; roles: GuildRole[]; textCh: Channel[] }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLTextAreaElement>(null)
  const left = roles.filter((r) => !s.managerRoleIds.includes(r.id))
  const insert = (v: string) => {
    const el = ref.current
    const cur = s.dmTemplate ?? DEFAULT_DM
    const at = el ? el.selectionStart : cur.length
    set({ dmTemplate: cur.slice(0, at) + v + cur.slice(at) })
  }
  return (
    <>
      <Section title={t("giveaways.set.log")}>
        <Row>
          {t("giveaways.f.channel")}
          <Pick
            value={s.logChannelId}
            onChange={(v) => set({ logChannelId: v })}
            options={textCh.map((c) => ({ id: c.id, name: `# ${c.name}` }))}
            none={t("giveaways.set.noLog")}
            label={t("giveaways.set.log")}
          />
        </Row>
        <p className="text-xs text-white/40">{t("giveaways.set.logHint")}</p>
      </Section>
      <Section title={t("giveaways.set.managers")}>
        <div className="flex flex-wrap items-center gap-1.5">
          {s.managerRoleIds.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 py-0.5 pl-2.5 pr-1 text-xs text-white/85">
              @{roles.find((r) => r.id === id)?.name ?? id}
              <button
                type="button"
                aria-label="×"
                onClick={() => set({ managerRoleIds: s.managerRoleIds.filter((x) => x !== id) })}
                className="rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {left.length > 0 && (
            <select
              aria-label={t("giveaways.set.add")}
              className={cn(fieldCls, "w-40 py-1 text-xs")}
              value=""
              onChange={(e) => e.target.value && set({ managerRoleIds: [...s.managerRoleIds, e.target.value] })}
            >
              <option value="">+ {t("giveaways.set.add")}</option>
              {left.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <p className="text-xs text-white/40">{t("giveaways.set.managersHint")}</p>
      </Section>
      <Section title={t("giveaways.set.blacklist")}>
        <Row>
          {t("giveaways.set.blacklistLabel")}
          <Pick
            value={s.blacklistRoleId}
            onChange={(v) => set({ blacklistRoleId: v })}
            options={roles.map((r) => ({ id: r.id, name: `@${r.name}` }))}
            none={t("giveaways.set.nobody")}
            label={t("giveaways.set.blacklist")}
          />
        </Row>
      </Section>
      <Section title={t("giveaways.set.dm")} sub={t("giveaways.set.dmSub")}>
        <Toggle checked={s.dmEnabled} onChange={(v) => set({ dmEnabled: v })} label={t("giveaways.set.dmOn")} hint={t("giveaways.set.dmOnHint")} />
        <textarea
          ref={ref}
          className={cn(fieldCls, "min-h-[72px] w-full")}
          maxLength={1500}
          value={s.dmTemplate ?? DEFAULT_DM}
          onChange={(e) => set({ dmTemplate: e.target.value })}
        />
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
          {t("giveaways.set.insert")}
          {VARS.map((v) => (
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
        <p className="text-xs text-white/40">{t("giveaways.set.dmVarsHint")}</p>
      </Section>
      <Section title={t("giveaways.set.look")} ours>
        <Toggle checked={s.winnerCard} onChange={(v) => set({ winnerCard: v })} label={t("giveaways.set.card")} hint={t("giveaways.set.cardHint")} />
        <Row>
          {t("giveaways.set.color")}
          <input
            type="color"
            aria-label={t("giveaways.set.color")}
            className="h-8 w-10 cursor-pointer rounded border border-white/10 bg-transparent"
            value={s.defaultColor}
            onChange={(e) => set({ defaultColor: e.target.value })}
          />
        </Row>
      </Section>
    </>
  )
}

// ── preview ───────────────────────────────────────────────

type PvGiveaway = Omit<GiveawayDraftWire, "codes"> & {
  codes?: string[]
  number: number
  status: GiveawayRow["status"]
  endsAt: string | null
  hostTag: string
  entrants: number
  winners: { tag: string; replaced: boolean }[]
}

function Preview({
  pv,
  setPv,
  g,
  s,
  channelName,
  roleName,
  isSample,
}: {
  pv: Pv
  setPv: (p: Pv) => void
  g: PvGiveaway
  s: GiveawaySettingsWire
  channelName?: string
  roleName: (id: string) => string
  isSample: boolean
}) {
  const { t } = useTranslation()
  const btn = (label: string, color = "#4e5058", key?: string) => (
    <span key={key ?? label} className="rounded px-2.5 py-1 text-[13px] font-medium" style={{ background: color, color: "#fff" }}>
      {label}
    </span>
  )
  const prize = g.prize || "Custom Twitch overlay pack 🎨"
  const over = g.status === "ended" || g.status === "cancelled"
  const req = reqLines(g, roleName)
  const bonus = [...g.bonus.filter((b) => b.roleId).map((b) => `@${roleName(b.roleId)} +${b.entries}`), ...(g.levelBonus ? ["+1 per 10 levels"] : [])]
  const winners = g.winners.filter((w) => !w.replaced).map((w) => w.tag)
  const shownWinners = winners.length ? winners : ["luna_bun", "void_x"].slice(0, Math.min(2, g.winnerCount))
  const endText = g.endWithStream ? "when the stream ends" : g.endsAt ? new Date(g.endsAt).toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit" }) : "—"
  const tickets =
    1 +
    g.bonus
      .filter((b) => b.roleId)
      .slice(0, 1)
      .reduce((a, b) => a + b.entries, 0) +
    (g.levelBonus ? 2 : 0)
  const missing = [
    g.req.level > 0 && `You need level **${g.req.level}** (you're level ${Math.max(0, g.req.level - 3)}).`,
    g.req.watchMin > 0 && `You need **${Math.min(g.req.watchMin, 15)} more minutes** of watched streams in the last 30 days. Catch the next stream!`,
    g.req.msgs7 > 0 && `You need **${Math.min(g.req.msgs7, 3)} more** active messages this week.`,
  ].filter(Boolean) as string[]
  const dm = (s.dmTemplate || DEFAULT_DM)
    .replaceAll("{prize}", prize)
    .replaceAll("{server}", "your server")
    .replaceAll("{host}", g.hostTag || "the team")
    .replaceAll("{claim}", g.claim ? `\nPress the button within ${g.claimHours} h to claim it.` : "")
  const md = (x: string) =>
    x.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.startsWith("**") ? (
        <b key={i} style={{ color: "#f2f3f5" }}>
          {p.slice(2, -2)}
        </b>
      ) : (
        <span key={i}>{p}</span>
      ),
    )
  const where = pv === "enter" ? t("giveaways.pv.onlyYou") : pv === "dm" ? t("giveaways.pv.dms") : `# ${channelName ?? "giveaways"}`
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("giveaways.pv.title")}</p>
      <div className="flex flex-wrap gap-1.5">
        {(["post", "enter", "winners", "dm"] as Pv[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setPv(k)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium",
              pv === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white",
            )}
          >
            {t(`giveaways.pv.${k}`)}
          </button>
        ))}
      </div>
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
            {pv === "post" && (
              <>
                {g.pingRoleId && !over && (
                  <p className="text-[14px]">
                    <span className="rounded px-0.5" style={{ background: "#5865f24d", color: "#c9cdfb" }}>
                      @{roleName(g.pingRoleId)}
                    </span>
                  </p>
                )}
                <div className="space-y-2 rounded-[4px] p-3 text-[13px]" style={{ background: "#2b2d31", borderLeft: `4px solid ${over ? "#8b86b8" : g.color}`, color: "#dbdee1" }}>
                  <b className="block text-[15px]" style={{ color: "#f2f3f5" }}>
                    🎉 {prize}
                  </b>
                  {g.description && <p className="whitespace-pre-wrap">{g.description}</p>}
                  {g.status === "cancelled" ? (
                    <Field k="Status" v="Cancelled" />
                  ) : over ? (
                    <>
                      <Field k={winners.length > 1 ? "Winners" : "Winner"} v={winners.length ? winners.map((w) => `@${w}`).join(", ") : "Nobody entered 😢"} />
                      <Field k="Entrants" v={String(g.entrants)} />
                    </>
                  ) : (
                    <>
                      <div className="flex gap-6">
                        <Field k="Ends" v={endText} />
                        <Field k="Winners" v={String(g.winnerCount)} />
                      </div>
                      {req.length > 0 && <Field k="Requirements" v={req.join(" · ")} />}
                      {bonus.length > 0 && <Field k="Bonus entries" v={bonus.join(" · ")} />}
                    </>
                  )}
                  {g.imageUrl && <img src={g.imageUrl} alt="" className="max-h-40 w-full rounded object-cover" />}
                  <p className="text-[11px]" style={{ color: "#949ba4" }}>
                    Giveaway #{g.number || "…"} · hosted by {g.hostTag || "you"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {g.status === "live" || g.status === "scheduled" ? [btn("🎉 Enter", "#248046"), btn(`👥 ${g.entrants}`)] : g.status === "ended" ? btn("🔍 Verify") : null}
                </div>
              </>
            )}
            {pv === "enter" && (
              <div className="space-y-3 text-[14px]" style={{ color: "#dbdee1" }}>
                {missing.length > 0 && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "#949ba4" }}>
                    {t("giveaways.pv.ifOk")}
                  </p>
                )}
                <p>{md(`✅ You're in! You have **${tickets}** ${tickets === 1 ? "entry" : "entries"}. Good luck!`)}</p>
                {missing.length > 0 && (
                  <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "#949ba4" }}>
                    {t("giveaways.pv.ifNot")}
                  </p>
                )}
                {missing.length > 0 && (
                  <div className="rounded-[4px] p-2.5" style={{ background: "#2b2d31" }}>
                    <p>⛔ Not yet:</p>
                    {missing.map((m) => (
                      <p key={m}>• {md(m)}</p>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">{btn("Leave giveaway")}</div>
                <p className="text-[11px]" style={{ color: "#949ba4" }}>
                  👁 Only you can see this
                </p>
              </div>
            )}
            {pv === "winners" && (
              <>
                <p className="text-[14px]" style={{ color: "#dbdee1" }}>
                  🎉 Congratulations{" "}
                  {shownWinners.map((w) => (
                    <span key={w} className="mr-1 rounded px-0.5" style={{ background: "#5865f24d", color: "#c9cdfb" }}>
                      @{w}
                    </span>
                  ))}
                  ! You won <b style={{ color: "#f2f3f5" }}>{prize}</b>.{g.claim ? ` Check your DMs and claim it within ${g.claimHours} h.` : ""}
                </p>
                {s.winnerCard && (
                  <div className="space-y-2 rounded-lg p-3" style={{ background: "linear-gradient(135deg,#2a2440,#1b1830)", border: "1px solid #ffda7855" }}>
                    <p className="text-[10px] font-bold tracking-[0.2em]" style={{ color: "#ffda78" }}>
                      GIVEAWAY WINNERS
                    </p>
                    <p className="text-[17px] font-bold leading-tight text-white">{prize}</p>
                    <div className="flex flex-wrap gap-3">
                      {shownWinners.map((w) => (
                        <span key={w} className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
                          <span className="grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold" style={{ background: "#ffda78", color: "#2a2440" }}>
                            {w.slice(0, 1).toUpperCase()}
                          </span>
                          {w}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-white/55">
                      {g.entrants} entrants · hosted by {g.hostTag || "you"}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">{btn("🔍 Verify")}</div>
              </>
            )}
            {pv === "dm" && (
              <div className="space-y-2 text-[14px]" style={{ color: "#dbdee1" }}>
                {s.dmEnabled || g.claim ? (
                  <>
                    <p className="whitespace-pre-wrap">{md(dm)}</p>
                    {g.claim ? <div className="flex flex-wrap gap-1.5">{btn("🎁 Claim prize", "#248046")}</div> : null}
                    {(g.codes?.length ?? 0) > 0 || g.claim ? (
                      <p className="text-[12px]" style={{ color: "#949ba4" }}>
                        {g.claim ? t("giveaways.pv.afterClaim") : ""} 🎁 Your code:{" "}
                        <code className="rounded px-1" style={{ background: "#1e1f22", color: "#f0b232" }}>
                          LVLUP-7F3K-Q9
                        </code>
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-[12px]" style={{ color: "#f0b232" }}>
                    {t("giveaways.pv.noDm")}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-white/45">
        {isSample ? `${t("giveaways.pv.sample")} ` : ""}
        {t(`giveaways.pv.hint.${pv}`)}
      </p>
    </>
  )
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <b className="block text-[12px]" style={{ color: "#f2f3f5" }}>
        {k}
      </b>
      <span>{v}</span>
    </div>
  )
}
