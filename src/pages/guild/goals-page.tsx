import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Loader2, Plus, Save, Send, Target, Trash2 } from "lucide-react"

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

const TYPES: GoalType[] = ["members", "boosts", "messages", "voice", "xp", "manual"]
const DEFAULTS: Record<GoalType, { name: string; target: number }> = {
  members: { name: "Road to 100", target: 100 },
  boosts: { name: "10 boosts", target: 10 },
  messages: { name: "10k messages", target: 10000 },
  voice: { name: "100 voice hours", target: 100 },
  xp: { name: "1M server XP", target: 1000000 },
  manual: { name: "Our goal", target: 100 },
}
const REWARDS: { key: string; m: number; d: number }[] = [
  { key: "x2d3", m: 2, d: 3 },
  { key: "x2d7", m: 2, d: 7 },
  { key: "x3d1", m: 3, d: 1 },
  { key: "none", m: 1, d: 0 },
]
const DEADLINES = [0, 30, 60, 90]
const inputCls =
  "w-full box-border rounded-lg border border-white/10 bg-[#0e0e18] px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"

function blank(type: GoalType, members: number): GoalForm {
  const d = DEFAULTS[type]
  // "Road to N": the next round number above the current member count.
  const target = type === "members" ? Math.max(50, Math.ceil((members + 1) / 50) * 50) : d.target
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
  }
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
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <Target className="h-7 w-7 text-violet-400" />
          {t("goals.title")}
          <PremiumChip />
        </h1>
        <p className="text-sm text-white/50 mt-1">{t("goals.sub")}</p>
      </div>
      <PremiumGate>
        <GoalsEditor key={guildId} guildId={guildId} />
      </PremiumGate>
    </div>
  )
}

function GoalsEditor({ guildId }: { guildId: string }) {
  const { t } = useTranslation()
  const [data, setData] = useState<GoalsResponse | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [error, setError] = useState<string | null>(null)
  /** id of the goal being edited, or "new". */
  const [selected, setSelected] = useState<string>("new")
  const [form, setForm] = useState<GoalForm | null>(null)
  const [busy, setBusy] = useState<"save" | "test" | "delete" | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  useEffect(() => {
    let alive = true
    Promise.all([getGoals(guildId), getChannels(guildId).catch(() => []), getGuildRoles(guildId).catch(() => [])])
      .then(([g, c, r]) => {
        if (!alive) return
        setData(g)
        setChannels(c.filter((x) => x.type === 0 || x.type === 5))
        setRoles(r)
        if (g.goals.length) {
          setSelected(g.goals[0].id)
          setForm(fromRow(g.goals[0]))
        } else {
          setForm(blank("members", g.current.members))
        }
      })
      .catch((e) => {
        if (!alive) return
        setError(
          e instanceof ApiError && (e.status === 401 || e.status === 403)
            ? t("common.noAccess")
            : e instanceof Error
              ? e.message
              : t("goals.loadError"),
        )
      })
    return () => {
      alive = false
    }
  }, [guildId])

  // Live card drawn by the bot from the current form values.
  useEffect(() => {
    if (!form) return
    let alive = true
    const handle = setTimeout(() => {
      setPreviewLoading(true)
      fetchGoalPreview(guildId, form)
        .then((blob) => {
          if (!alive) return
          const url = URL.createObjectURL(blob)
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return url
          })
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setPreviewLoading(false)
        })
    }, 500)
    return () => {
      alive = false
      clearTimeout(handle)
    }
  }, [guildId, form])

  const isNew = selected === "new"
  const row = useMemo(() => data?.goals.find((g) => g.id === selected) ?? null, [data, selected])

  if (error) {
    return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  }
  if (!data || !form) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const set = (patch: Partial<GoalForm>) => {
    setFlash(null)
    setForm({ ...form, ...patch })
  }
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
  const full = data.goals.length >= data.limit
  const relative = form.type === "messages" || form.type === "voice" || form.type === "xp"
  const now = form.type === "manual" ? form.manualValue : data.current[form.type]
  const rewardKey = REWARDS.find((r) => r.m === form.rewardMultiplier && r.d === form.rewardDays)?.key ?? "none"

  function pick(id: string) {
    setFlash(null)
    setConfirmDelete(false)
    setSelected(id)
    const g = data!.goals.find((x) => x.id === id)
    setForm(g ? fromRow(g) : blank("members", data!.current.members))
  }
  function startNew(type: GoalType) {
    setFlash(null)
    setConfirmDelete(false)
    setSelected("new")
    setForm(blank(type, data!.current.members))
  }

  async function save() {
    if (!form) return
    setBusy("save")
    setFlash(null)
    try {
      const r = isNew ? await createGoal(guildId, form) : await updateGoal(guildId, selected, form)
      setData(r)
      if (r.id) {
        setSelected(r.id)
        const g = r.goals.find((x) => x.id === r.id)
        if (g) setForm(fromRow(g))
      }
      setFlash({ ok: true, text: t("goals.saved") })
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : "Error" })
    } finally {
      setBusy(null)
    }
  }
  async function test() {
    setBusy("test")
    setFlash(null)
    try {
      await sendGoalTest(guildId, selected)
      setFlash({ ok: true, text: t("goals.testSent") })
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : "Error" })
    } finally {
      setBusy(null)
    }
  }
  async function remove() {
    setBusy("delete")
    try {
      const r = await deleteGoal(guildId, selected)
      setData(r)
      setConfirmDelete(false)
      if (r.goals.length) {
        setSelected(r.goals[0].id)
        setForm(fromRow(r.goals[0]))
      } else {
        setSelected("new")
        setForm(blank("members", r.current.members))
      }
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : "Error" })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      {data.xpBoost && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200">
          {t("goals.boostActive", {
            m: data.xpBoost.multiplier,
            date: new Date(data.xpBoost.until).toLocaleString(),
          })}
        </div>
      )}

      {!full && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-white/50">{t("goals.quick")}</span>
          {(["members", "boosts", "messages", "voice"] as GoalType[]).map((ty) => (
            <button
              key={ty}
              type="button"
              onClick={() => startNew(ty)}
              className="rounded-full border border-dashed border-violet-500/70 bg-violet-500/10 px-3 py-1 text-xs text-violet-100 hover:bg-violet-500/25"
            >
              {t(`goals.quickType.${ty}`)}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 items-start grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] 2xl:grid-cols-[240px_minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* ── list ── */}
        <div className="space-y-2 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
            {t("goals.active")} · {data.goals.length} / {data.limit}
          </p>
          {data.goals.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => pick(g.id)}
              className={cn(
                "w-full text-left rounded-xl border px-3 py-2.5 space-y-1.5 transition-colors",
                selected === g.id
                  ? "border-violet-500/70 bg-violet-500/10"
                  : "border-white/10 bg-white/[0.025] hover:bg-white/[0.05]",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm truncate">{g.name}</span>
                {g.onTicket && (
                  <span className="shrink-0 rounded-full border border-amber-300/50 px-2 text-[10px] font-bold text-amber-200">
                    {t("goals.onTicketBadge")}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-white/50 tabular-nums">
                <span>
                  {t(`goals.type.${g.type}`)} · {g.value.toLocaleString()} / {g.target.toLocaleString()}
                </span>
                <span>{g.pct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-violet-400 to-violet-600" style={{ width: `${g.pct}%` }} />
              </div>
            </button>
          ))}
          <button
            type="button"
            disabled={full}
            onClick={() => startNew("members")}
            className={cn(
              "w-full inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm",
              isNew ? "border-violet-500/70 bg-violet-500/10 text-white" : "border-white/10 bg-white/[0.04] text-white/80",
              full && "opacity-50",
            )}
          >
            <Plus className="h-4 w-4" />
            {t("goals.new")}
          </button>
          {full && <p className="text-[11px] text-white/40">{t("goals.limitHint", { n: data.limit })}</p>}

          {data.history.length > 0 && (
            <>
              <p className="pt-3 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                {t("goals.reached")} · {data.history.length}
              </p>
              {data.history.slice(0, 5).map((g) => (
                <div key={g.id} className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 opacity-75">
                  <p className="text-sm font-semibold truncate">{g.name}</p>
                  <p className="text-xs text-white/50">
                    {g.reachedAt ? new Date(g.reachedAt).toLocaleDateString() : ""}
                    {g.closedByName ? ` · ${g.closedByName}` : ""}
                  </p>
                </div>
              ))}
            </>
          )}
        </div>

        {/* ── editor ── */}
        <div className="space-y-3 min-w-0">
          <Step n={1} title={t("goals.s1")}>
            <Field label={t("goals.typeLabel")}>
              <select
                id="goal-type"
                disabled={!isNew}
                value={form.type}
                onChange={(e) => {
                  const ty = e.target.value as GoalType
                  const b = blank(ty, data.current.members)
                  set({ type: ty, name: b.name, target: b.target, onTicket: b.onTicket })
                }}
                className={cn(inputCls, !isNew && "opacity-60")}
              >
                {TYPES.map((ty) => (
                  <option key={ty} value={ty}>
                    {t(`goals.typeFull.${ty}`)}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-white/50">{t(`goals.typeHelp.${form.type}`)}</p>
          </Step>

          <Step n={2} title={t("goals.s2")}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("goals.name")}>
                <input id="goal-name" maxLength={40} value={form.name} onChange={(e) => set({ name: e.target.value })} className={inputCls} />
              </Field>
              <Field label={t("goals.target")}>
                <input id="goal-target" type="number" min={1} value={form.target} onChange={(e) => set({ target: Math.max(1, num(e.target.value)) })} className={inputCls} />
              </Field>
              {relative && (
                <Field label={t("goals.countFrom")}>
                  <select id="goal-from" disabled={!isNew} value={form.countFrom} onChange={(e) => set({ countFrom: e.target.value === "zero" ? "zero" : "now" })} className={cn(inputCls, !isNew && "opacity-60")}>
                    <option value="now">{t("goals.fromNow")}</option>
                    <option value="zero">{t("goals.fromZero")}</option>
                  </select>
                </Field>
              )}
              {form.type === "manual" && (
                <Field label={t("goals.manualValue")}>
                  <input id="goal-manual" type="number" min={0} value={form.manualValue} onChange={(e) => set({ manualValue: num(e.target.value) })} className={inputCls} />
                </Field>
              )}
              <Field label={t("goals.deadline")}>
                <select id="goal-deadline" value={DEADLINES.includes(form.deadlineDays) ? form.deadlineDays : -1} onChange={(e) => set({ deadlineDays: Math.max(0, Number(e.target.value)) })} className={inputCls}>
                  {!DEADLINES.includes(form.deadlineDays) && <option value={-1}>{t("goals.daysLeft", { n: form.deadlineDays })}</option>}
                  {DEADLINES.map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? t("goals.noDeadline") : t("goals.inDays", { n: d })}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="text-xs text-white/50">
              {form.type === "manual"
                ? t("goals.manualHint")
                : t("goals.nowHint", { n: now.toLocaleString(), unit: t(`goals.unit.${form.type}`) })}
            </p>
          </Step>

          <Step n={3} title={t("goals.s3")}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("goals.rewardAll")}>
                <select
                  id="goal-reward"
                  value={rewardKey}
                  onChange={(e) => {
                    const r = REWARDS.find((x) => x.key === e.target.value) ?? REWARDS[3]
                    set({ rewardMultiplier: r.m, rewardDays: r.d })
                  }}
                  className={inputCls}
                >
                  {REWARDS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {t(`goals.reward.${r.key}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("goals.rewardCloser")}>
                <select id="goal-role" value={form.closerRoleId ?? ""} onChange={(e) => set({ closerRoleId: e.target.value || null })} className={inputCls}>
                  <option value="">{t("goals.noRole")}</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      @{r.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {relative && <p className="text-xs text-white/50">{t("goals.closerHint")}</p>}
          </Step>

          <Step n={4} title={t("goals.s4")}>
            <Field label={t("goals.channel")}>
              <select id="goal-channel" value={form.channelId ?? ""} onChange={(e) => set({ channelId: e.target.value || null })} className={inputCls}>
                <option value="">{t("goals.noChannel")}</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    # {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Toggle label={t("goals.annMilestones")} checked={form.announceMilestones} onChange={(v) => set({ announceMilestones: v })} disabled={!form.channelId} />
            <Toggle label={t("goals.annReached")} checked={form.announceReached} onChange={(v) => set({ announceReached: v })} disabled={!form.channelId} />
            <Toggle label={t("goals.board")} checked={form.boardEnabled} onChange={(v) => set({ boardEnabled: v })} disabled={!form.channelId} />
            <Toggle label={t("goals.onTicket")} checked={form.onTicket} onChange={(v) => set({ onTicket: v })} />
          </Step>

          <Step n={5} title={t("goals.s5")}>
            <Field label={t("goals.after")}>
              <select id="goal-after" value={form.afterReach} onChange={(e) => set({ afterReach: e.target.value === "finish" ? "finish" : "repeat" })} className={inputCls}>
                <option value="repeat">{t("goals.afterRepeat")}</option>
                <option value="finish">{t("goals.afterFinish")}</option>
              </select>
            </Field>
          </Step>

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={save} disabled={busy !== null || !form.name.trim()} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {isNew ? t("goals.create") : t("goals.save")}
            </button>
            {!isNew && (
              <button type="button" onClick={test} disabled={busy !== null || !row?.channelId} className="inline-flex items-center gap-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] px-3 py-2 text-sm text-white disabled:opacity-50">
                {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {t("goals.test")}
              </button>
            )}
            {flash && <span className={cn("text-xs", flash.ok ? "text-emerald-400" : "text-red-400")}>{flash.text}</span>}
            {!isNew &&
              (confirmDelete ? (
                <span className="ml-auto inline-flex items-center gap-2 text-xs text-white/70">
                  {t("goals.deleteAsk")}
                  <button type="button" onClick={remove} disabled={busy !== null} className="rounded-md bg-red-500/80 px-2.5 py-1 text-white">
                    {t("goals.deleteYes")}
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-md bg-white/10 px-2.5 py-1">
                    {t("goals.deleteNo")}
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} className="ml-auto inline-flex items-center gap-1.5 text-xs text-red-300 hover:text-red-200">
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("goals.delete")}
                </button>
              ))}
          </div>
        </div>

        {/* ── preview ── */}
        <div className="rounded-2xl bg-[#11111c] border border-white/5 p-4 space-y-3 min-w-0 lg:col-span-2 2xl:col-span-1 2xl:sticky 2xl:top-20">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">{t("goals.previewTitle")}</p>
            {previewLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-white/40" />}
          </div>
          <div className="rounded-xl overflow-hidden bg-[#0e0e18] border border-white/5 min-h-[100px] flex items-center justify-center">
            {previewUrl ? <img src={previewUrl} alt="Goal card preview" className="w-full block" /> : <Loader2 className="h-5 w-5 animate-spin text-white/40" />}
          </div>
          <ul className="space-y-1.5 text-xs text-white/70">
            <Sum>{t("goals.sumCount", { type: t(`goals.type.${form.type}`).toLowerCase(), n: form.target.toLocaleString() })}</Sum>
            <Sum>{rewardKey === "none" ? t("goals.sumNoReward") : t("goals.sumReward", { r: t(`goals.reward.${rewardKey}`) })}</Sum>
            <Sum>
              {form.channelId && (form.announceMilestones || form.announceReached)
                ? t("goals.sumAnn", {
                    list: [form.announceMilestones && t("goals.sumAnn5090"), form.announceReached && t("goals.sumAnnWin")].filter(Boolean).join(", "),
                  })
                : t("goals.sumNoAnn")}
            </Sum>
            {form.channelId && form.boardEnabled && <Sum>{t("goals.sumBoard")}</Sum>}
            {form.onTicket && <Sum>{t("goals.sumTicket")}</Sum>}
          </ul>
          <p className="text-[11px] text-white/40">{t("goals.commandsHint")}</p>
        </div>
      </div>
    </div>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 rounded-2xl bg-[#11111c] border border-white/5 p-4">
      <div className="h-7 w-7 rounded-full bg-violet-500/25 border border-violet-500/70 grid place-items-center text-[13px] font-bold">{n}</div>
      <div className="space-y-2.5 min-w-0">
        <h2 className="text-[15px] font-semibold mt-0.5">{title}</h2>
        {children}
      </div>
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5 min-w-0">
      <span className="text-xs font-medium text-white/70">{label}</span>
      {children}
    </label>
  )
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-4", disabled && "opacity-45")}>
      <span className="text-sm text-white/80 min-w-0">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors", checked && !disabled ? "bg-violet-500" : "bg-white/15")}
      >
        <span className={cn("inline-block h-5 w-5 transform rounded-full bg-white transition-transform", checked && !disabled ? "translate-x-5" : "translate-x-0.5")} />
      </button>
    </div>
  )
}

function Sum({ children }: { children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[14px_minmax(0,1fr)] gap-2">
      <span className="text-emerald-300 font-bold">✓</span>
      <span>{children}</span>
    </li>
  )
}
