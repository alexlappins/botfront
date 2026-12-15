import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Loader2, Save } from "lucide-react"

import {
  fetchTicketPreview,
  getServerGoal,
  saveServerGoal,
  type ServerGoal,
  type ServerGoalResponse,
  type TicketState,
} from "@/lib/api"
import { cn } from "@/lib/utils"

const STATES: TicketState[] = ["normal", "last_step", "gold", "lucky", "back", "bye"]

const inputCls =
  "w-full rounded-lg border border-white/10 bg-[#0e0e18] px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"

/** Server goal + welcome-ticket options, with a live preview of every ticket state. */
export function TicketGoalTab({ guildId }: { guildId: string }) {
  const { t } = useTranslation()
  const [data, setData] = useState<ServerGoalResponse | null>(null)
  const [form, setForm] = useState<ServerGoal | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)

  const [state, setState] = useState<TicketState>("normal")
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setData(null)
    setForm(null)
    setLoadError(null)
    getServerGoal(guildId)
      .then((r) => {
        if (!alive) return
        setData(r)
        setForm(r.goal)
      })
      .catch((e) => {
        if (alive) setLoadError(e instanceof Error ? e.message : t("welcome.goal.loadError"))
      })
    return () => {
      alive = false
    }
  }, [guildId])

  // Debounced live preview drawn by the bot itself.
  useEffect(() => {
    if (!form) return
    let alive = true
    const handle = setTimeout(() => {
      setPreviewLoading(true)
      setPreviewError(null)
      fetchTicketPreview(guildId, form, state)
        .then((blob) => {
          if (!alive) return
          const url = URL.createObjectURL(blob)
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return url
          })
        })
        .catch((e) => {
          if (alive) setPreviewError(e instanceof Error ? e.message : t("welcome.goal.previewError"))
        })
        .finally(() => {
          if (alive) setPreviewLoading(false)
        })
    }, 500)
    return () => {
      alive = false
      clearTimeout(handle)
    }
  }, [guildId, form, state])

  if (loadError) {
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        {loadError}
      </div>
    )
  }
  if (!form || !data) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const set = (patch: Partial<ServerGoal>) => {
    setFlash(null)
    setForm({ ...form, ...patch })
  }
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
  const now = form.type === "boosts" ? data.current.boosts : data.current.members
  const dirty = JSON.stringify(form) !== JSON.stringify(data.goal)

  async function save() {
    if (!form) return
    setSaving(true)
    setFlash(null)
    try {
      const r = await saveServerGoal(guildId, form)
      setData(r)
      setForm(r.goal)
      setFlash({ ok: true, text: t("welcome.goal.saved") })
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : "Error" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="rounded-2xl bg-[#11111c] border border-white/5 p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-white">{t("welcome.goal.title")}</h2>
          <p className="text-sm text-white/50 mt-1">{t("welcome.goal.desc")}</p>
        </div>

        <label className="flex items-center justify-between gap-4">
          <span className="text-sm text-white/80">{t("welcome.goal.enabled")}</span>
          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            onClick={() => set({ enabled: !form.enabled })}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
              form.enabled ? "bg-violet-500" : "bg-white/15",
            )}
          >
            <span
              className={cn(
                "inline-block h-5 w-5 transform rounded-full bg-white transition-transform",
                form.enabled ? "translate-x-5" : "translate-x-0.5",
              )}
            />
          </button>
        </label>

        <div className={cn("grid grid-cols-2 gap-3", !form.enabled && "opacity-50")}>
          <Field label={t("welcome.goal.type")}>
            <select
              value={form.type}
              onChange={(e) => set({ type: e.target.value === "boosts" ? "boosts" : "members" })}
              className={inputCls}
            >
              <option value="members">{t("welcome.goal.members")}</option>
              <option value="boosts">{t("welcome.goal.boosts")}</option>
            </select>
          </Field>
          <Field label={t("welcome.goal.target")} hint={t("welcome.goal.now", { n: now.toLocaleString() })}>
            <input
              type="number"
              min={0}
              value={form.target}
              onChange={(e) => set({ target: num(e.target.value) })}
              className={inputCls}
            />
          </Field>
          <div className="col-span-2">
            <Field
              label={t("welcome.goal.caption")}
              hint={t("welcome.goal.captionHint", { n: form.target.toLocaleString() })}
            >
              <input
                type="text"
                maxLength={40}
                value={form.title ?? ""}
                onChange={(e) => set({ title: e.target.value || null })}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={t("welcome.goal.autoStep")} hint={t("welcome.goal.autoStepHint")}>
              <input
                type="number"
                min={0}
                value={form.autoStep}
                onChange={(e) => set({ autoStep: num(e.target.value) })}
                className={inputCls}
              />
            </Field>
          </div>
        </div>

        <div className="border-t border-white/5 pt-4 space-y-3">
          <Field label={t("welcome.goal.jubilee")} hint={t("welcome.goal.jubileeHint")}>
            <input
              type="number"
              min={0}
              value={form.jubileeStep}
              onChange={(e) => set({ jubileeStep: num(e.target.value) })}
              className={inputCls}
            />
          </Field>
          <Field label={t("welcome.goal.style")} hint={t("welcome.goal.styleHint")}>
            <select
              value={form.welcomeCardStyle}
              onChange={(e) => set({ welcomeCardStyle: e.target.value as ServerGoal["welcomeCardStyle"] })}
              className={inputCls}
            >
              <option value="auto">{t("welcome.goal.styleAuto")}</option>
              <option value="ticket">{t("welcome.goal.styleTicket")}</option>
              <option value="classic">{t("welcome.goal.styleClassic")}</option>
            </select>
          </Field>
        </div>

        <div className="border-t border-white/5 pt-4">
          <label className="flex items-center justify-between gap-4">
            <span className="text-sm text-white/80">{t("welcome.goal.animated")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={form.animated}
              onClick={() => set({ animated: !form.animated })}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
                form.animated ? "bg-violet-500" : "bg-white/15",
              )}
            >
              <span
                className={cn(
                  "inline-block h-5 w-5 transform rounded-full bg-white transition-transform",
                  form.animated ? "translate-x-5" : "translate-x-0.5",
                )}
              />
            </button>
          </label>
          <span className="mt-1.5 block text-[11px] leading-snug text-white/40">{t("welcome.goal.animatedHint")}</span>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t("welcome.goal.save")}
          </button>
          {flash && (
            <span className={cn("text-xs", flash.ok ? "text-emerald-400" : "text-red-400")}>{flash.text}</span>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-[#11111c] border border-white/5 p-5 space-y-3 self-start">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-white/80">{t("welcome.goal.preview")}</p>
          {previewLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-white/40" />}
        </div>
        <div className="flex flex-wrap gap-2">
          {STATES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setState(s)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                state === s
                  ? "border-violet-500 bg-violet-500/20 text-white"
                  : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white/90",
              )}
            >
              {t(`welcome.goal.st.${s}`)}
            </button>
          ))}
        </div>
        <div className="rounded-xl overflow-hidden bg-[#0e0e18] border border-white/5 min-h-[120px] flex items-center justify-center">
          {previewError ? (
            <p className="text-xs text-red-400 p-4">{previewError}</p>
          ) : previewUrl ? (
            <img src={previewUrl} alt="Welcome ticket preview" className="w-full block" />
          ) : (
            <Loader2 className="h-5 w-5 animate-spin text-white/40" />
          )}
        </div>
      </div>
    </div>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-white/70">{label}</span>
      {children}
      {hint && <span className="block text-[11px] leading-snug text-white/40">{hint}</span>}
    </label>
  )
}
