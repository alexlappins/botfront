import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, Cake, Check, Loader2, Send, Undo2, Wand2, X } from "lucide-react"

import { ApiError, birthdayPreview, getBirthdays, getChannels, inviteBirthdays, saveBirthdays, type BirthdaySettingsWire, type BirthdaysState, type Channel } from "@/lib/api"
import { btnGhost, fieldCls } from "@/lib/platform-ui"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { ChannelPick, DiscordPreview, Row, Section, Seg } from "@/components/platform-bits"
import { HelpLink } from "@/components/help-link"
import { PremiumChip, usePremiumModal } from "@/components/premium"

/** Birthdays: members save the date themselves, the page only decides where, when and how to greet. */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

export function BirthdaysPage() {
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
  const { t, i18n } = useTranslation()
  const openPremium = usePremiumModal()
  const [st, setSt] = useState<BirthdaysState | null>(null)
  const [s, setS] = useState<BirthdaySettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [img, setImg] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const zones = useMemo(() => {
    const list = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []
    return [...new Set(["UTC", localZone(), ...list])]
  }, [])

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setFlash(null), 8000)
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([getBirthdays(guildId), getChannels(guildId).catch(() => [] as Channel[])])
      .then(([d, ch]) => {
        if (!alive) return
        setSt(d)
        setS(d.settings)
        setChannels(ch)
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : errText(e)))
    birthdayPreview(guildId)
      .then((b) => alive && setImg({ url: URL.createObjectURL(b), failed: false }))
      .catch(() => alive && setImg({ url: null, failed: true }))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])
  useEffect(() => () => void (img.url && URL.revokeObjectURL(img.url)), [img.url])

  if (error) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
  if (!st || !s) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    )
  }

  const dirty = !same(s, st.settings)
  const set = (p: Partial<BirthdaySettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = textCh.find((c) => c.id === s.channelId)?.name
  const zoneList = zones.includes(s.tz) ? zones : [s.tz, ...zones]
  const dateName = (day: number, month: number) => new Date(Date.UTC(2024, month - 1, day)).toLocaleDateString(i18n.language, { day: "numeric", month: "long", timeZone: "UTC" })

  async function save() {
    if (busy) return
    if (s!.enabled && !s!.channelId) return say(false, t("birthdays.err.channel"))
    setBusy("save")
    try {
      const patch: Partial<BirthdaySettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof BirthdaySettingsWire)[]) if (!same(s![k], st!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const d = await saveBirthdays(guildId, patch)
      setSt(d)
      setS(d.settings)
      say(true, t("polls.saved"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }
  async function invite() {
    if (busy) return
    setBusy("invite")
    try {
      await inviteBirthdays(guildId)
      say(true, t("birthdays.invite.ok"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Cake className="h-7 w-7 text-violet-400" />
            {t("birthdays.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("birthdays.sub")}</p>
          <HelpLink to="birthdays" />
        </div>
        <Seg
          value={s.enabled ? "on" : "off"}
          options={[
            { v: "off", label: t("common.switchOff") },
            { v: "on", label: t("common.switchOn") },
          ]}
          onChange={(v) => set({ enabled: v === "on", ...(v === "on" && !st.settings.enabled && s.tz === "UTC" ? { tz: localZone() } : {}) })}
        />
      </div>

      {st.settings.enabled && st.channelProblem && (
        <p className="flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {t(`birthdays.problem.${st.channelProblem}`)}
        </p>
      )}

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          <Section title={t("birthdays.greet.title")}>
            <Row>
              {t("birthdays.channel")}
              <ChannelPick value={s.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("birthdays.channel")} />
            </Row>
            <Row>
              {t("birthdays.hour")}
              <select aria-label={t("birthdays.hour")} className={cn(fieldCls, "w-24")} value={s.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
              <select aria-label={t("birthdays.zone")} className={cn(fieldCls, "w-56")} value={s.tz} onChange={(e) => set({ tz: e.target.value })}>
                {zoneList.map((z) => (
                  <option key={z} value={z}>
                    {z.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </Row>
            <Row>
              {t("birthdays.role")}
              <select aria-label={t("birthdays.role")} className={cn(fieldCls, "w-56")} value={s.roleId ?? ""} onChange={(e) => set({ roleId: e.target.value || null })}>
                <option value="">{t("birthdays.noRole")}</option>
                {st.roles.map((r) => (
                  <option key={r.id} value={r.id} disabled={!!r.problem}>
                    @{r.name}
                    {r.problem ? ` (${t(`birthdays.roleProblem.${r.problem}`)})` : ""}
                  </option>
                ))}
              </select>
            </Row>
            <p className="text-xs text-white/45">{t("birthdays.roleHint")}</p>
          </Section>

          <Section title={t("birthdays.own.title")} chip={!st.premium}>
            <textarea aria-label={t("birthdays.own.title")} readOnly={!st.premium} onClick={() => !st.premium && openPremium()} className={cn(fieldCls, "min-h-[72px] w-full", !st.premium && "cursor-pointer opacity-60")} maxLength={1000} value={s.text} onChange={(e) => set({ text: e.target.value })} />
            <p className="text-xs text-white/45">{t("birthdays.own.hint")}</p>
            <Row>
              {t("birthdays.xp")}
              <input type="number" min={0} max={10000} step={50} aria-label={t("birthdays.xp")} readOnly={!st.premium} onClick={() => !st.premium && openPremium()} className={cn(fieldCls, "w-28", !st.premium && "cursor-pointer opacity-60")} value={s.xpGift} onChange={(e) => set({ xpGift: Math.min(10000, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} />
              XP {!st.premium && <PremiumChip />}
            </Row>
            <p className="text-xs text-white/45">{t("birthdays.xpHint")}</p>
          </Section>

          <Section title={t("birthdays.people.title")} sub={t("birthdays.people.count", { n: st.count })}>
            <p className="text-sm text-white/65">{t("birthdays.people.text")}</p>
            <button type="button" onClick={() => void invite()} disabled={!!busy || !st.settings.enabled || dirty} title={dirty || !st.settings.enabled ? t("birthdays.invite.first") : undefined} className={btnGhost}>
              {busy === "invite" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {t("birthdays.invite.go")}
            </button>
            {st.next.length > 0 && (
              <ul className="space-y-1.5">
                {st.next.map((n, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
                    {n.avatarUrl ? <img src={n.avatarUrl} alt="" className="h-7 w-7 rounded-full" /> : <span className="grid h-7 w-7 place-items-center rounded-full bg-violet-500/40 text-xs">?</span>}
                    <span className="min-w-0 flex-1 truncate text-white">{n.name ?? t("birthdays.people.left")}</span>
                    <span className="shrink-0 text-white/60">{n.days === 0 ? t("birthdays.today") : dateName(n.day, n.month)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          <DiscordPreview
            channel={chName ?? "general"}
            text={(s.text.includes("{user}") ? s.text : `{user} ${s.text}`).replaceAll("{user}", "@you").replaceAll("{server}", "your server")}
            img={img.url}
            alt={t("birthdays.title")}
            failed={img.failed ? t("tiktok.pv.fail") : null}
            buttons={[]}
          />
          <p className="text-xs leading-relaxed text-white/45">{t("birthdays.pvHint")}</p>
        </aside>
      </div>

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : "text-amber-300")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />}
              <span className="min-w-0">{flash ? flash.text : t("giveaways.dirty")}</span>
            </span>
            {dirty && (
              <>
                <button type="button" onClick={() => setS(st.settings)} disabled={!!busy} className={btnGhost}>
                  <Undo2 className="h-4 w-4" />
                  {t("giveaways.undo")}
                </button>
                <button type="button" onClick={() => void save()} disabled={!!busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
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
