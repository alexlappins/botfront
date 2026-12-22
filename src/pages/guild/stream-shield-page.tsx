import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Check, Loader2, Radio, Undo2, Wand2, X } from "lucide-react"
import { Link } from "react-router-dom"

import { ApiError, getChannels, getSecurityOverview, updateSecuritySettings, type Channel, type SecuritySettingsWire } from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { PremiumChip, PremiumGate } from "@/components/premium"
import { cn } from "@/lib/utils"

/**
 * Stream Shield: stricter protection only while the owner is live.
 * The settings live in security_settings (same API as the Security page) —
 * this page only edits the shield* fields, so it can't touch other rules.
 */
type Form = {
  on: boolean
  post: boolean
  ch: string | null
  slowOn: boolean
  slowSec: number
  slowChs: string[]
  ageOn: boolean
  ageDays: number
  x2: boolean
  linksOn: boolean
  linksH: number
}

const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isText = (c: Channel) => c.type === 0 || c.type === 5
const inRange = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max

function formOf(s: SecuritySettingsWire): Form {
  const h = s.shieldNewcomerLinksHours ?? 0
  return {
    on: s.shieldEnabled,
    post: s.shieldPostAnnouncements,
    ch: s.shieldChannelId,
    slowOn: s.shieldSlowmodeEnabled,
    slowSec: s.shieldSlowmodeSeconds,
    slowChs: s.shieldSlowmodeChannels ?? [],
    ageOn: s.shieldAgeFilterEnabled,
    ageDays: s.shieldAgeFilterDays,
    x2: !!s.shieldModDoubleWeight,
    linksOn: h > 0,
    linksH: h > 0 ? h : 24,
  }
}

function patchOf(f: Form, b: Form): Partial<SecuritySettingsWire> {
  const p: Partial<SecuritySettingsWire> = {}
  if (f.on !== b.on) p.shieldEnabled = f.on
  if (f.post !== b.post) p.shieldPostAnnouncements = f.post
  if (f.ch !== b.ch) p.shieldChannelId = f.ch
  if (f.slowOn !== b.slowOn) p.shieldSlowmodeEnabled = f.slowOn
  if (f.slowSec !== b.slowSec) p.shieldSlowmodeSeconds = f.slowSec
  if (!same(f.slowChs, b.slowChs)) p.shieldSlowmodeChannels = f.slowChs
  if (f.ageOn !== b.ageOn) p.shieldAgeFilterEnabled = f.ageOn
  if (f.ageDays !== b.ageDays) p.shieldAgeFilterDays = f.ageDays
  if (f.x2 !== b.x2) p.shieldModDoubleWeight = f.x2
  if (f.linksOn !== b.linksOn || (f.linksOn && f.linksH !== b.linksH)) p.shieldNewcomerLinksHours = f.linksOn ? f.linksH : 0
  return p
}

export function StreamShieldPage() {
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
          <Radio className="h-7 w-7 text-violet-400" />
          Stream Shield
          <PremiumChip />
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-white/50">{t("streamShield.sub")}</p>
      </div>
      <PremiumGate>
        <ShieldEditor key={guildId} guildId={guildId} />
      </PremiumGate>
    </div>
  )
}

function ShieldEditor({ guildId }: { guildId: string }) {
  const { t } = useTranslation()
  const [form, setForm] = useState<Form | null>(null)
  const [base, setBase] = useState<Form | null>(null)
  const [live, setLive] = useState(false)
  const [channels, setChannels] = useState<Channel[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let alive = true
    Promise.all([getSecurityOverview(guildId), getChannels(guildId).catch(() => [] as Channel[])])
      .then(([ov, ch]) => {
        if (!alive) return
        const f = formOf(ov.settings)
        setForm(f)
        setBase(f)
        setLive(ov.shieldActive)
        setChannels(ch.filter(isText))
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : e instanceof Error ? e.message : "Error"))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 6000)
  }

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!form || !base) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const f = form
  const dirty = !same(form, base)
  const set = (p: Partial<Form>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setForm((x) => (x ? { ...x, ...p } : x))
  }

  async function save() {
    if (busy) return
    const problems: string[] = []
    if (f.on && f.slowOn && !inRange(f.slowSec, 1, 21600)) problems.push(t("security.v2.err.shieldSlow"))
    if (f.on && f.slowOn && f.slowChs.length === 0) problems.push(t("security.v2.err.shieldChannels"))
    if (f.on && f.ageOn && !inRange(f.ageDays, 1, 90)) problems.push(t("security.v2.err.shieldAge"))
    if (f.on && f.linksOn && !inRange(f.linksH, 1, 168)) problems.push(t("security.v2.err.shieldNewLinks"))
    if (problems.length) return say(false, problems[0])
    setBusy(true)
    try {
      const saved = formOf(await updateSecuritySettings(guildId, patchOf(f, base!)))
      setForm(saved)
      setBase(saved)
      say(true, t("streamShield.saved"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border p-4", f.on ? "border-violet-400/25 bg-violet-500/[0.06]" : "border-white/5 bg-[#11111c]")}>
        <Switch checked={f.on} onChange={(on) => set({ on })} label="Stream Shield" />
        <div className="min-w-0 flex-1">
          <b className="block text-sm text-white">{f.on ? t("streamShield.on") : t("streamShield.off")}</b>
          <span className="block text-xs text-white/50">{t("security.v2.shield.trigger")}</span>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", live ? "bg-red-500/20 text-red-200" : "bg-white/5 text-white/50")}>
          <span className={cn("h-2 w-2 rounded-full", live ? "animate-pulse bg-red-400" : "bg-white/30")} />
          {live ? t("streamShield.live") : t("streamShield.idle")}
        </span>
      </div>

      {f.on && (
        <>
          <Section title={t("streamShield.when")}>
            <p className="text-sm text-white/70">{t("streamShield.whenText")}</p>
            <Link to="/twitch" className="inline-block text-xs font-semibold text-amber-300 underline underline-offset-2">
              {t("streamShield.twitchLink")}
            </Link>
          </Section>

          <Section title={t("streamShield.announce")}>
            <Row>
              <Switch checked={f.post} onChange={(post) => set({ post })} label={t("security.v2.shield.post")} />
              {t("security.v2.shield.post")}
              {f.post && (
                <select aria-label={t("security.v2.shield.post")} className={cn(fieldCls, "w-56 py-1.5")} value={f.ch ?? ""} onChange={(e) => set({ ch: e.target.value || null })}>
                  <option value="">{t("security.v2.shield.postNone")}</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      # {c.name}
                    </option>
                  ))}
                </select>
              )}
            </Row>
            {f.post && !f.ch ? <p className="text-xs text-amber-300/80">{t("streamShield.noChannel")}</p> : <p className="text-xs text-white/40">{t("streamShield.announceHint")}</p>}
          </Section>

          <Section title={t("streamShield.rules")}>
            <Row>
              <Switch checked={f.slowOn} onChange={(slowOn) => set({ slowOn })} label={t("security.v2.shield.slow")} />
              {t("security.v2.shield.slow")}
              {f.slowOn && (
                <>
                  <Num value={f.slowSec} min={1} max={21600} onChange={(slowSec) => set({ slowSec })} label={t("security.v2.shield.slow")} />
                  <span className="text-xs text-white/45">{t("security.v2.shield.slowIn")}</span>
                </>
              )}
            </Row>
            {f.slowOn && (
              <div className="flex flex-wrap gap-1.5">
                {channels.map((c) => {
                  const on = f.slowChs.includes(c.id)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ slowChs: on ? f.slowChs.filter((x) => x !== c.id) : [...f.slowChs, c.id] })}
                      className={cn("max-w-[220px] truncate rounded-full border px-2.5 py-1 text-xs", on ? "border-amber-300/70 bg-amber-300/10 text-white" : "border-white/15 text-white/60 hover:text-white")}
                    >
                      # {c.name}
                    </button>
                  )
                })}
              </div>
            )}
            <Row>
              <Switch checked={f.ageOn} onChange={(ageOn) => set({ ageOn })} label={t("security.v2.shield.age")} />
              {t("security.v2.shield.age")}
              {f.ageOn && (
                <>
                  <Num value={f.ageDays} min={1} max={90} onChange={(ageDays) => set({ ageDays })} label={t("security.v2.shield.age")} />
                  <span className="text-xs text-white/45">{t("security.v2.daysShort")}</span>
                </>
              )}
            </Row>
          </Section>

          <Section title={t("security.v2.shield.modTitle")}>
            <Row>
              <Switch checked={f.x2} onChange={(x2) => set({ x2 })} label={t("security.v2.shield.modX2")} />
              {t("security.v2.shield.modX2")}
            </Row>
            <Row>
              <Switch checked={f.linksOn} onChange={(linksOn) => set({ linksOn })} label={t("security.v2.shield.newLinks")} />
              {t("security.v2.shield.newLinks")}
              {f.linksOn && (
                <>
                  <Num value={f.linksH} min={1} max={168} onChange={(linksH) => set({ linksH })} label={t("security.v2.shield.newLinks")} />
                  <span className="text-xs text-white/45">{t("security.v2.shield.hoursShort")}</span>
                </>
              )}
            </Row>
            <p className="text-xs text-white/40">
              {t("security.v2.shield.modHint")}{" "}
              <Link to="/moderation" className="font-semibold text-amber-300 underline underline-offset-2">
                {t("streamShield.modLink")}
              </Link>
            </p>
          </Section>
        </>
      )}

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : "text-amber-300")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
              <span className="min-w-0">{flash ? flash.text : t("streamShield.dirty")}</span>
            </span>
            <button type="button" onClick={() => setForm(base)} disabled={!dirty || busy} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
              {t("streamShield.undo")}
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("streamShield.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="text-base font-semibold text-white">{title}</h2>
      {children}
    </section>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">{children}</div>
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-amber-300" : "bg-white/15")}>
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function Num({ value, onChange, min, max, label }: { value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return <input type="number" aria-label={label} className={cn(fieldCls, "w-24 py-1.5")} value={value} min={min} max={max} onChange={(e) => onChange(Math.round(Number(e.target.value)))} />
}
