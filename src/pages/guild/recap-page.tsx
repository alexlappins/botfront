import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, CalendarRange, Check, Loader2, Send, Undo2, Wand2, X } from "lucide-react"

import { ApiError, getChannels, getRecap, recapPreview, saveRecap, sendRecap, type Channel, type RecapSettingsWire, type RecapState } from "@/lib/api"
import { btnGhost, fieldCls } from "@/lib/platform-ui"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { cn } from "@/lib/utils"
import { ChannelPick, DiscordPreview, Row, Section, Seg } from "@/components/platform-bits"
import { HelpLink } from "@/components/help-link"
import { PremiumChip, usePremiumModal } from "@/components/premium"

/** Weekly recap: one card a week about streams, the best video and the community. */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const errText = (e: unknown) => (e instanceof Error ? e.message : "Error")
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

export function RecapPage() {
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
  const [st, setSt] = useState<RecapState | null>(null)
  const [s, setS] = useState<RecapSettingsWire | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [img, setImg] = useState<{ url: string | null; failed: boolean; sample: boolean }>({ url: null, failed: false, sample: false })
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
    Promise.all([getRecap(guildId), getChannels(guildId).catch(() => [] as Channel[])])
      .then(([d, ch]) => {
        if (!alive) return
        setSt(d)
        setS(d.settings)
        setChannels(ch)
      })
      .catch((e) => alive && setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t("common.noAccess") : errText(e)))
    return () => {
      alive = false
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])
  // The week depends on the time zone, so a saved change redraws the card.
  const tz = st?.settings.tz
  useEffect(() => {
    if (!tz) return
    let alive = true
    recapPreview(guildId)
      .then(({ blob, sample }) => alive && setImg({ url: URL.createObjectURL(blob), failed: false, sample }))
      .catch(() => alive && setImg({ url: null, failed: true, sample: false }))
    return () => {
      alive = false
    }
  }, [guildId, tz])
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
  const set = (p: Partial<RecapSettingsWire>) => {
    setFlash((x) => (x && x.ok ? null : x))
    setS((x) => (x ? { ...x, ...p } : x))
  }
  const textCh = channels.filter((c) => c.type === 0 || c.type === 5)
  const chName = textCh.find((c) => c.id === s.channelId)?.name
  const zoneList = zones.includes(s.tz) ? zones : [s.tz, ...zones]
  // 4 January 2026 is a Sunday.
  const dayName = (d: number) => new Date(Date.UTC(2026, 0, 4 + d)).toLocaleDateString(i18n.language, { weekday: "long", timeZone: "UTC" })

  async function save() {
    if (busy) return
    if (s!.enabled && !s!.channelId) return say(false, t("recap.err.channel"))
    setBusy("save")
    try {
      const patch: Partial<RecapSettingsWire> = {}
      for (const k of Object.keys(s!) as (keyof RecapSettingsWire)[]) if (!same(s![k], st!.settings[k])) (patch as Record<string, unknown>)[k] = s![k]
      const d = await saveRecap(guildId, patch)
      setSt(d)
      setS(d.settings)
      say(true, t("polls.saved"))
    } catch (e) {
      say(false, errText(e))
    } finally {
      setBusy(null)
    }
  }
  async function send() {
    if (busy) return
    setBusy("send")
    try {
      await sendRecap(guildId)
      say(true, t("recap.sent", { ch: textCh.find((c) => c.id === st!.settings.channelId)?.name ?? "" }))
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
            <CalendarRange className="h-7 w-7 text-violet-400" />
            {t("recap.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("recap.sub")}</p>
          <HelpLink to="weekly-recap" />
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
          {t(st.channelProblem === "gone" ? "recap.gone" : `birthdays.problem.${st.channelProblem}`)}
        </p>
      )}

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          <Section title={t("recap.where")}>
            <Row>
              {t("birthdays.channel")}
              <ChannelPick value={s.channelId} onChange={(v) => set({ channelId: v })} list={textCh} none={t("tiktok.pickChannel")} label={t("birthdays.channel")} />
            </Row>
            <Row>
              {t("birthdays.zone")}
              <select aria-label={t("birthdays.zone")} className={cn(fieldCls, "w-56")} value={s.tz} onChange={(e) => set({ tz: e.target.value })}>
                {zoneList.map((z) => (
                  <option key={z} value={z}>
                    {z.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </Row>
            {st.premium ? (
              <Row>
                {t("recap.when")}
                <select aria-label={t("recap.day")} className={cn(fieldCls, "w-40")} value={s.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <option key={d} value={d}>
                      {dayName(d)}
                    </option>
                  ))}
                </select>
                <select aria-label={t("birthdays.hour")} className={cn(fieldCls, "w-24")} value={s.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, "0")}:00
                    </option>
                  ))}
                </select>
              </Row>
            ) : (
              <button type="button" onClick={openPremium} className="flex flex-wrap items-center gap-2 text-left text-sm text-white/75 hover:text-white">
                {t("recap.freeWhen", { day: dayName(1) })} <PremiumChip />
              </button>
            )}
            <p className="text-xs text-white/45">{t("recap.whenHint")}</p>
            <button type="button" onClick={() => void send()} disabled={!!busy || !st.settings.channelId || dirty} title={dirty || !st.settings.channelId ? t("recap.saveFirst") : undefined} className={btnGhost}>
              {busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {t("recap.send")}
            </button>
          </Section>

          <Section title={t("recap.what")}>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-white/70">
              {(["twitch", "top", "youtube", "server"] as const).map((k) => (
                <li key={k}>{t(`recap.row.${k}`)}</li>
              ))}
              <li>
                {t("recap.row.compare")} {!st.premium && <PremiumChip />}
              </li>
            </ul>
            <p className="text-xs text-white/45">{t("recap.quiet")}</p>
          </Section>
        </div>

        <aside className="lc-msg-preview min-w-0 space-y-2">
          <p className="text-sm font-semibold text-white">{t("tiktok.pv.title")}</p>
          <DiscordPreview
            channel={chName ?? "general"}
            text={
              <>
                📅 <b style={{ color: "#f2f3f5" }}>Week in review</b>
              </>
            }
            img={img.url}
            alt={t("recap.title")}
            failed={img.failed ? t("tiktok.pv.fail") : null}
            buttons={[]}
          />
          <p className="text-xs leading-relaxed text-white/45">{t(img.sample ? "recap.pvSample" : "recap.pvReal")}</p>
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
