import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, Bot, Check, Loader2, Send, Undo2, Upload, Wand2, X } from "lucide-react"
import {
  ApiError,
  getBotPersonalization,
  getChannels,
  previewBotPersonalization,
  saveBotPersonalization,
  uploadFile,
  type BotPersonalizationSettings,
  type Channel,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, PremiumGate } from "@/components/premium"
import { WordSwitch } from "@/components/word-switch"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"
import { BOT_AVATAR } from "@/lib/bot-avatar"

/**
 * Bot personalization: the bot posts on this server under the owner's name and
 * avatar (via webhooks, Premium). Name rules mirror validateCustomBotName() in
 * the bot. Without an own avatar the bot sends with the Level UP avatar. The
 * "where it applies" lists mirror the senders that call sendBotMessage().
 */

const AVATAR_MAX_BYTES = 256 * 1024
const AVATAR_MIN_SIZE = 128
const AVATAR_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/gif"])
const fieldCls = "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"

type Form = { enabled: boolean; name: string; avatar: string }

/** Same rules as the bot (validateCustomBotName); returns an i18n key + params. */
function nameProblem(raw: string): { key: string; bad?: string } | null {
  const name = raw.trim()
  if (name.length < 2 || name.length > 32) return { key: "length" }
  const lower = name.toLowerCase()
  for (const bad of ["discord", "@everyone", "@here"]) if (lower.includes(bad)) return { key: "word", bad }
  if (["mee6", "dyno", "probot", "carlbot"].includes(lower.replace(/[\s_-]/g, ""))) return { key: "imitate" }
  if (/[✓✔✅☑]/u.test(name)) return { key: "check" }
  return null
}

export function PersonalizationPage() {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()
  const { premium } = usePremium()
  const [data, setData] = useState<BotPersonalizationSettings | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [base, setBase] = useState<Form | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text })
    if (ok) window.setTimeout(() => setFlash((x) => (x?.text === text ? null : x)), 3500)
  }, [])

  const load = useCallback(async () => {
    if (!guildId) return
    try {
      const [s, ch] = await Promise.all([getBotPersonalization(guildId), getChannels(guildId).catch(() => [] as Channel[])])
      setData(s)
      setChannels(ch)
      const f = { enabled: s.enabled, name: s.customName ?? "", avatar: s.customAvatarUrl ?? "" }
      setBase(f)
      setForm(f)
      setError(null)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(t("common.noAccess"))
      else setError(e instanceof Error ? e.message : t("personalization.loadError"))
    } finally {
      setLoading(false)
    }
  }, [guildId, t])

  useEffect(() => {
    setLoading(true)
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
  const dirty = Boolean(f && b && (f.enabled !== b.enabled || f.name.trim() !== b.name.trim() || f.avatar !== b.avatar))
  const problem = f && f.name.trim() ? nameProblem(f.name) : null
  const problemText = problem ? t(`personalization.v2.nameErr.${problem.key}`, { bad: problem.bad }) : ""
  const set = (p: Partial<Form>) => {
    setForm((x) => (x ? { ...x, ...p } : x))
    setFlash((x) => (x?.ok ? null : x))
  }

  async function save() {
    if (!f || !b || !guildId) return
    if (problem) {
      say(false, problemText)
      return
    }
    if (f.enabled && !f.name.trim()) {
      say(false, t("personalization.v2.needName"))
      return
    }
    setSaving(true)
    setFlash(null)
    try {
      const body: { enabled?: boolean; customName?: string | null; customAvatarUrl?: string | null } = {}
      if (f.enabled !== b.enabled) body.enabled = f.enabled
      if (f.name.trim() !== b.name.trim()) body.customName = f.name.trim() || null
      if (f.avatar !== b.avatar) body.customAvatarUrl = f.avatar || null
      const s = await saveBotPersonalization(guildId, body)
      const nf = { enabled: s.enabled, name: s.customName ?? "", avatar: s.customAvatarUrl ?? "" }
      setBase(nf)
      setForm(nf)
      say(true, t("personalization.v2.saved"))
    } catch (e) {
      say(false, t("personalization.v2.saveFailed", { error: e instanceof Error ? e.message : String(e) }))
    } finally {
      setSaving(false)
    }
  }

  const ready = !loading && !error && f && b && data

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex flex-wrap items-center gap-3 text-3xl font-bold">
            <Bot className="h-7 w-7 text-violet-400" />
            {t("personalization.title")}
            {!premium && <PremiumChip />}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("personalization.v2.sub")}</p>
          <HelpLink to="personalization" />
        </div>
        {ready && premium && <WordSwitch checked={f.enabled} onChange={(enabled) => set({ enabled })} />}
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      {ready && (
        <PremiumGate>
          <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
            <div className="min-w-0 space-y-4">
              <Identity form={f} set={set} problemText={problemText} say={say} />
              {!f.enabled && <p className="rounded-xl border border-orange-300/30 bg-orange-300/[0.06] px-4 py-3 text-sm text-white/75">{t("personalization.v2.offNote")}</p>}
              <WhereCard />
              {data.missingWebhookPerms.length > 0 && (
                <section className="space-y-2 rounded-2xl border border-amber-400/30 bg-amber-400/[0.06] p-4">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-amber-100">
                    <AlertTriangle className="h-4 w-4" />
                    {t("personalization.v2.permTitle")}
                  </h2>
                  <p className="text-sm text-amber-100/75">{t("personalization.v2.permBody")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {data.missingWebhookPerms.map((c) => (
                      <span key={c.channelId} className="max-w-[220px] truncate rounded-full border border-amber-300/30 px-2.5 py-1 text-xs text-amber-100">
                        # {c.channelName}
                      </span>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <aside className="lc-msg-preview min-w-0 space-y-4">
              <Preview form={f} problem={Boolean(problem)} />
              <TestCard guildId={guildId} channels={channels.filter((c) => c.type === 0 || c.type === 5)} dirty={dirty} />
            </aside>
          </div>
        </PremiumGate>
      )}

      {ready && premium && (
        <div className="sticky bottom-[-24px] z-20 pb-6 pt-3" style={{ background: "linear-gradient(to top, #1c1846 72%, rgba(28,24,70,0))" }}>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span role="status" className={cn("flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0", flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50")}>
              {flash ? flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" /> : <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />}
              <span className="min-w-0">{flash ? flash.text : dirty ? t("personalization.v2.dirty") : t("personalization.v2.clean")}</span>
            </span>
            <button type="button" onClick={() => (setFlash(null), b && setForm(b))} disabled={!dirty || saving} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
              {t("personalization.v2.undo")}
            </button>
            <button type="button" onClick={() => void save()} disabled={!dirty || saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("personalization.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Identity({ form: f, set, problemText, say }: { form: Form; set: (p: Partial<Form>) => void; problemText: string; say: (ok: boolean, text: string) => void }) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  async function onFile(file: File) {
    if (!AVATAR_TYPES.has(file.type)) return say(false, t("personalization.avatarErrType"))
    if (file.size > AVATAR_MAX_BYTES) return say(false, t("personalization.avatarErrSize"))
    const objectUrl = URL.createObjectURL(file)
    try {
      const ok = await new Promise<boolean>((resolve) => {
        const img = new Image()
        img.onload = () => resolve(img.naturalWidth >= AVATAR_MIN_SIZE && img.naturalHeight >= AVATAR_MIN_SIZE)
        img.onerror = () => resolve(false)
        img.src = objectUrl
      })
      if (!ok) return say(false, t("personalization.avatarErrSmall"))
      setUploading(true)
      const { url } = await uploadFile(file)
      set({ avatar: url })
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("personalization.saveError"))
    } finally {
      URL.revokeObjectURL(objectUrl)
      setUploading(false)
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="text-base font-semibold text-white">{t("personalization.v2.identity")}</h2>
      <div className="grid gap-4 sm:grid-cols-[104px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-1.5">
          <span className={cn("grid h-24 w-24 place-items-center overflow-hidden rounded-full", f.avatar ? "border-2 border-white/15" : "border-2 border-dashed border-white/20 bg-[radial-gradient(circle_at_50%_35%,#3a3290,#1d1752_70%)]")}>
            {f.avatar ? <img src={f.avatar} alt="" className="h-full w-full object-cover" /> : <img src={BOT_AVATAR} alt="" className="h-full w-full object-cover" />}
          </span>
          <span className="text-center text-[11px] text-white/45">{f.avatar ? t("personalization.v2.yourAvatar") : t("personalization.v2.luAvatar")}</span>
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex items-center text-sm font-medium text-white">
            {t("personalization.v2.name")}
            <span className="ml-auto text-xs text-white/40">{f.name.length}/32</span>
          </div>
          <input value={f.name} maxLength={32} onChange={(e) => set({ name: e.target.value })} placeholder={t("personalization.v2.namePh")} className={cn(fieldCls, "w-full", problemText && "border-red-400/60")} />
          {problemText && <p className="text-xs text-red-300">{problemText}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void onFile(file)
                e.target.value = ""
              }}
            />
            <button type="button" onClick={() => input.current?.click()} disabled={uploading} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {t("personalization.v2.upload")}
            </button>
            {f.avatar && (
              <button type="button" onClick={() => set({ avatar: "" })} className="rounded-lg border border-red-400/30 px-3 py-2 text-sm text-red-300 hover:bg-red-500/10">
                {t("personalization.v2.removeAvatar")}
              </button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-white/45">{t("personalization.v2.avatarHint")}</p>
        </div>
      </div>
    </section>
  )
}

function WhereCard() {
  const { t } = useTranslation()
  const yes = ["welcome", "level", "goals", "twitch", "scheduled", "logs", "shield"]
  const no = ["commands", "panels", "alerts", "members"]
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="text-base font-semibold text-white">{t("personalization.v2.whereTitle")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/20 p-3">
          <p className="text-sm font-semibold text-emerald-300">✓ {t("personalization.v2.yesTitle")}</p>
          <ul className="space-y-1 text-sm text-white/75">
            {yes.map((k) => (
              <li key={k}>{t(`personalization.v2.yes.${k}`)}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/20 p-3">
          <p className="text-sm font-semibold text-white/80">✕ {t("personalization.v2.noTitle")}</p>
          <ul className="space-y-1 text-sm text-white/75">
            {no.map((k) => (
              <li key={k}>{t(`personalization.v2.no.${k}`)}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function Preview({ form: f, problem }: { form: Form; problem: boolean }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<"welcome" | "level">("welcome")
  const on = f.enabled && Boolean(f.name.trim()) && !problem
  const name = on ? f.name.trim() : "Level UP"
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return (
    <>
      <p className="text-sm font-semibold text-white">{t("personalization.v2.pvTitle")}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {(["welcome", "level"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={cn("rounded-lg border px-2 py-1.5 text-xs font-medium", kind === k ? "border-amber-300/70 bg-amber-300/10 text-white" : "border-white/10 text-white/60 hover:text-white")}>
            {t(`personalization.v2.pv.${k}`)}
          </button>
        ))}
      </div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          # {kind === "welcome" ? "welcome" : "level-up"}
        </div>
        <div className="flex gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full" style={{ background: on && f.avatar ? "transparent" : "#241f45" }}>
            {on && f.avatar ? <img src={f.avatar} alt="" className="h-full w-full object-cover" /> : <img src={BOT_AVATAR} alt="" className="h-full w-full object-cover" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span className="truncate text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
                {name}
              </span>
              <span className="rounded px-1 text-[10px] font-semibold" style={{ background: "#5865f2", color: "#fff" }}>
                APP
              </span>
              <span className="text-xs" style={{ color: "#949ba4" }}>
                {now}
              </span>
            </div>
            <p className="mt-0.5 text-[15px] leading-snug" style={{ color: "#dbdee1" }}>
              {kind === "welcome" ? t("personalization.v2.pv.welcomeText") : t("personalization.v2.pv.levelText")}
            </p>
          </div>
        </div>
      </div>
      <p className="text-xs text-white/45">{on ? t("personalization.v2.pvOn") : f.enabled ? t("personalization.v2.pvNoName") : t("personalization.v2.pvOff")}</p>
    </>
  )
}

function TestCard({ guildId, channels, dirty }: { guildId: string; channels: Channel[]; dirty: boolean }) {
  const { t } = useTranslation()
  const [ch, setCh] = useState(channels[0]?.id ?? "")
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null)
  async function send() {
    if (!ch) return
    setBusy(true)
    setRes(null)
    try {
      const r = await previewBotPersonalization(guildId, ch)
      setRes({ ok: r.via === "webhook", text: r.via === "webhook" ? t("personalization.v2.testWebhook") : t("personalization.v2.testBot") })
    } catch (e) {
      setRes({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="text-base font-semibold text-white">{t("personalization.v2.testTitle")}</h2>
      <div className="flex gap-2">
        <select value={ch} onChange={(e) => setCh(e.target.value)} className={cn(fieldCls, "min-w-0 flex-1")}>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              # {c.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void send()} disabled={!ch || busy || dirty} title={dirty ? t("personalization.v2.saveFirst") : undefined} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-40">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {t("personalization.v2.test")}
        </button>
      </div>
      {dirty && <p className="text-xs text-amber-200">{t("personalization.v2.saveFirst")}</p>}
      {res && <p className={cn("text-xs", res.ok ? "text-emerald-300" : "text-amber-200")}>{res.text}</p>}
    </section>
  )
}
