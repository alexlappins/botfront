import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Check, Loader2, Plus, Send, Target, Trash2, Undo2, Wand2, X, Zap } from "lucide-react"

import {
  ApiError,
  createGoal,
  deleteGoal,
  fetchGoalPreview,
  getChannels,
  getGoals,
  getGuildRoles,
  sendGoalTest,
  updateGoal,
  type Channel,
  type GoalForm,
  type GoalRow,
  type GoalsResponse,
  type GoalType,
  type GuildRole,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { PremiumChip, PremiumGate } from "@/components/premium"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"
import { BOT_AVATAR } from "@/lib/bot-avatar"

/**
 * Server goals. Active goals as cards on top, the picked goal's editor below,
 * a preview of everything members will see on the right, history in its own
 * tab. One Save bar; an update sends only the fields that changed (sending
 * the deadline again would restart it from today).
 */

const TYPES: GoalType[] = ["members", "boosts", "messages", "voice", "xp", "manual", "tiktok"]
const EMOJI: Record<GoalType, string> = { members: "👥", boosts: "💎", messages: "💬", voice: "🎙️", xp: "✨", manual: "✍️", tiktok: "🎵" }
const DEFAULTS: Record<GoalType, { name: string; target: number }> = {
  members: { name: "Road to 100", target: 100 },
  boosts: { name: "Boost party", target: 7 },
  messages: { name: "10k messages", target: 10000 },
  voice: { name: "100 voice hours", target: 100 },
  xp: { name: "1M server XP", target: 1000000 },
  manual: { name: "Our goal", target: 100 },
  tiktok: { name: "TikTok followers", target: 1000 },
}
const QUICK: Record<GoalType, number[]> = {
  members: [],
  boosts: [4, 7, 14],
  messages: [10000, 25000, 50000],
  voice: [100, 250, 500],
  xp: [100000, 500000, 1000000],
  manual: [100, 1000, 5000],
  tiktok: [1000, 10000, 50000],
}
const RELATIVE = (t: GoalType) => t === "messages" || t === "voice" || t === "xp"
const HAS_CLOSER = (t: GoalType) => t === "members" || t === "boosts" || t === "manual"
const DEADLINES = [0, 30, 60, 90]
const BOOST_DAYS = [1, 3, 7, 14, 30]
const TOP_COUNTS = [1, 3, 5, 10]
const GIFTS = [100, 250, 500, 1000]
const SAMPLE: Record<string, string> = {
  half: "/brand/goal-sample-half.jpg",
  win: "/brand/goal-sample-win.jpg",
  board: "/brand/goal-sample-board.jpg",
  ticket: "/brand/goal-sample-ticket.jpg",
}
const fieldCls = "w-full min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function roundTarget(members: number): number {
  return Math.max(50, Math.ceil((members + 1) / 50) * 50)
}

function blank(type: GoalType, members: number): GoalForm {
  const d = DEFAULTS[type]
  const target = type === "members" ? roundTarget(members) : d.target
  return {
    type,
    name: type === "members" ? `Road to ${target}` : d.name,
    target,
    countFrom: "now",
    deadlineDays: 0,
    rewardMultiplier: 2,
    rewardDays: 3,
    closerRoleId: null,
    channelId: null,
    announceMilestones: true,
    announceReached: true,
    boardEnabled: false,
    onTicket: type === "members",
    afterReach: "repeat",
    manualValue: 0,
    rewardNote: null,
    topRoleId: null,
    topCount: 3,
    xpGift: 0,
  }
}

function fromRow(g: GoalRow): GoalForm {
  const left = g.deadlineAt ? Math.max(1, Math.ceil((new Date(g.deadlineAt).getTime() - Date.now()) / 86_400_000)) : 0
  return {
    type: g.type,
    name: g.name,
    target: g.target,
    countFrom: g.countFrom,
    deadlineDays: left,
    rewardMultiplier: g.rewardMultiplier,
    rewardDays: g.rewardDays,
    closerRoleId: g.closerRoleId,
    channelId: g.channelId,
    announceMilestones: g.announceMilestones,
    announceReached: g.announceReached,
    boardEnabled: g.boardEnabled,
    onTicket: g.onTicket,
    afterReach: g.afterReach,
    manualValue: g.manualValue,
    rewardNote: g.rewardNote ?? null,
    topRoleId: g.topRoleId ?? null,
    topCount: g.topCount ?? 3,
    xpGift: g.xpGift ?? 0,
  }
}

/** Fields of an existing goal that differ from what is saved. */
function patchOf(f: GoalForm, b: GoalForm): Partial<GoalForm> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(f) as (keyof GoalForm)[]) {
    if (k === "type" || k === "countFrom") continue
    if (!same(f[k], b[k])) out[k] = f[k]
  }
  // Multiplier and days only make sense together.
  if ("rewardMultiplier" in out || "rewardDays" in out) {
    out.rewardMultiplier = f.rewardMultiplier
    out.rewardDays = f.rewardDays
  }
  return out as Partial<GoalForm>
}

export function GoalsPage() {
  const guildId = useCurrentGuildId()
  const { t } = useTranslation()
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <Target className="h-7 w-7 text-violet-400" />
          {t("goals.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("goals.sub")}</p>
        <HelpLink to="goals" />
      </div>
      <GoalsEditor key={guildId} guildId={guildId} />
    </div>
  )
}

type Tab = "active" | "done"
const HELP_TAB: Record<Tab, string> = { active: "goals#setup", done: "goals#where" }

function GoalsEditor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<GoalsResponse | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("active")
  /** id of the goal being edited, or "new". */
  const [selected, setSelected] = useState<string>("new")
  const [form, setForm] = useState<GoalForm | null>(null)
  const [base, setBase] = useState<GoalForm | null>(null)
  const [busy, setBusy] = useState<"save" | "test" | "delete" | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pv, setPv] = useState<"card" | "half" | "win" | "board" | "ticket">("card")
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([getGoals(guildId), getChannels(guildId).catch(() => [] as Channel[]), getGuildRoles(guildId).catch(() => [] as GuildRole[])])
      .then(([g, c, r]) => {
        if (!alive) return
        setData(g)
        setChannels(c.filter((x) => x.type === 0 || x.type === 5))
        setRoles(r.filter((x) => x.id !== guildId))
        open(g, g.goals[0]?.id ?? "new")
      })
      .catch((e) => {
        if (!alive) return
        setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : e instanceof Error ? e.message : t("goals.loadError"))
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

  function open(d: GoalsResponse, id: string, preset?: GoalForm) {
    const g = d.goals.find((x) => x.id === id)
    const fresh = preset ?? blank("members", d.current.members)
    // Free plan: a new goal starts without Premium parts so nothing is promised that won't happen.
    const f = g ? fromRow(g) : d.premium ? fresh : { ...fresh, rewardMultiplier: 1, rewardDays: 0, announceMilestones: false, boardEnabled: false, xpGift: 0, closerRoleId: null, topRoleId: null, rewardNote: null }
    setSelected(g ? id : "new")
    setForm(f)
    setBase(g ? f : null)
    setConfirmDelete(false)
    setPv("card")
  }

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 6000)
  }

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!data || !form) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const isNew = selected === "new"
  const row = data.goals.find((g) => g.id === selected) ?? null
  const full = data.goals.length >= data.limit
  const dirty = isNew || (!!base && !same(form, base))
  const set = (p: Partial<GoalForm>) => {
    setFlash((fl) => (fl && fl.ok ? null : fl))
    setForm((f) => (f ? { ...f, ...p } : f))
  }

  function pick(id: string) {
    if (id === selected) return
    if (dirty && !(isNew && same(form, blank("members", data!.current.members)))) {
      say(false, t("goals.v2.saveFirst"))
      return
    }
    setFlash(null)
    open(data!, id)
  }

  function startNew(preset?: GoalForm) {
    if (full) return
    if (dirty && !isNew) {
      say(false, t("goals.v2.saveFirst"))
      return
    }
    setFlash(null)
    setTab("active")
    open(data!, "new", preset)
  }

  function undo() {
    setFlash(null)
    if (isNew) open(data!, data!.goals[0]?.id ?? "new")
    else if (base) setForm(base)
  }

  async function save() {
    if (!form || busy) return
    if (!form.name.trim()) return say(false, t("goals.v2.err.name"))
    if (!(form.target >= 1)) return say(false, t("goals.v2.err.target"))
    setBusy("save")
    setFlash(null)
    try {
      const r = isNew ? await createGoal(guildId, form) : await updateGoal(guildId, selected, patchOf(form, base!))
      setData(r)
      const id = isNew ? (r.id ?? r.goals[r.goals.length - 1]?.id) : selected
      if (id) open(r, id)
      say(true, isNew ? t("goals.v2.created") : t("goals.saved"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function test() {
    setBusy("test")
    setFlash(null)
    try {
      await sendGoalTest(guildId, selected)
      say(true, t("goals.testSent"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    setBusy("delete")
    try {
      const r = await deleteGoal(guildId, selected)
      setData(r)
      open(r, r.goals[0]?.id ?? "new")
      say(true, t("goals.v2.deleted"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(null)
    }
  }

  const lang = i18n.language
  const boostLeft = data.xpBoost ? Math.max(0, msUntil(data.xpBoost.until)) : 0

  return (
    <div className="space-y-4">
      {data.xpBoost && boostLeft > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-sm text-emerald-100">
          <Zap className="h-4 w-4 shrink-0 text-emerald-300" />
          <span title={new Date(data.xpBoost.until).toLocaleString(lang)}>{t("goals.v2.boostNow", { m: data.xpBoost.multiplier, left: leftText(boostLeft, t) })}</span>
        </div>
      )}

      <div className="lc-tabs" role="tablist">
        {(["active", "done"] as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors", tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80")}
          >
            {k === "active" ? t("goals.active") : t("goals.reached")}
            <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
              {k === "active" ? `${data.goals.length} / ${data.limit}` : data.history.length}
            </span>
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {tab === "active" && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.goals.map((g) => (
              <GoalCard key={g.id} g={g} on={g.id === selected} onClick={() => pick(g.id)} lang={lang} />
            ))}
            {!full ? (
              <button
                type="button"
                onClick={() => startNew()}
                className={cn(
                  "flex min-h-[132px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-3 text-center transition-colors",
                  isNew ? "border-amber-300/70 bg-amber-300/[0.06] text-amber-200" : "border-white/15 text-white/70 hover:border-white/30",
                )}
              >
                <span className="flex items-center gap-1.5 text-base font-semibold">
                  <Plus className="h-4 w-4" />
                  {t("goals.new")}
                </span>
                <span className="text-xs text-white/45">{t("goals.v2.slotsLeft", { n: data.limit - data.goals.length, max: data.limit })}</span>
              </button>
            ) : (
              <p className="self-center text-xs text-white/45">{t("goals.limitHint", { n: data.limit })}</p>
            )}
          </div>
          {!data.premium && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-white/50">
              <PremiumChip /> {t(data.goals.length > data.limit ? "goals.v2.freePaused" : "goals.v2.freeLine")}
            </p>
          )}

          <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
            <Editor
              data={data}
              form={form}
              set={set}
              isNew={isNew}
              row={row}
              channels={channels}
              roles={roles}
              busy={busy}
              confirmDelete={confirmDelete}
              setConfirmDelete={setConfirmDelete}
              onTest={() => void test()}
              onDelete={() => void remove()}
              onPeek={setPv}
              dirty={dirty}
              lang={lang}
            />
            <aside className="lc-msg-preview min-w-0 space-y-2">
              <Preview guildId={guildId} form={form} rowId={row?.id ?? null} pv={pv} setPv={setPv} roles={roles} channels={channels} isNew={isNew} />
            </aside>
          </div>

          <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
              <span
                role="status"
                className={cn(
                  "flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0",
                  flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50",
                )}
              >
                {flash ? (
                  flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />
                ) : (
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />
                )}
                <span className="min-w-0">{flash ? flash.text : isNew ? t("goals.v2.notCreated") : dirty ? t("goals.v2.dirty") : t("goals.v2.clean")}</span>
              </span>
              <button
                type="button"
                onClick={undo}
                disabled={!dirty || busy !== null}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
                {t("goals.v2.undo")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={!dirty || busy !== null}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
                {isNew ? t("goals.create") : t("goals.v2.save")}
              </button>
            </div>
          </div>
        </>
      )}

      {tab === "done" && (
        <History
          rows={data.history}
          full={full}
          lang={lang}
          onAgain={(g) => {
            const f = blank(g.type, data.current.members)
            startNew({
              ...f,
              name: g.name,
              target: g.type === "members" ? Math.max(f.target, g.target) : g.target,
              rewardMultiplier: g.rewardMultiplier,
              rewardDays: g.rewardDays,
              closerRoleId: g.closerRoleId,
              channelId: g.channelId,
              announceMilestones: g.announceMilestones,
              announceReached: g.announceReached,
              rewardNote: g.rewardNote ?? null,
              topRoleId: g.topRoleId ?? null,
              topCount: g.topCount ?? 3,
              xpGift: g.xpGift ?? 0,
            })
          }}
        />
      )}
      {tab === "done" && flash && <p className={cn("text-sm", flash.ok ? "text-emerald-300" : "text-red-300")}>{flash.text}</p>}
    </div>
  )
}

/** Milliseconds from now until the given time (negative when it has passed). */
function msUntil(iso: string): number {
  return new Date(iso).getTime() - Date.now()
}

function leftText(ms: number, t: (k: string, o?: Record<string, unknown>) => string): string {
  const h = Math.ceil(ms / 3_600_000)
  if (h < 48) return t("goals.v2.hours", { n: h })
  return t("goals.v2.days", { n: Math.ceil(ms / 86_400_000) })
}

function rewardLabel(m: number, d: number, t: (k: string, o?: Record<string, unknown>) => string, note?: string | null): string {
  if (note?.trim()) return note.trim()
  return m > 1 && d > 0 ? t("goals.v2.rewardShort", { m, d }) : t("goals.v2.noBoost")
}

function GoalCard({ g, on, onClick, lang }: { g: GoalRow; on: boolean; onClick: () => void; lang: string }) {
  const { t } = useTranslation()
  const left = g.deadlineAt ? Math.ceil(msUntil(g.deadlineAt) / 86_400_000) : null
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-2xl border-2 px-4 py-3 text-left transition-colors",
        on ? "border-amber-300/80 bg-amber-300/[0.06]" : "border-white/10 bg-[#11111c] hover:border-white/25",
      )}
    >
      <span className="flex items-center gap-1.5 text-xs font-semibold text-white/50">
        {EMOJI[g.type]} {t(`goals.type.${g.type}`)}
        {g.onTicket && <span className="ml-auto rounded-full border border-amber-300/50 px-2 text-[10px] font-bold text-amber-200">{t("goals.onTicketBadge")}</span>}
      </span>
      <span className="truncate text-base font-semibold text-white">{g.name}</span>
      <span className="text-sm text-white/60 tabular-nums">
        <b className="text-xl text-amber-200">{g.value.toLocaleString(lang)}</b> / {g.target.toLocaleString(lang)}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-black/40">
        <span className="block h-full rounded-full bg-gradient-to-r from-pink-300 to-amber-200" style={{ width: `${g.pct}%` }} />
      </span>
      <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-white/50">
        <span>{g.pct}%</span>
        <span>{left === null ? t("goals.noDeadline") : left > 0 ? t("goals.v2.daysLeft", { n: left }) : t("goals.v2.ended")}</span>
        <span>🎁 {rewardLabel(g.rewardMultiplier, g.rewardDays, t, g.rewardNote)}</span>
      </span>
    </button>
  )
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-white">
        {title}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button key={String(o.v)} type="button" onClick={() => onChange(o.v)} className={cn("rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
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
      onClick={() => onChange(!checked)}
      className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35", checked ? "bg-amber-300" : "bg-white/15")}
    >
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function Editor({
  data,
  form: f,
  set,
  isNew,
  row,
  channels,
  roles,
  busy,
  confirmDelete,
  setConfirmDelete,
  onTest,
  onDelete,
  onPeek,
  dirty,
  lang,
}: {
  data: GoalsResponse
  form: GoalForm
  set: (p: Partial<GoalForm>) => void
  isNew: boolean
  row: GoalRow | null
  channels: Channel[]
  roles: GuildRole[]
  busy: string | null
  confirmDelete: boolean
  setConfirmDelete: (v: boolean) => void
  onTest: () => void
  onDelete: () => void
  onPeek: (k: "half" | "win" | "board" | "ticket") => void
  dirty: boolean
  lang: string
}) {
  const { t } = useTranslation()
  const type = f.type
  const unit = type === "manual" ? "" : t(`goals.unit.${type}`)
  const now = type === "manual" ? f.manualValue : row ? row.value : RELATIVE(type) && f.countFrom === "now" ? 0 : (data.current[type] ?? 0)
  const left = Math.max(0, f.target - now)
  const quick = type === "members" ? [roundTarget(data.current.members), roundTarget(data.current.members) + 50, roundTarget(data.current.members) + 250] : QUICK[type]
  const boostOn = f.rewardMultiplier > 1 && f.rewardDays > 0
  const noCh = !f.channelId
  const step = isNew && (type === "members" || type === "boosts" || type === "tiktok") ? Math.max(1, f.target - (data.current[type] ?? 0)) : null

  function pickType(ty: GoalType) {
    const b = blank(ty, data.current.members)
    set({ type: ty, name: b.name, target: b.target, onTicket: b.onTicket, closerRoleId: HAS_CLOSER(ty) ? f.closerRoleId : null, topRoleId: RELATIVE(ty) ? f.topRoleId : null, countFrom: "now", manualValue: 0 })
  }

  function setTarget(n: number) {
    const p: Partial<GoalForm> = { target: Math.max(1, Math.floor(n) || 0) }
    // "Road to 250" → "Road to 300": keep the number in the name in step.
    if (f.name.includes(String(f.target)) && f.target > 0) p.name = f.name.split(String(f.target)).join(String(p.target))
    set(p)
  }

  const toggle = (on: boolean, change: (v: boolean) => void, title: string, sub: string, disabled: boolean, peek?: "half" | "win" | "board" | "ticket") => (
    <div className={cn("flex items-start gap-3 border-t border-white/5 py-2.5 first:border-t-0", disabled && "opacity-60")}>
      <Switch checked={on} onChange={change} label={title} disabled={disabled} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white">{title}</p>
        <p className="text-xs text-white/45">{sub}</p>
      </div>
      {peek && !disabled && (
        <button type="button" onClick={() => onPeek(peek)} className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-white/70 hover:bg-white/5">
          {t("goals.v2.peek")}
        </button>
      )}
    </div>
  )

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-white">
          {isNew ? t("goals.new") : f.name || row?.name}
          {!isNew && row && (
            <span className="ml-2 text-xs font-normal text-white/40">
              {EMOJI[row.type]} {t(`goals.type.${row.type}`)} · {t("goals.v2.since", { date: new Date(row.createdAt).toLocaleDateString(lang, { day: "numeric", month: "short" }) })}
            </span>
          )}
        </h2>
        {!isNew && (
          <>
            <button
              type="button"
              onClick={onTest}
              disabled={busy !== null || !row?.channelId || dirty}
              title={!row?.channelId ? t("goals.v2.testNoChannel") : dirty ? t("goals.v2.testSaveFirst") : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {t("goals.test")}
            </button>
            {confirmDelete ? (
              <span className="inline-flex items-center gap-2 text-xs text-white/70">
                {t("goals.deleteAsk")}
                <button type="button" onClick={onDelete} disabled={busy !== null} className="rounded-md bg-red-500/80 px-2.5 py-1 text-white">
                  {t("goals.deleteYes")}
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-md bg-white/10 px-2.5 py-1">
                  {t("goals.deleteNo")}
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10">
                <Trash2 className="h-3.5 w-3.5" />
                {t("goals.delete")}
              </button>
            )}
          </>
        )}
      </div>

      <Section title={t("goals.s1")} sub={isNew ? undefined : t("goals.v2.typeFixed")}>
        {isNew ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
            {TYPES.map((ty) => (
              <button
                key={ty}
                type="button"
                onClick={() => pickType(ty)}
                className={cn("flex items-start gap-2.5 rounded-xl border-2 p-2.5 text-left transition-colors", f.type === ty ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/10 hover:border-white/25")}
              >
                <span className="text-xl leading-none">{EMOJI[ty]}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white">{t(`goals.typeFull.${ty}`)}</span>
                  <span className="block text-xs leading-snug text-white/45">{t(`goals.typeHelp.${ty}`)}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-black/20 p-2.5 text-sm text-white/70">
            <span className="text-xl leading-none">{EMOJI[type]}</span>
            <span>
              <b className="text-white">{t(`goals.typeFull.${type}`)}</b> — {t(`goals.typeHelp.${type}`)}
            </span>
          </div>
        )}
      </Section>

      <Section title={t("goals.v2.goal")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
            {t("goals.name")}
            <input id="goal-name" maxLength={40} value={f.name} onChange={(e) => set({ name: e.target.value })} className={cn(fieldCls, !f.name.trim() && "border-red-400/60")} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
            {t("goals.target")}
            {unit ? `, ${unit}` : ""}
            <input id="goal-target" type="number" min={1} value={String(f.target)} onChange={(e) => setTarget(Number(e.target.value))} className={fieldCls} />
          </label>
        </div>
        {quick.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
            {t("goals.v2.quick")}
            {quick.map((n) => (
              <button key={n} type="button" onClick={() => setTarget(n)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", f.target === n ? "border-amber-300/70 text-amber-200" : "border-white/15 text-white/70 hover:border-white/30")}>
                {n.toLocaleString(lang)}
              </button>
            ))}
          </div>
        )}
        {type === "manual" && (
          <label className="flex items-center gap-2 text-sm text-white/70">
            {t("goals.manualValue")}
            <input id="goal-manual" type="number" min={0} value={String(f.manualValue)} onChange={(e) => set({ manualValue: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={cn(fieldCls, "w-[140px]")} />
          </label>
        )}
        {RELATIVE(type) && isNew && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
            {t("goals.countFrom")}
            <Seg<"now" | "zero">
              value={f.countFrom}
              onChange={(countFrom) => set({ countFrom })}
              options={[
                { v: "now", label: t("goals.v2.fromNow") },
                { v: "zero", label: t("goals.v2.fromZero") },
              ]}
            />
          </div>
        )}
        <p className="text-sm text-white/60">
          {RELATIVE(type) && isNew && f.countFrom === "now"
            ? t("goals.v2.nowFresh", { n: data.current[type as "messages"].toLocaleString(lang), unit })
            : t("goals.v2.nowLeft", { now: now.toLocaleString(lang), left: left.toLocaleString(lang), unit })}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {t("goals.deadline")}
          <Seg<number>
            value={f.deadlineDays}
            onChange={(deadlineDays) => set({ deadlineDays })}
            options={[
              ...DEADLINES.map((d) => ({ v: d, label: d === 0 ? t("goals.v2.noDeadline") : t("goals.v2.inDays", { n: d }) })),
              ...(DEADLINES.includes(f.deadlineDays) ? [] : [{ v: f.deadlineDays, label: t("goals.daysLeft", { n: f.deadlineDays }) }]),
            ]}
          />
        </div>
      </Section>

      <Section title={t("goals.s3")}>
        <PremiumGate className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {t("goals.v2.boost")}
          <Seg<number>
            value={boostOn ? f.rewardMultiplier : 1}
            onChange={(m) => set(m === 1 ? { rewardMultiplier: 1, rewardDays: 0 } : { rewardMultiplier: m, rewardDays: f.rewardDays > 0 ? f.rewardDays : 3 })}
            options={[
              { v: 1, label: t("goals.v2.noBoost") },
              { v: 2, label: "×2 XP" },
              { v: 3, label: "×3 XP" },
            ]}
          />
        </div>
        {boostOn && (
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-white/70">
            {t("goals.v2.boostFor")}
            {BOOST_DAYS.map((d) => (
              <button key={d} type="button" onClick={() => set({ rewardDays: d })} className={cn("rounded-full border px-2.5 py-0.5 text-xs", f.rewardDays === d ? "border-amber-300/70 bg-amber-300/10 text-amber-200" : "border-white/15 text-white/70 hover:border-white/30")}>
                {t("goals.v2.nDays", { count: d })}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={30}
              value={String(f.rewardDays)}
              onChange={(e) => set({ rewardDays: Math.min(30, Math.max(1, Math.floor(Number(e.target.value) || 1))) })}
              className={cn(fieldCls, "w-[72px] py-1")}
              aria-label={t("goals.v2.boostDaysAria")}
            />
          </div>
        )}
        <p className="text-xs text-white/45">{boostOn ? t("goals.v2.boostHint", { m: f.rewardMultiplier, d: f.rewardDays }) : t("goals.v2.noBoostHint")}</p>
        {HAS_CLOSER(type) ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3 text-sm text-white/70">
            {t("goals.rewardCloser")}
            <select id="goal-role" value={f.closerRoleId ?? ""} onChange={(e) => set({ closerRoleId: e.target.value || null })} className={cn(fieldCls, "w-auto max-w-[240px]")}>
              <option value="">{t("goals.noRole")}</option>
              {f.closerRoleId && !roles.some((r) => r.id === f.closerRoleId) && <option value={f.closerRoleId}>{t("goals.v2.gone")}</option>}
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-white/40">{type === "members" ? t("goals.v2.closerMembers") : t("goals.v2.closerOther")}</span>
          </div>
        ) : (
          <div className="space-y-2 border-t border-white/5 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
              {t("goals.v2.topRole")}
              <select id="goal-top-role" value={f.topRoleId ?? ""} onChange={(e) => set({ topRoleId: e.target.value || null })} className={cn(fieldCls, "w-auto max-w-[240px]")}>
                <option value="">{t("goals.noRole")}</option>
                {f.topRoleId && !roles.some((r) => r.id === f.topRoleId) && <option value={f.topRoleId}>{t("goals.v2.gone")}</option>}
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
              {f.topRoleId && (
                <Seg<number> value={f.topCount} onChange={(topCount) => set({ topCount })} options={TOP_COUNTS.map((n) => ({ v: n, label: t("goals.v2.topN", { n }) }))} />
              )}
            </div>
            <p className="text-xs text-white/45">{t(`goals.v2.topHint.${type}`)}</p>
          </div>
        )}
        <div className="space-y-2 border-t border-white/5 pt-3">
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-white/70">
            {t("goals.v2.gift")}
            <button type="button" onClick={() => set({ xpGift: 0 })} className={cn("rounded-full border px-2.5 py-0.5 text-xs", f.xpGift === 0 ? "border-amber-300/70 bg-amber-300/10 text-amber-200" : "border-white/15 text-white/70 hover:border-white/30")}>
              {t("goals.v2.giftNone")}
            </button>
            {GIFTS.map((n) => (
              <button key={n} type="button" onClick={() => set({ xpGift: n })} className={cn("rounded-full border px-2.5 py-0.5 text-xs", f.xpGift === n ? "border-amber-300/70 bg-amber-300/10 text-amber-200" : "border-white/15 text-white/70 hover:border-white/30")}>
                +{n.toLocaleString(lang)}
              </button>
            ))}
            <input
              type="number"
              min={0}
              max={100000}
              value={String(f.xpGift)}
              onChange={(e) => set({ xpGift: Math.min(100000, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
              className={cn(fieldCls, "w-[96px] py-1")}
              aria-label={t("goals.v2.giftAria")}
            />
          </div>
          <p className="text-xs text-white/45">{f.xpGift > 0 ? t("goals.v2.giftHint", { n: f.xpGift.toLocaleString(lang) }) : t("goals.v2.giftOff")}</p>
        </div>
        <div className="space-y-1.5 border-t border-white/5 pt-3">
          <label className="flex flex-wrap items-center gap-2 text-sm text-white/70">
            {t("goals.v2.note")}
            <input
              id="goal-note"
              maxLength={60}
              value={f.rewardNote ?? ""}
              onChange={(e) => set({ rewardNote: e.target.value || null })}
              placeholder={t("goals.v2.notePh")}
              className={cn(fieldCls, "min-w-[220px] flex-1")}
            />
          </label>
          <p className="text-xs text-white/45">{t("goals.v2.noteHint")}</p>
        </div>
        </PremiumGate>
      </Section>

      <Section title={t("goals.s4")}>
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/70">
          {t("goals.channel")}
          <select id="goal-channel" value={f.channelId ?? ""} onChange={(e) => set({ channelId: e.target.value || null })} className={cn(fieldCls, "w-auto max-w-[260px]")}>
            <option value="">{t("goals.noChannel")}</option>
            {f.channelId && !channels.some((c) => c.id === f.channelId) && <option value={f.channelId}>{t("goals.v2.gone")}</option>}
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                # {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <PremiumGate>{toggle(f.announceMilestones, (v) => set({ announceMilestones: v }), t("goals.annMilestones"), t("goals.v2.annMilestonesSub"), noCh, "half")}</PremiumGate>
          {toggle(f.announceReached, (v) => set({ announceReached: v }), t("goals.annReached"), t("goals.v2.annReachedSub"), noCh, "win")}
          <PremiumGate>{toggle(f.boardEnabled, (v) => set({ boardEnabled: v }), t("goals.v2.board"), t("goals.v2.boardSub"), noCh, "board")}</PremiumGate>
          {toggle(f.onTicket, (v) => set({ onTicket: v }), t("goals.onTicket"), t("goals.v2.ticketSub"), false, "ticket")}
        </div>
        {noCh && <p className="text-xs text-white/45">{t("goals.v2.pickChannel")}</p>}
      </Section>

      <Section title={t("goals.s5")}>
        <Seg<"repeat" | "finish">
          value={f.afterReach}
          onChange={(afterReach) => set({ afterReach })}
          options={[
            { v: "repeat", label: step ? t("goals.v2.repeatTo", { n: (f.target + step).toLocaleString(lang) }) : t("goals.v2.repeat") },
            { v: "finish", label: t("goals.afterFinish") },
          ]}
        />
        <p className="text-xs text-white/45">
          {f.afterReach === "finish"
            ? t("goals.v2.finishHint")
            : type === "members" || type === "boosts" || type === "tiktok"
              ? step
                ? t("goals.v2.repeatAbsStep", { step: step.toLocaleString(lang) })
                : t("goals.v2.repeatAbs")
              : t("goals.v2.repeatRel")}
        </p>
      </Section>
    </div>
  )
}

function Preview({
  guildId,
  form: f,
  rowId,
  pv,
  setPv,
  roles,
  channels,
  isNew,
}: {
  guildId: string
  form: GoalForm
  rowId: string | null
  pv: "card" | "half" | "win" | "board" | "ticket"
  setPv: (k: "card" | "half" | "win" | "board" | "ticket") => void
  roles: GuildRole[]
  channels: Channel[]
  isNew: boolean
}) {
  const { t } = useTranslation()
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(false)
  const key = JSON.stringify([f, rowId])

  useEffect(() => {
    let alive = true
    const h = setTimeout(() => {
      setLoading(true)
      setErr(false)
      fetchGoalPreview(guildId, { ...f, ...(rowId ? { id: rowId } : {}) } as GoalForm)
        .then((blob) => {
          if (!alive) return
          const u = URL.createObjectURL(blob)
          setUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return u
          })
        })
        .catch(() => alive && setErr(true))
        .finally(() => alive && setLoading(false))
    }, 500)
    return () => {
      alive = false
      clearTimeout(h)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, key])

  const chName = channels.find((c) => c.id === f.channelId)?.name
  const opts = (
    [
      ["card", "/goal"],
      ["half", "50%"],
      ["win", t("goals.v2.pvWin")],
      ["board", t("goals.v2.pvBoard")],
      ["ticket", t("goals.v2.pvTicket")],
    ] as const
  ).filter(([k]) => k === "card" || (k === "half" && f.announceMilestones && chName) || (k === "win" && f.announceReached && chName) || (k === "board" && f.boardEnabled && chName) || (k === "ticket" && f.onTicket))
  const cur = opts.some(([k]) => k === pv) ? pv : "card"
  const where = cur === "card" ? t("goals.v2.anyChannel") : cur === "ticket" ? t("goals.v2.welcomeChannel") : `# ${chName}`
  const boostOn = f.rewardMultiplier > 1 && f.rewardDays > 0
  const role = roles.find((r) => r.id === f.closerRoleId)?.name
  const topRole = roles.find((r) => r.id === f.topRoleId)?.name

  const sum: { ok: boolean; text: string }[] = [
    { ok: true, text: t("goals.sumCount", { type: t(`goals.type.${f.type}`).toLowerCase(), n: f.target.toLocaleString() }) },
    { ok: boostOn, text: boostOn ? t("goals.v2.sumBoost", { m: f.rewardMultiplier, d: f.rewardDays }) : t("goals.sumNoReward") },
    ...(HAS_CLOSER(f.type) ? [{ ok: !!role, text: role ? t("goals.v2.sumCloser", { role }) : t("goals.v2.sumNoCloser") }] : []),
    ...(RELATIVE(f.type) && topRole ? [{ ok: true, text: t("goals.v2.sumTop", { n: f.topCount, role: topRole }) }] : []),
    ...(f.xpGift > 0 ? [{ ok: true, text: t("goals.v2.sumGift", { n: f.xpGift.toLocaleString() }) }] : []),
    ...(f.rewardNote?.trim() ? [{ ok: true, text: t("goals.v2.sumNote", { note: f.rewardNote.trim() }) }] : []),
    {
      ok: !!chName && (f.announceMilestones || f.announceReached),
      text:
        chName && (f.announceMilestones || f.announceReached)
          ? t("goals.v2.sumAnn", { ch: chName, list: [f.announceMilestones && t("goals.sumAnn5090"), f.announceReached && t("goals.sumAnnWin")].filter(Boolean).join(", ") })
          : t("goals.sumNoAnn"),
    },
    ...(chName && f.boardEnabled ? [{ ok: true, text: t("goals.v2.sumBoard", { ch: chName }) }] : []),
    ...(f.onTicket ? [{ ok: true, text: t("goals.sumTicket") }] : []),
    { ok: true, text: f.afterReach === "repeat" ? t("goals.v2.sumRepeat") : t("goals.v2.sumFinish") },
  ]

  return (
    <>
      <p className="text-sm font-semibold text-white">{t("goals.v2.previewTitle")}</p>
      <div className="flex flex-wrap gap-1.5">
        {opts.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setPv(k)} className={cn("rounded-full border px-2.5 py-1 text-xs font-medium", cur === k ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/60 hover:text-white")}>
            {label}
          </button>
        ))}
      </div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          {where}
        </div>
        <div className="flex gap-3">
          <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
              Level UP
              <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                APP
              </span>
            </div>
            {cur === "card" && (
              <p className="text-[13px]" style={{ color: "#949ba4" }}>
                {t("goals.v2.usedGoal")}
              </p>
            )}
            {cur === "board" && (
              <p className="text-[12px]" style={{ color: "#949ba4" }}>
                📌 {t("goals.v2.pinned")}
              </p>
            )}
            <div className="relative mt-1.5 overflow-hidden rounded-lg" style={{ background: "#2b2d31", minHeight: 100 }}>
              {cur === "card" ? (
                <>
                  {url && !err && <img src={url} alt="" className="block w-full" />}
                  {err && <p className="p-4 text-xs text-red-300">{t("goals.v2.previewError")}</p>}
                  {!url && !err && (
                    <div className="grid h-[100px] place-items-center">
                      <Loader2 className="h-5 w-5 animate-spin text-white/40" />
                    </div>
                  )}
                  {url && loading && (
                    <div className="absolute right-2 top-2 rounded-full bg-black/60 p-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-white/70" />
                    </div>
                  )}
                </>
              ) : (
                <img src={SAMPLE[cur]} alt="" className="block w-full" />
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-white/45">{cur === "card" ? (isNew ? t("goals.v2.pvCardNew") : t("goals.v2.pvCard")) : t("goals.v2.pvSample")}</p>
      <ul className="space-y-1.5 pt-1">
        {sum.map((s, i) => (
          <li key={i} className="flex gap-2 text-xs text-white/70">
            <span className={cn("font-bold", s.ok ? "text-emerald-400" : "text-white/30")}>{s.ok ? "✓" : "–"}</span>
            <span>{s.text}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-white/40">{t("goals.commandsHint")}</p>
    </>
  )
}

function History({ rows, full, lang, onAgain }: { rows: GoalRow[]; full: boolean; lang: string; onAgain: (g: GoalRow) => void }) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const list = useMemo(() => rows.filter((g) => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase())), [rows, q])
  if (rows.length === 0) return <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-sm text-white/50">{t("goals.v2.noHistory")}</div>
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-base font-semibold text-white">
          {t("goals.v2.historyTitle")} <span className="text-xs font-normal text-white/40">{t("goals.v2.historySub")}</span>
        </h2>
        {rows.length > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("goals.v2.search")} className={cn(fieldCls, "w-[200px] py-1.5")} />}
      </div>
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-white/5 text-left text-[11px] uppercase tracking-wider text-white/40">
            <tr>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colGoal")}</th>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colTarget")}</th>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colReached")}</th>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colCloser")}</th>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colTook")}</th>
              <th className="px-3 py-2 font-medium">{t("goals.v2.colReward")}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {list.map((g) => {
              const took = g.reachedAt ? Math.max(1, Math.round((new Date(g.reachedAt).getTime() - new Date(g.createdAt).getTime()) / 86_400_000)) : null
              return (
                <tr key={g.id} className="border-b border-white/5 last:border-b-0">
                  <td className="px-3 py-2">
                    <span className="font-semibold text-white">{g.name}</span>
                    <span className="block text-xs text-white/40">
                      {EMOJI[g.type]} {t(`goals.type.${g.type}`)}
                    </span>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-white/70">{g.target.toLocaleString(lang)}</td>
                  <td className="px-3 py-2 text-white/70">{g.reachedAt ? new Date(g.reachedAt).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                  <td className="px-3 py-2 text-white/80">{g.closedByName ?? <span className="text-white/40">{t("goals.v2.together")}</span>}</td>
                  <td className="px-3 py-2 text-white/70">{took ? t("goals.v2.nDays", { count: took }) : "—"}</td>
                  <td className="px-3 py-2 text-white/70">{rewardLabel(g.rewardMultiplier, g.rewardDays, t, g.rewardNote)}</td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" disabled={full} onClick={() => onAgain(g)} title={full ? t("goals.v2.fullHint") : undefined} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-white/80 hover:bg-white/5 disabled:opacity-40">
                      {t("goals.v2.again")}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
