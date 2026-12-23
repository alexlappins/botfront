import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  MessageSquare,
  Mic,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Tv,
  Undo2,
  Wand2,
  X,
} from "lucide-react"
import {
  ApiError,
  fetchRankCardPreview,
  getChannels,
  getGuildRoles,
  getLeveling,
  getLevelingEvents,
  getLevelingPermissions,
  getTopFans,
  getViewerLink,
  levelingCsvExportUrl,
  recalcLeveling,
  removeIgnoredUser,
  replaceLevelingRoleRewards,
  replaceLevelingTiers,
  replaceNoXpChannels,
  replaceNoXpRoles,
  sendTestRankCard,
  setLevelingPermission,
  unlinkViewer,
  updateLevelingSettings,
  viewerLinkUrl,
  wipeLeveling,
  type Channel,
  type GuildRole,
  type LevelingCommandKey,
  type LevelingEvent,
  type LevelingPermMode,
  type LevelingPermissionsResponse,
  type LevelingSettings,
  type LevelingState,
  type LevelingTier,
  type RoleReward,
  type TopFanRow,
  type XpEventType,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import { useActiveGuildOptional } from "@/contexts/active-guild-context"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, usePremiumModal } from "@/components/premium"
import { WordSwitch } from "@/components/word-switch"
import { ImageUploadField } from "@/components/image-upload-field"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"
import { BOT_AVATAR } from "@/lib/bot-avatar"

/**
 * Level system page. Five tabs (main / ladder / card / rules / log), a live
 * preview on the right of the first three, and one Save bar for everything.
 * Save writes only the parts that changed, one endpoint at a time; if a step
 * fails, the parts already written stay saved and the rest stays on screen.
 */

type Tab = "main" | "ladder" | "card" | "rules" | "log"
const HELP_TAB: Record<Tab, string> = { main: "leveling#xp", ladder: "leveling#ranks", card: "leveling#card", rules: "leveling#exceptions", log: "leveling#journal" }
const TABS: Tab[] = ["main", "ladder", "card", "rules", "log"]

type Where = "channel" | "dm" | "off"
type Tier = { k: string; id?: string; name: string; emoji: string; iconUrl: string | null; start: number; color: string; msg: string }
type Reward = { k: string; id?: string; level: number; roleId: string }
type Perm = { mode: LevelingPermMode; roles: string[] }
type Card = {
  img: string | null
  /** Leaderboard background (taller card); empty = same as img. */
  imgTall: string | null
  bg: string
  overlay: number
  primary: string
  secondary: string
  accent: string
  progress: string
  progressBg: string
  font: string
}
type Form = {
  enabled: boolean
  where: Where
  channelId: string
  template: string
  onlyTier: boolean
  chatOn: boolean
  chatMin: number
  chatMax: number
  chatCd: number
  chatLen: number
  voiceOn: boolean
  voicePer: number
  voiceUsers: number
  voiceAfk: number
  watchOn: boolean
  watchPer: number
  watchCap: number
  stack: boolean
  card: Card
  tiers: Tier[]
  rewards: Reward[]
  noRoles: string[]
  noText: string[]
  noVoice: string[]
  ignored: string[]
  perms: Partial<Record<LevelingCommandKey, Perm>>
}

const VARS = ["{user}", "{level}", "{tier}", "{old_level}", "{user_name}", "{server}"]
const MAX_LEVEL = 9999
/** Form parts saved by their own endpoints (everything else is the settings row). */
const LIST_KEYS = ["tiers", "rewards", "noRoles", "noText", "noVoice", "ignored", "perms"] as const

/** Same ladder the bot installs by default (leveling.controller DEFAULT_TIER_TEMPLATE). */
const DEFAULT_TIERS: { name: string; emoji: string; start: number; color: string }[] = [
  { name: "Newbie", emoji: "🌱", start: 1, color: "#94a3b8" },
  { name: "Regular", emoji: "⭐", start: 6, color: "#60a5fa" },
  { name: "Active", emoji: "🔥", start: 16, color: "#22d3ee" },
  { name: "Veteran", emoji: "⚔️", start: 31, color: "#a78bfa" },
  { name: "Elite", emoji: "💎", start: 51, color: "#f472b6" },
  { name: "Legend", emoji: "🏆", start: 76, color: "#facc15" },
  { name: "Mythic", emoji: "🌌", start: 101, color: "#f97316" },
]

const TIER_EMOJI = ["🌱", "⭐", "🔥", "⚔️", "💎", "🏆", "🌌", "✨", "🌙", "🌠", "☄️", "🌟", "💫", "👑", "🛡️", "🎖️", "🥉", "🥈", "🥇", "🚀", "🐣", "🦊", "🐉", "🍀", "🎮", "🎤", "💜", "💙", "🧡", "🖤"]

/** Card colour themes: [bg, primary text, secondary text, accent, progress]. */
const THEMES: { key: string; c: [string, string, string, string, string] }[] = [
  { key: "classic", c: ["#1a1a1a", "#FFFFFF", "#B0B0B0", "#8b5cf6", "#8b5cf6"] },
  { key: "night", c: ["#1c1846", "#FFFFFF", "#c9c3ff", "#ffda78", "#ff9ac2"] },
  { key: "sunset", c: ["#3b1f3f", "#FFFFFF", "#f3c9d3", "#ffb58a", "#ff7a9a"] },
  { key: "mint", c: ["#123a3a", "#FFFFFF", "#bfe6dc", "#8ddac5", "#b4f5e3"] },
  { key: "mono", c: ["#1b1b22", "#FFFFFF", "#b5b5c5", "#FFFFFF", "#b5b5c5"] },
]

let seq = 0
const uid = () => `n${++seq}${Date.now().toString(36)}`
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const sortedIds = (a: string[]) => [...a].sort()

function toTiers(list: LevelingTier[]): Tier[] {
  return [...list]
    .sort((a, b) => a.startLevel - b.startLevel || a.sortOrder - b.sortOrder)
    .map((t) => ({
      k: t.id ?? uid(),
      id: t.id,
      name: t.name,
      emoji: t.emoji ?? "",
      iconUrl: t.iconUrl ?? null,
      start: t.startLevel,
      color: t.color || "#8b5cf6",
      msg: t.levelupMessage ?? "",
    }))
}

function toRewards(list: RoleReward[]): Reward[] {
  return [...list].sort((a, b) => a.level - b.level).map((r) => ({ k: r.id ?? uid(), id: r.id, level: r.level, roleId: r.roleId }))
}

function fromState(s: LevelingState, perms: LevelingPermissionsResponse | null): Form {
  const st = s.settings
  const where: Where = st.levelupChannelId === null ? "off" : st.levelupChannelId === "dm" ? "dm" : "channel"
  const p: Form["perms"] = {}
  if (perms) {
    for (const c of perms.commands) {
      const row = perms.permissions.find((x) => x.command === c.command)
      p[c.command] = { mode: row?.mode ?? c.defaultMode, roles: row?.allowedRoleIds ?? [] }
    }
  }
  return {
    enabled: st.enabled,
    where,
    channelId: where === "channel" ? (st.levelupChannelId ?? "") : "",
    template: st.levelupMessageTemplate ?? "",
    onlyTier: st.notifyOnlyNewTier,
    chatOn: st.chatXpEnabled,
    chatMin: st.chatXpMin,
    chatMax: st.chatXpMax,
    chatCd: st.chatXpCooldown,
    chatLen: st.chatXpMinLength,
    voiceOn: st.voiceXpEnabled,
    voicePer: st.voiceXpPerMinute,
    voiceUsers: st.voiceXpMinUsers,
    voiceAfk: st.voiceXpAfkMinutes,
    watchOn: Boolean(st.watchXpEnabled),
    watchPer: st.watchXpPerTick ?? 10,
    watchCap: st.watchXpDailyCap ?? 600,
    stack: st.roleRewardsMode !== "replace",
    card: {
      img: st.rankBgImageUrl,
      imgTall: st.rankBgTallImageUrl ?? null,
      bg: st.rankBgColor,
      overlay: st.rankOverlayOpacity,
      primary: st.rankPrimaryTextColor,
      secondary: st.rankSecondaryTextColor,
      accent: st.rankAccentColor,
      progress: st.rankProgressColor,
      progressBg: st.rankProgressBgColor,
      font: st.rankCardFont ?? "inter",
    },
    tiers: toTiers(s.tiers),
    rewards: toRewards(s.rewards),
    noRoles: s.noXpRoles.map((r) => r.roleId),
    noText: s.noXpChannels.filter((c) => c.channelType === "text").map((c) => c.channelId),
    noVoice: s.noXpChannels.filter((c) => c.channelType === "voice").map((c) => c.channelId),
    ignored: s.ignoredUsers.map((u) => u.discordId),
    perms: p,
  }
}

function toSettings(f: Form): Partial<LevelingSettings> {
  return {
    enabled: f.enabled,
    levelupChannelId: f.where === "dm" ? "dm" : f.where === "off" ? null : f.channelId || null,
    levelupMessageTemplate: f.template,
    notifyOnlyNewTier: f.onlyTier,
    chatXpEnabled: f.chatOn,
    chatXpMin: f.chatMin,
    chatXpMax: f.chatMax,
    chatXpCooldown: f.chatCd,
    chatXpMinLength: f.chatLen,
    voiceXpEnabled: f.voiceOn,
    voiceXpPerMinute: f.voicePer,
    voiceXpMinUsers: f.voiceUsers,
    voiceXpAfkMinutes: f.voiceAfk,
    watchXpEnabled: f.watchOn,
    watchXpPerTick: f.watchPer,
    watchXpDailyCap: f.watchCap,
    roleRewardsMode: f.stack ? "stack" : "replace",
    ...cardStyle(f.card),
  }
}

function cardStyle(c: Card) {
  return {
    rankBgImageUrl: c.img,
    rankBgTallImageUrl: c.imgTall,
    rankBgColor: c.bg,
    rankOverlayOpacity: c.overlay,
    rankPrimaryTextColor: c.primary,
    rankSecondaryTextColor: c.secondary,
    rankAccentColor: c.accent,
    rankProgressColor: c.progress,
    rankProgressBgColor: c.progressBg,
    rankCardFont: c.font,
  }
}

/** Only the settings keys that differ from what is saved. */
function settingsPatch(f: Form, b: Form): Partial<LevelingSettings> {
  const a = toSettings(f) as Record<string, unknown>
  const o = toSettings(b) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(a)) if (!same(a[k], o[k])) out[k] = a[k]
  return out as Partial<LevelingSettings>
}

/** Ladder as the bot stores it: sorted, each rank lasts until the next one starts, the top one has no end. */
function tiersPayload(rows: Tier[]): Partial<LevelingTier>[] {
  const s = [...rows].sort((a, b) => a.start - b.start)
  return s.map((r, i) => ({
    ...(r.id ? { id: r.id } : {}),
    name: r.name.trim(),
    emoji: r.emoji.trim() || null,
    iconUrl: r.iconUrl,
    startLevel: r.start,
    endLevel: i < s.length - 1 ? Math.max(r.start, s[i + 1].start - 1) : MAX_LEVEL,
    color: r.color,
    levelupMessage: r.msg.trim() ? r.msg : null,
    sortOrder: i,
  }))
}

function rewardsPayload(rows: Reward[]): RoleReward[] {
  return [...rows].sort((a, b) => a.level - b.level).map((r) => ({ ...(r.id ? { id: r.id } : {}), level: r.level, roleId: r.roleId }))
}

const noChannelsSig = (f: Form) => [sortedIds(f.noText), sortedIds(f.noVoice)]

function permChanged(f: Form, b: Form, c: LevelingCommandKey): boolean {
  const x = f.perms[c]
  const y = b.perms[c]
  if (!x || !y) return false
  return x.mode !== y.mode || !same(sortedIds(x.roles), sortedIds(y.roles))
}

/** Rung index each level belongs to (by sorted start). */
function tierIndexFor(level: number, sorted: Tier[]): number {
  let idx = 0
  sorted.forEach((t, i) => {
    if (level >= t.start) idx = i
  })
  return idx
}

const fieldCls = "w-full min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"

// ─────────────────────────────────────────────────────────────

export function LevelingPage() {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()
  const guildName = useActiveGuildOptional()?.activeGuild?.name ?? "Server"
  const { premium } = usePremium()
  const openPremium = usePremiumModal()

  const [tab, setTab] = useState<Tab>("main")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [raw, setRaw] = useState<LevelingState | null>(null)
  const [perms, setPerms] = useState<LevelingPermissionsResponse | null>(null)
  const [permsError, setPermsError] = useState(false)
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [form, setForm] = useState<Form | null>(null)
  const [base, setBase] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [showProblems, setShowProblems] = useState(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function load(silent = false) {
    if (!guildId) return
    if (!silent) setLoading(true)
    setError(null)
    try {
      const [lvl, ch, rl, pm] = await Promise.all([
        getLeveling(guildId),
        getChannels(guildId).catch(() => [] as Channel[]),
        getGuildRoles(guildId).catch(() => [] as GuildRole[]),
        getLevelingPermissions(guildId).catch(() => null),
      ])
      const f = fromState(lvl, pm)
      setRaw(lvl)
      setPerms(pm)
      setPermsError(!pm)
      setChannels(ch)
      setRoles(rl.filter((r) => r.id !== guildId))
      setForm(f)
      setBase(f)
      setShowProblems(false)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setError(t("common.noAccess"))
      else setError(e instanceof Error ? e.message : t("leveling.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setForm(null)
    setBase(null)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  const textChannels = useMemo(() => channels.filter((c) => c.type === 0 || c.type === 5), [channels])
  const voiceChannels = useMemo(() => channels.filter((c) => c.type === 2 || c.type === 13), [channels])

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    )
  }

  const f = form
  const b = base
  const sPatch = f && b ? settingsPatch(f, b) : {}
  const tiersDirty = !!f && !!b && !same(tiersPayload(f.tiers), tiersPayload(b.tiers))
  const rewardsDirty = !!f && !!b && !same(rewardsPayload(f.rewards), rewardsPayload(b.rewards))
  const noRolesDirty = !!f && !!b && !same(sortedIds(f.noRoles), sortedIds(b.noRoles))
  const noChDirty = !!f && !!b && !same(noChannelsSig(f), noChannelsSig(b))
  const unignore = f && b ? b.ignored.filter((id) => !f.ignored.includes(id)) : []
  const permCmds = f && b ? (Object.keys(f.perms) as LevelingCommandKey[]).filter((c) => permChanged(f, b, c)) : []
  const dirty =
    Object.keys(sPatch).length > 0 || tiersDirty || rewardsDirty || noRolesDirty || noChDirty || unignore.length > 0 || permCmds.length > 0

  const tabDirty: Record<Tab, boolean> = {
    main: ["enabled", "levelupChannelId", "levelupMessageTemplate", "notifyOnlyNewTier"].some((k) => k in sPatch) || Object.keys(sPatch).some((k) => /^(chat|voice|watch)Xp/.test(k)),
    ladder: tiersDirty || rewardsDirty || "roleRewardsMode" in sPatch,
    card: Object.keys(sPatch).some((k) => k.startsWith("rank")),
    rules: noRolesDirty || noChDirty || unignore.length > 0 || permCmds.length > 0,
    log: false,
  }

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 7000)
  }

  const set = (p: Partial<Form>) => {
    setForm((x) => (x ? { ...x, ...p } : x))
    // A fresh edit makes an old "Saved." note wrong; error notes stay until the next save.
    setFlash((fl) => (fl && fl.ok ? null : fl))
  }

  // ── Validation ─────────────────────────────────────────────
  const problems: { tab: Tab; text: string }[] = []
  if (f) {
    if (f.where === "channel" && !f.channelId) problems.push({ tab: "main", text: t("leveling.v2.err.channel") })
    if (f.where !== "off" && !f.template.trim()) problems.push({ tab: "main", text: t("leveling.v2.err.template") })
    if (f.chatOn && f.chatMin > f.chatMax) problems.push({ tab: "main", text: t("leveling.v2.err.minMax") })
    if (f.tiers.some((x) => !x.name.trim())) problems.push({ tab: "ladder", text: t("leveling.v2.err.tierName") })
    const starts = f.tiers.map((x) => x.start)
    if (starts.some((s) => !Number.isFinite(s) || s < 1 || s > 1000)) problems.push({ tab: "ladder", text: t("leveling.v2.err.tierStart") })
    else if (new Set(starts).size !== starts.length) problems.push({ tab: "ladder", text: t("leveling.v2.err.tierSame") })
    if (rewardsDirty) {
      if (f.rewards.some((r) => !r.roleId)) problems.push({ tab: "ladder", text: t("leveling.v2.err.rewardRole") })
      const lv = f.rewards.map((r) => r.level)
      if (lv.some((l) => !Number.isFinite(l) || l < 1 || l > 1000)) problems.push({ tab: "ladder", text: t("leveling.v2.err.rewardLevel") })
      else if (new Set(lv).size !== lv.length) problems.push({ tab: "ladder", text: t("leveling.v2.err.rewardSame") })
      // A free server that already had more rewards (Premium ended) may keep them; it just can't add.
      if (raw && f.rewards.length > Math.max(raw.limits.roleRewards, premium ? 0 : raw.rewards.length)) problems.push({ tab: "ladder", text: t("leveling.v2.err.rewardLimit", { n: raw.limits.roleRewards }) })
    }
  }

  // ── Save ───────────────────────────────────────────────────
  async function save() {
    if (!f || !b || !guildId || saving) return
    if (problems.length) {
      setShowProblems(true)
      setTab(problems[0].tab)
      say(false, problems[0].text)
      return
    }
    setSaving(true)
    setFlash(null)
    const snap = f
    let wrote = false
    let failStep = ""
    let failText = ""
    const step = async (name: string, fn: () => Promise<void>) => {
      if (failStep) return
      try {
        await fn()
        wrote = true
      } catch (e) {
        failStep = name
        failText = e instanceof Error ? e.message : String(e)
      }
    }
    const commit = (p: Partial<Form>) => setBase((x) => (x ? { ...x, ...p } : x))

    if (Object.keys(sPatch).length) {
      await step(t("leveling.v2.steps.settings"), async () => {
        await updateLevelingSettings(guildId, sPatch)
        const scalars: Partial<Form> = { ...snap }
        for (const k of LIST_KEYS) delete scalars[k]
        commit(scalars)
      })
    }
    if (tiersDirty) {
      await step(t("leveling.v2.steps.tiers"), async () => {
        const saved = toTiers(await replaceLevelingTiers(guildId, tiersPayload(snap.tiers)))
        commit({ tiers: saved })
        setForm((x) => (x ? { ...x, tiers: saved } : x))
      })
    }
    if (rewardsDirty) {
      await step(t("leveling.v2.steps.rewards"), async () => {
        const saved = toRewards(await replaceLevelingRoleRewards(guildId, rewardsPayload(snap.rewards)))
        commit({ rewards: saved })
        setForm((x) => (x ? { ...x, rewards: saved } : x))
      })
    }
    if (noRolesDirty) {
      await step(t("leveling.v2.steps.noXp"), async () => {
        await replaceNoXpRoles(guildId, snap.noRoles)
        commit({ noRoles: snap.noRoles })
      })
    }
    if (noChDirty) {
      await step(t("leveling.v2.steps.noXp"), async () => {
        await replaceNoXpChannels(guildId, { text: snap.noText, voice: snap.noVoice })
        commit({ noText: snap.noText, noVoice: snap.noVoice })
      })
    }
    for (const id of unignore) {
      await step(t("leveling.v2.steps.ignored"), async () => {
        await removeIgnoredUser(guildId, id)
        setBase((x) => (x ? { ...x, ignored: x.ignored.filter((v) => v !== id) } : x))
      })
    }
    for (const c of permCmds) {
      await step(t("leveling.v2.steps.perm", { cmd: t(`leveling.permissions.commands.${c}`) }), async () => {
        const p = snap.perms[c]!
        await setLevelingPermission(guildId, c, { mode: p.mode, allowedRoleIds: p.mode === "roles" ? p.roles : [] })
        setBase((x) => (x ? { ...x, perms: { ...x.perms, [c]: p } } : x))
      })
    }

    setSaving(false)
    if (failStep) {
      say(false, wrote ? t("leveling.v2.savePartly", { step: failStep, error: failText }) : t("leveling.v2.saveNone", { step: failStep, error: failText }))
      return
    }
    await load(true)
    say(true, t("leveling.v2.saved"))
  }

  function undo() {
    setFlash(null)
    setShowProblems(false)
    if (base) setForm(base)
  }

  const ready = !loading && !error && f && b && raw

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Sparkles className="h-7 w-7 text-violet-400" />
            {t("nav.leveling")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("leveling.v2.sub")}</p>
          <HelpLink to="leveling" />
        </div>
        {ready && <WordSwitch checked={f.enabled} onChange={(enabled) => set({ enabled })} />}
      </div>

      <div className="lc-tabs" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === k ? "border-amber-300 text-white" : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {t(`leveling.v2.tabs.${k}`)}
            {ready && tabDirty[k] && <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden="true" />}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {loading && !f && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      {ready && !f.enabled && (
        <div className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-4 py-2.5 text-sm text-amber-100">{t("leveling.v2.offNote")}</div>
      )}

      {ready && showProblems && problems.length > 0 && (
        <div className="space-y-1 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
          {problems.map((p, i) => (
            <button key={i} type="button" onClick={() => setTab(p.tab)} className="block text-left hover:underline">
              • {p.text}
            </button>
          ))}
        </div>
      )}

      {ready && tab === "main" && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <MainTab f={f} set={set} channels={textChannels} premium={premium} openPremium={openPremium} />
          <aside className="lc-msg-preview min-w-0 space-y-2">
            <p className="text-sm font-semibold text-white">{t("leveling.v2.previewDiscord")}</p>
            <LevelupPreview f={f} channelName={textChannels.find((c) => c.id === f.channelId)?.name ?? "…"} guildName={guildName} />
          </aside>
        </div>
      )}

      {ready && tab === "ladder" && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <LadderTab f={f} set={set} roles={roles} premium={premium} openPremium={openPremium} limit={raw.limits.roleRewards} warnings={raw.warnings.roleHierarchy} />
          <aside className="lc-msg-preview min-w-0 space-y-2">
            <p className="text-sm font-semibold text-white">{t("leveling.v2.previewRank")}</p>
            <RankPreview guildId={guildId} card={f.card} />
            <p className="text-xs leading-relaxed text-white/45">{t("leveling.v2.ladderNote")}</p>
          </aside>
        </div>
      )}

      {ready && tab === "card" && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <CardTab guildId={guildId} f={f} set={set} channels={textChannels} cardDirty={tabDirty.card} />
          <aside className="lc-msg-preview min-w-0 space-y-2">
            <p className="text-sm font-semibold text-white">{t("leveling.v2.previewRank")}</p>
            <RankPreview guildId={guildId} card={f.card} />
            <p className="text-xs leading-relaxed text-white/45">{t("leveling.v2.cardNote")}</p>
          </aside>
        </div>
      )}

      {ready && tab === "rules" && (
        <RulesTab f={f} set={set} roles={roles} textChannels={textChannels} voiceChannels={voiceChannels} perms={perms} permsError={permsError} />
      )}

      {ready && tab === "log" && <LogTab guildId={guildId} />}

      {ready && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span
              className={cn(
                "flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0",
                flash ? (flash.ok ? "text-emerald-300" : "text-red-300") : dirty ? "text-amber-300" : "text-white/50",
              )}
              role="status"
            >
              {flash ? (
                flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />
              ) : (
                <span className={cn("h-2 w-2 shrink-0 rounded-full", dirty ? "bg-amber-300" : "bg-emerald-400")} />
              )}
              <span className="min-w-0">{flash ? flash.text : dirty ? t("leveling.v2.dirty") : t("leveling.v2.clean")}</span>
            </span>
            <button
              type="button"
              onClick={undo}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
              {t("leveling.v2.undo")}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("leveling.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Small pieces ─────────────────────────────────────────────

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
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
      className={cn("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-amber-300" : "bg-white/15")}
    >
      <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
    </button>
  )
}

function SwitchRow({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-1">
      <Switch checked={checked} onChange={onChange} label={label} />
      <span className="text-sm text-white/85">
        {label}
        {hint && <span className="ml-1.5 text-xs text-white/40">{hint}</span>}
      </span>
    </label>
  )
}

function Num({ value, onChange, min, max, label, disabled }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string; disabled?: boolean }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-white/50">
      {label}
      <input
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? String(value) : ""}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Math.round(Number(e.target.value)))}
        className={cn(fieldCls, "py-1.5")}
      />
    </label>
  )
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string; chip?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white",
          )}
        >
          {o.label}
          {o.chip}
        </button>
      ))}
    </div>
  )
}

/** Picked items as chips + a select to add one more. */
function Tokens({ items, value, onChange, empty, addLabel }: { items: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; empty: string; addLabel: string }) {
  const { t } = useTranslation()
  const left = items.filter((i) => !value.includes(i.id))
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.length === 0 && <span className="text-xs text-white/35">{empty}</span>}
      {value.map((id) => (
        <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] py-1 pl-2.5 pr-1 text-xs text-white/85">
          <span className="truncate">{items.find((i) => i.id === id)?.label ?? t("leveling.v2.gone")}</span>
          <button type="button" onClick={() => onChange(value.filter((v) => v !== id))} className="grid h-4 w-4 place-items-center rounded-full text-white/40 hover:bg-white/10 hover:text-white" aria-label={t("leveling.v2.remove")}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {left.length > 0 && (
        <select
          value=""
          onChange={(e) => e.target.value && onChange([...value, e.target.value])}
          className="max-w-[200px] rounded-full border border-dashed border-white/20 bg-transparent px-2.5 py-1 text-xs text-white/60 outline-none hover:border-amber-300/50"
          aria-label={addLabel}
        >
          <option value="">+ {addLabel}</option>
          {left.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

// ─── Tab: main ────────────────────────────────────────────────

function MainTab({ f, set, channels, premium, openPremium }: { f: Form; set: (p: Partial<Form>) => void; channels: Channel[]; premium: boolean; openPremium: () => void }) {
  const { t } = useTranslation()
  const ta = useRef<HTMLTextAreaElement>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  function insert(v: string) {
    const el = ta.current
    if (!el) return set({ template: f.template + v })
    const s = el.selectionStart ?? f.template.length
    const e = el.selectionEnd ?? s
    const next = f.template.slice(0, s) + v + f.template.slice(e)
    set({ template: next })
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(s + v.length, s + v.length)
    })
  }

  const chatSum =
    f.chatMin === f.chatMax
      ? t("leveling.v2.chat.sumOne", { xp: f.chatMin, cd: f.chatCd, len: f.chatLen })
      : t("leveling.v2.chat.sum", { min: f.chatMin, max: f.chatMax, cd: f.chatCd, len: f.chatLen })

  return (
    <div className="min-w-0 space-y-4">
      <Section title={t("leveling.v2.notify.title")}>
        <div className="flex flex-wrap items-center gap-2">
          <Seg<Where>
            value={f.where}
            onChange={(where) => set({ where })}
            options={[
              { v: "channel", label: t("leveling.v2.notify.channel") },
              { v: "dm", label: t("leveling.v2.notify.dm") },
              { v: "off", label: t("leveling.v2.notify.off") },
            ]}
          />
          {f.where === "channel" && (
            <select value={f.channelId} onChange={(e) => set({ channelId: e.target.value })} className={cn(fieldCls, "w-auto max-w-[240px]", !f.channelId && "border-amber-300/50")}>
              <option value="">{t("leveling.v2.notify.pick")}</option>
              {f.channelId && !channels.some((c) => c.id === f.channelId) && <option value={f.channelId}>{t("leveling.v2.gone")}</option>}
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  # {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {f.where === "off" ? (
          <p className="mt-3 text-sm text-white/45">{t("leveling.v2.notify.offHint")}</p>
        ) : (
          <>
            <textarea ref={ta} value={f.template} rows={4} onChange={(e) => set({ template: e.target.value })} className={cn(fieldCls, "lc-grow lc-grow-md mt-3 resize-y")} placeholder={t("leveling.v2.notify.placeholder")} />
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-white/45">
              {t("leveling.v2.insert")}
              {VARS.map((v) => (
                <button key={v} type="button" onClick={() => insert(v)} className="rounded-full border border-violet-400/25 bg-violet-400/10 px-2 py-0.5 font-mono text-[11px] text-violet-200 hover:bg-violet-400/20" title={t(`leveling.v2.vars.${v.slice(1, -1)}`)}>
                  {v}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-1">
              <SwitchRow checked={f.onlyTier} onChange={(onlyTier) => set({ onlyTier })} label={t("leveling.v2.notify.onlyTier")} hint={t("leveling.v2.notify.onlyTierHint")} />
              <p className="text-xs text-white/40">{t("leveling.v2.notify.cardNote")}</p>
            </div>
          </>
        )}
      </Section>

      <Section title={t("leveling.v2.sources")}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <SourceCard
            icon={<MessageSquare className="h-5 w-5" />}
            title={t("leveling.v2.chat.title")}
            on={f.chatOn}
            onToggle={(chatOn) => set({ chatOn })}
            summary={chatSum}
            open={!!open.chat}
            onOpen={() => setOpen((o) => ({ ...o, chat: !o.chat }))}
          >
            <Num label={t("leveling.v2.chat.min")} value={f.chatMin} min={0} max={1000} onChange={(chatMin) => set({ chatMin })} />
            <Num label={t("leveling.v2.chat.max")} value={f.chatMax} min={0} max={1000} onChange={(chatMax) => set({ chatMax })} />
            <Num label={t("leveling.v2.chat.cd")} value={f.chatCd} min={0} max={86400} onChange={(chatCd) => set({ chatCd })} />
            <Num label={t("leveling.v2.chat.len")} value={f.chatLen} min={0} max={2000} onChange={(chatLen) => set({ chatLen })} />
          </SourceCard>
          <SourceCard
            icon={<Mic className="h-5 w-5" />}
            title={t("leveling.v2.voice.title")}
            on={f.voiceOn}
            onToggle={(voiceOn) => set({ voiceOn })}
            summary={t("leveling.v2.voice.sum", { per: f.voicePer, people: f.voiceUsers, afk: f.voiceAfk })}
            open={!!open.voice}
            onOpen={() => setOpen((o) => ({ ...o, voice: !o.voice }))}
          >
            <Num label={t("leveling.v2.voice.per")} value={f.voicePer} min={0} max={1000} onChange={(voicePer) => set({ voicePer })} />
            <Num label={t("leveling.v2.voice.people")} value={f.voiceUsers} min={1} max={99} onChange={(voiceUsers) => set({ voiceUsers })} />
            <Num label={t("leveling.v2.voice.afk")} value={f.voiceAfk} min={1} max={1440} onChange={(voiceAfk) => set({ voiceAfk })} />
          </SourceCard>
          <SourceCard
            icon={<Tv className="h-5 w-5" />}
            title={t("leveling.v2.watch.title")}
            chip={!premium ? <PremiumChip /> : undefined}
            on={f.watchOn}
            onToggle={(watchOn) => (premium ? set({ watchOn }) : openPremium())}
            summary={t("leveling.v2.watch.sum", { per: f.watchPer, cap: f.watchCap })}
            open={!!open.watch}
            onOpen={() => (premium ? setOpen((o) => ({ ...o, watch: !o.watch })) : openPremium())}
          >
            <Num label={t("leveling.v2.watch.per")} value={f.watchPer} min={1} max={100} onChange={(watchPer) => set({ watchPer })} />
            <Num label={t("leveling.v2.watch.cap")} value={f.watchCap} min={10} max={100000} onChange={(watchCap) => set({ watchCap })} />
            <div className="col-span-full">
              <ViewerLink />
            </div>
          </SourceCard>
        </div>
      </Section>
    </div>
  )
}

function SourceCard({
  icon,
  title,
  chip,
  on,
  onToggle,
  summary,
  open,
  onOpen,
  children,
}: {
  icon: ReactNode
  title: string
  chip?: ReactNode
  on: boolean
  onToggle: (v: boolean) => void
  summary: string
  open: boolean
  onOpen: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className={cn("flex min-w-0 flex-col rounded-xl border p-3", on ? "border-amber-300/30 bg-amber-300/[0.04]" : "border-white/10 bg-black/20")}>
      <div className="flex items-start gap-2">
        <span className={cn("mt-0.5 shrink-0", on ? "text-amber-200" : "text-white/40")}>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight text-white">{title}</p>
          {chip && <div className="mt-1">{chip}</div>}
        </div>
        <Switch checked={on} onChange={onToggle} label={title} />
      </div>
      <p className={cn("mt-2 text-[13px] leading-snug", on ? "text-white/75" : "text-white/35")}>{on ? summary : t("leveling.v2.sourceOff")}</p>
      {open && <div className="mt-3 grid grid-cols-2 gap-2">{children}</div>}
      <button type="button" onClick={onOpen} className="mt-2 self-start text-xs text-white/50 underline underline-offset-2 hover:text-white">
        {open ? t("leveling.v2.hide") : t("leveling.v2.configure")}
      </button>
    </div>
  )
}

function ViewerLink() {
  const { t } = useTranslation()
  const [link, setLink] = useState<{ linked: boolean; twitchLogin?: string } | null>(null)
  useEffect(() => {
    getViewerLink().then(setLink).catch(() => setLink(null))
  }, [])
  return (
    <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-white/60">
      {t("leveling.v2.watch.viewerNote")}{" "}
      {link?.linked ? (
        <>
          <span className="text-emerald-300">twitch.tv/{link.twitchLogin}</span>{" "}
          <button type="button" onClick={() => void unlinkViewer().then(() => setLink({ linked: false }))} className="text-white/40 underline hover:text-red-300">
            {t("leveling.watch.unlink")}
          </button>
        </>
      ) : (
        <a href={viewerLinkUrl()} className="text-violet-300 underline hover:text-violet-200">
          {t("leveling.watch.link")}
        </a>
      )}
    </div>
  )
}

// ─── Previews ─────────────────────────────────────────────────

function fill(template: string, f: Form, guildName: string): ReactNode[] {
  const sorted = [...f.tiers].sort((a, b) => a.start - b.start)
  const tierAt = (lv: number) => {
    const x = sorted.filter((t) => t.start <= lv).pop()
    return x ? x.name : ""
  }
  const vals: Record<string, string> = {
    user_name: "Mika",
    level: "12",
    old_level: "11",
    tier: tierAt(12),
    new_tier: tierAt(12),
    old_tier: tierAt(11),
    server: guildName,
  }
  const out: ReactNode[] = []
  const vars = (chunk: string, key: string) =>
    chunk.split(/(\{\w+\})/g).forEach((part, i) => {
      const m = /^\{(\w+)\}$/.exec(part)
      if (!m) return void (part && out.push(part))
      if (m[1] === "user")
        return void out.push(
          <span key={`${key}${i}`} className="rounded-[3px] px-0.5 font-medium" style={{ background: "rgba(88,101,242,.3)", color: "#c9cdfb" }}>
            @Mika
          </span>,
        )
      out.push(vals[m[1]] ?? part)
    })
  template.split(/(\*\*[^*\n]+\*\*)/g).forEach((chunk, i) => {
    const bm = /^\*\*([^*\n]+)\*\*$/.exec(chunk)
    if (bm) {
      const s = out.length
      vars(bm[1], `b${i}-`)
      const inner = out.splice(s)
      out.push(<strong key={`s${i}`}>{inner}</strong>)
    } else vars(chunk, `t${i}-`)
  })
  return out
}

function LevelupPreview({ f, channelName, guildName }: { f: Form; channelName: string; guildName: string }) {
  const { t } = useTranslation()
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return (
    <div className="space-y-2">
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          {f.where === "dm" ? t("leveling.v2.dmLabel") : f.where === "off" ? t("leveling.v2.notify.off") : `# ${channelName}`}
        </div>
        {f.where === "off" ? (
          <p className="text-sm" style={{ color: "#949ba4" }}>
            {t("leveling.v2.previewOff")}
          </p>
        ) : (
          <div className="flex gap-3">
            <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
                Level UP
                <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                  APP
                </span>
                <span className="text-[11.5px] font-normal" style={{ color: "#949ba4" }}>
                  {now}
                </span>
              </div>
              <div className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                {f.template.trim() ? fill(f.template, f, guildName) : <span style={{ color: "#949ba4" }}>{t("leveling.v2.emptyText")}</span>}
              </div>
              <img src="/brand/levelup-sample.jpg" alt="" className="mt-1.5 block w-full max-w-[400px] rounded-lg" />
            </div>
          </div>
        )}
      </div>
      <p className="text-xs leading-relaxed text-white/45">{t("leveling.v2.previewHint")}</p>
    </div>
  )
}

function RankPreview({ guildId, card }: { guildId: string; card: Card }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(false)
  const key = JSON.stringify(card)
  useEffect(() => {
    let alive = true
    const h = setTimeout(() => {
      setBusy(true)
      setErr(false)
      fetchRankCardPreview(guildId, cardStyle(card))
        .then((blob) => {
          if (!alive) return
          const u = URL.createObjectURL(blob)
          setUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return u
          })
        })
        .catch(() => alive && setErr(true))
        .finally(() => alive && setBusy(false))
    }, 500)
    return () => {
      alive = false
      clearTimeout(h)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, key])
  useEffect(
    () => () => {
      setUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
    },
    [],
  )
  return (
    <div className="relative grid min-h-[120px] place-items-center overflow-hidden rounded-xl border border-white/5 bg-[#0e0e18]">
      {url && !err && <img src={url} alt={t("leveling.v2.previewRank")} className="block w-full" />}
      {err && <p className="p-4 text-xs text-red-300">{t("leveling.card.previewError")}</p>}
      {!url && !err && <Loader2 className="h-5 w-5 animate-spin text-white/40" />}
      {url && busy && (
        <div className="absolute right-2 top-2 rounded-full bg-black/60 p-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-white/70" />
        </div>
      )}
    </div>
  )
}

// ─── Tab: ladder ──────────────────────────────────────────────

function LadderTab({
  f,
  set,
  roles,
  premium,
  openPremium,
  limit,
  warnings,
}: {
  f: Form
  set: (p: Partial<Form>) => void
  roles: GuildRole[]
  premium: boolean
  openPremium: () => void
  limit: number
  warnings: string[]
}) {
  const { t } = useTranslation()
  const [more, setMore] = useState<string | null>(null)
  const [confirmDefault, setConfirmDefault] = useState(false)
  const sorted = [...f.tiers].sort((a, b) => a.start - b.start)

  const patchTier = (k: string, p: Partial<Tier>) => set({ tiers: f.tiers.map((x) => (x.k === k ? { ...x, ...p } : x)) })
  const sortTiers = () => set({ tiers: [...f.tiers].sort((a, b) => a.start - b.start) })

  function addTier() {
    const last = sorted[sorted.length - 1]
    const start = last ? Math.min(1000, last.start + 10) : 1
    const used = new Set(f.tiers.map((x) => x.start))
    let s = start
    while (used.has(s) && s < 1000) s++
    set({ tiers: [...sorted, { k: uid(), name: t("leveling.v2.newTier"), emoji: "⭐", iconUrl: null, start: s, color: "#8b5cf6", msg: "" }] })
  }

  function removeTier(k: string) {
    if (more === k) setMore(null)
    set({ tiers: f.tiers.filter((x) => x.k !== k) })
  }

  function useDefaults() {
    set({ tiers: DEFAULT_TIERS.map((d) => ({ k: uid(), name: d.name, emoji: d.emoji, iconUrl: null, start: d.start, color: d.color, msg: "" })) })
    setConfirmDefault(false)
  }

  function addReward(tier: Tier, end: number) {
    if (f.rewards.length >= limit) return premium ? undefined : openPremium()
    const used = new Set(f.rewards.map((r) => r.level))
    let lv = tier.start
    while (used.has(lv) && lv < Math.min(end, 1000)) lv++
    set({ rewards: [...f.rewards, { k: uid(), level: lv, roleId: "" }] })
  }

  const patchReward = (k: string, p: Partial<Reward>) => set({ rewards: f.rewards.map((r) => (r.k === k ? { ...r, ...p } : r)) })
  const dupLevels = new Set(f.rewards.map((r) => r.level).filter((l, i, a) => a.indexOf(l) !== i))
  const startCount = (s: number) => f.tiers.filter((x) => x.start === s).length

  return (
    <div className="min-w-0 space-y-4">
      {warnings.length > 0 && (
        <div className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            {t("leveling.warning.title")}
          </div>
          {warnings.map((w, i) => (
            <p key={i} className="text-xs text-amber-200/80">
              • {w}
            </p>
          ))}
          <p className="pt-1 text-xs text-amber-200/60">{t("leveling.warning.hint")}</p>
        </div>
      )}

      <Section title={t("leveling.v2.ladder.title")} aside={<span className="text-xs text-white/40">{t("leveling.v2.ladder.hint")}</span>}>
        {!premium && (
          <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-white/50">
            <PremiumChip /> {t(f.rewards.length > limit ? "leveling.v2.ladder.rewardsPaused" : "leveling.v2.ladder.rewardsPremium")}
          </p>
        )}
        <div className="@container divide-y divide-white/5">
          {f.tiers.map((tier) => {
            const idx = sorted.findIndex((x) => x.k === tier.k)
            const next = sorted[idx + 1]
            const end = next ? Math.max(tier.start, next.start - 1) : MAX_LEVEL
            const range = next ? (end > tier.start ? `${tier.start}–${end}` : `${tier.start}`) : `${tier.start}+`
            const mine = f.rewards.filter((r) => tierIndexFor(r.level, sorted) === idx).sort((a, b) => a.level - b.level)
            const isFirst = idx === 0
            const bad = !tier.name.trim() || startCount(tier.start) > 1 || tier.start < 1 || tier.start > 1000
            return (
              <div key={tier.k} className="py-3">
                <div className="grid grid-cols-[52px_40px_minmax(0,1fr)_auto] items-center gap-2 @xl:grid-cols-[52px_40px_minmax(110px,1fr)_112px_minmax(200px,250px)_auto]">
                  <div className="text-center leading-tight">
                    <div className="text-sm font-bold tabular-nums text-amber-200">{range}</div>
                    <div className="text-[10px] text-white/40">{t("leveling.v2.ladder.levels")}</div>
                  </div>
                  <TierEmoji value={tier.emoji} onChange={(emoji) => patchTier(tier.k, { emoji })} />
                  <input
                    value={tier.name}
                    maxLength={64}
                    onChange={(e) => patchTier(tier.k, { name: e.target.value })}
                    placeholder={t("leveling.v2.ladder.namePh")}
                    className={cn(fieldCls, !tier.name.trim() && "border-red-400/60")}
                    aria-label={t("leveling.v2.ladder.namePh")}
                  />
                  <label className="col-span-2 col-start-2 row-start-2 flex items-center gap-1.5 whitespace-nowrap text-xs text-white/45 @xl:col-span-1 @xl:col-start-auto @xl:row-start-auto">
                    {t("leveling.v2.ladder.from")}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={1000}
                      value={Number.isFinite(tier.start) ? String(tier.start) : ""}
                      onChange={(e) => patchTier(tier.k, { start: e.target.value === "" ? 0 : Math.round(Number(e.target.value)) })}
                      onBlur={sortTiers}
                      className={cn(fieldCls, "w-[64px] px-2 py-1.5", bad && tier.name.trim() && "border-red-400/60")}
                      aria-label={t("leveling.v2.ladder.fromAria")}
                    />
                  </label>
                  <div className="col-span-3 col-start-2 row-start-3 min-w-0 space-y-1.5 @xl:col-span-1 @xl:col-start-auto @xl:row-start-auto">
                    {mine.map((r) => (
                      <div key={r.k} className={cn("flex items-center gap-1 rounded-lg border px-1.5 py-1", dupLevels.has(r.level) || !r.roleId ? "border-red-400/50" : "border-violet-400/25 bg-violet-400/[0.07]")}>
                        <span aria-hidden="true">🎁</span>
                        <select value={r.roleId} onChange={(e) => patchReward(r.k, { roleId: e.target.value })} className="min-w-0 flex-1 truncate bg-transparent text-xs text-white outline-none" aria-label={t("leveling.v2.ladder.rewardRole")}>
                          <option value="">{t("leveling.v2.ladder.pickRole")}</option>
                          {r.roleId && !roles.some((x) => x.id === r.roleId) && <option value={r.roleId}>{t("leveling.v2.gone")}</option>}
                          {roles.map((x) => (
                            <option key={x.id} value={x.id}>
                              @{x.name}
                            </option>
                          ))}
                        </select>
                        <span className="text-[10px] text-white/40">{t("leveling.v2.ladder.lv")}</span>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={Number.isFinite(r.level) ? String(r.level) : ""}
                          onChange={(e) => patchReward(r.k, { level: e.target.value === "" ? 0 : Math.round(Number(e.target.value)) })}
                          className="w-11 rounded bg-black/40 px-1 py-0.5 text-center text-xs text-white outline-none disabled:opacity-60"
                          aria-label={t("leveling.v2.ladder.rewardLevel")}
                        />
                        <button type="button" onClick={() => set({ rewards: f.rewards.filter((x) => x.k !== r.k) })} className="grid h-5 w-5 place-items-center rounded text-white/40 hover:text-red-300" aria-label={t("leveling.v2.remove")}>
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <button type="button" onClick={() => addReward(tier, end)} disabled={premium && f.rewards.length >= limit} className="text-xs text-violet-200/80 underline underline-offset-2 hover:text-white disabled:opacity-40">
                      + {t("leveling.v2.ladder.addReward")}
                    </button>
                  </div>
                  <div className="col-start-4 row-start-1 flex items-center gap-1 @xl:col-start-auto @xl:row-start-auto">
                    <button type="button" onClick={() => setMore(more === tier.k ? null : tier.k)} className={cn("grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10", more === tier.k ? "text-amber-200" : "text-white/45")} title={t("leveling.v2.ladder.more")} aria-label={t("leveling.v2.ladder.more")}>
                      <Settings2 className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => removeTier(tier.k)} disabled={f.tiers.length <= 1} className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-white/10 hover:text-red-300 disabled:opacity-30" title={t("leveling.v2.ladder.remove")} aria-label={t("leveling.v2.ladder.remove")}>
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                {isFirst && tier.start > 1 && <p className="mt-1 pl-[60px] text-[11px] text-white/40">{t("leveling.v2.ladder.belowFirst", { n: tier.start - 1 })}</p>}
                {more === tier.k && (
                  <div className="mt-3 grid gap-3 rounded-xl border border-white/10 bg-black/25 p-3 @xl:ml-[100px] @xl:grid-cols-[150px_minmax(0,1fr)]">
                    <label className="flex flex-col gap-1 text-xs text-white/50">
                      {t("leveling.v2.ladder.color")}
                      <div className="flex items-center gap-2">
                        <input type="color" value={normalizeHex(tier.color)} onChange={(e) => patchTier(tier.k, { color: e.target.value })} className="h-9 w-11 cursor-pointer rounded-lg border border-white/10 bg-transparent" />
                        <span className="font-mono text-xs text-white/60">{tier.color}</span>
                      </div>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
                      {t("leveling.v2.ladder.ownMsg")}
                      <textarea value={tier.msg} rows={3} onChange={(e) => patchTier(tier.k, { msg: e.target.value })} placeholder={t("leveling.v2.ladder.ownMsgPh")} className={cn(fieldCls, "lc-grow lc-grow-sm resize-y")} />
                    </label>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={addTier} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10">
            <Plus className="h-4 w-4" />
            {t("leveling.v2.ladder.add")}
          </button>
          {confirmDefault ? (
            <span className="flex flex-wrap items-center gap-2 text-xs text-white/60">
              {t("leveling.v2.ladder.defaultsAsk")}
              <button type="button" onClick={useDefaults} className="rounded-lg bg-amber-300/90 px-2.5 py-1 font-semibold text-black">
                {t("leveling.v2.yes")}
              </button>
              <button type="button" onClick={() => setConfirmDefault(false)} className="rounded-lg border border-white/15 px-2.5 py-1 text-white/70">
                {t("leveling.v2.no")}
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDefault(true)} className="text-xs text-white/45 underline underline-offset-2 hover:text-white">
              {t("leveling.v2.ladder.defaults")}
            </button>
          )}
          <span className="ml-auto text-xs text-white/35">{t("leveling.v2.ladder.rewardCount", { n: f.rewards.length, limit })}</span>
        </div>
      </Section>

      <Section title={t("leveling.v2.mode.title")}>
        <div className="flex flex-wrap items-center gap-3">
          <Seg<"stack" | "replace">
            value={f.stack ? "stack" : "replace"}
            onChange={(v) => set({ stack: v === "stack" })}
            options={[
              { v: "stack", label: t("leveling.rewards.stackTitle") },
              { v: "replace", label: t("leveling.rewards.replaceTitle") },
            ]}
          />
          <span className="text-sm text-white/50">{f.stack ? t("leveling.v2.mode.stack") : t("leveling.v2.mode.replace")}</span>
        </div>
        <p className="mt-2 text-xs text-white/40">{t("leveling.v2.mode.botRole")}</p>
      </Section>
    </div>
  )
}

function TierEmoji({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState("")
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", key)
    return () => {
      document.removeEventListener("mousedown", down)
      document.removeEventListener("keydown", key)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={t("leveling.v2.ladder.icon")} className={cn("grid h-9 w-10 place-items-center rounded-lg border bg-white/[0.04] text-lg", open ? "border-amber-300/70" : "border-white/15 hover:border-amber-300/50")}>
        {value || "✦"}
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-40 w-[272px] rounded-xl border border-white/15 bg-[#15151f] p-2 shadow-2xl">
          <div className="grid grid-cols-8 gap-1">
            {TIER_EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  onChange(e)
                  setOpen(false)
                }}
                className="grid h-8 w-8 place-items-center rounded-md text-lg hover:bg-white/10"
              >
                {e}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={64} placeholder={t("leveling.v2.ladder.emojiPh")} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-white outline-none focus:border-amber-300/60" />
            <button
              type="button"
              onClick={() => {
                if (custom.trim()) onChange(custom.trim())
                setCustom("")
                setOpen(false)
              }}
              className="rounded-lg border border-white/10 px-2 text-xs text-white/80 hover:bg-white/5"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Tab: card ────────────────────────────────────────────────

function CardTab({ guildId, f, set, channels, cardDirty }: { guildId: string; f: Form; set: (p: Partial<Form>) => void; channels: Channel[]; cardDirty: boolean }) {
  const { t } = useTranslation()
  const c = f.card
  const setCard = (p: Partial<Card>) => set({ card: { ...c, ...p } })
  const active = THEMES.find((th) => same([th.c[0], th.c[1], th.c[2], th.c[3], th.c[4]].map((x) => x.toLowerCase()), [c.bg, c.primary, c.secondary, c.accent, c.progress].map((x) => x.toLowerCase())))
  const [custom, setCustom] = useState(!active)
  const [testCh, setTestCh] = useState(channels[0]?.id ?? "")
  const [testing, setTesting] = useState(false)
  const [testRes, setTestRes] = useState<{ ok: boolean; text: string } | null>(null)

  async function test() {
    if (!testCh) return
    setTesting(true)
    setTestRes(null)
    try {
      await sendTestRankCard(guildId, testCh)
      setTestRes({ ok: true, text: t("leveling.card.testSent") })
    } catch (e) {
      setTestRes({ ok: false, text: e instanceof Error ? e.message : t("leveling.card.sendError") })
    } finally {
      setTesting(false)
    }
  }

  const colors: { k: keyof Card; label: string }[] = [
    { k: "bg", label: t("leveling.v2.card.cBg") },
    { k: "primary", label: t("leveling.v2.card.cText") },
    { k: "secondary", label: t("leveling.v2.card.cSub") },
    { k: "accent", label: t("leveling.v2.card.cAccent") },
    { k: "progress", label: t("leveling.v2.card.cBar") },
  ]

  return (
    <div className="min-w-0 space-y-4">
      <Section title={t("leveling.v2.card.theme")}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {THEMES.map((th) => (
            <button
              key={th.key}
              type="button"
              onClick={() => setCard({ bg: th.c[0], primary: th.c[1], secondary: th.c[2], accent: th.c[3], progress: th.c[4] })}
              className={cn("flex flex-col gap-1.5 rounded-xl border p-2 text-left", active?.key === th.key ? "border-amber-300/70 bg-amber-300/10" : "border-white/10 hover:border-white/25")}
            >
              <span className="flex h-9 items-end gap-1 rounded-lg p-1.5" style={{ background: th.c[0] }}>
                <i className="h-2 flex-1 rounded-full" style={{ background: th.c[3] }} />
                <i className="h-2 flex-1 rounded-full" style={{ background: th.c[4] }} />
              </span>
              <span className="text-xs font-semibold text-white/85">{t(`leveling.v2.card.themes.${th.key}`)}</span>
            </button>
          ))}
        </div>
        {!active && <p className="mt-2 text-xs text-white/45">{t("leveling.v2.card.ownColors")}</p>}
        <button type="button" onClick={() => setCustom((v) => !v)} className="mt-3 text-xs text-white/55 underline underline-offset-2 hover:text-white">
          {custom ? t("leveling.v2.card.hideColors") : t("leveling.v2.card.showColors")}
        </button>
        {custom && (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {colors.map((x) => (
              <label key={x.k} className="flex min-w-0 flex-col gap-1 text-xs text-white/50">
                {x.label}
                <span className="flex items-center gap-2">
                  <input type="color" value={normalizeHex(String(c[x.k]))} onChange={(e) => setCard({ [x.k]: e.target.value } as Partial<Card>)} className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-white/10 bg-transparent" />
                  <span className="truncate font-mono text-[11px] text-white/60">{String(c[x.k])}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </Section>

      <Section title={t("leveling.v2.card.bgTitle")}>
        <ImageUploadField value={c.img} onChange={(img) => setCard({ img })} />
        {c.img && (
          <label className="mt-3 flex items-center gap-3 text-xs text-white/55">
            {t("leveling.v2.card.dim")}
            <input type="range" min={0} max={100} value={c.overlay} onChange={(e) => setCard({ overlay: Number(e.target.value) })} className="flex-1 accent-amber-300" />
            <span className="w-9 text-right tabular-nums">{c.overlay}%</span>
          </label>
        )}
        <p className="mt-2 text-xs text-white/40">{t("leveling.card.bgImageHint")}</p>
        <p className="mb-2 mt-5 text-sm font-semibold text-white/80">{t("leveling.card.bgTallTitle")}</p>
        <ImageUploadField value={c.imgTall} onChange={(imgTall) => setCard({ imgTall })} />
        <p className="mt-2 text-xs text-white/40">{t("leveling.card.bgTallHint")}</p>
      </Section>

      <Section title={t("leveling.v2.card.font")}>
        <Seg<string>
          value={c.font}
          onChange={(font) => setCard({ font })}
          options={[
            { v: "inter", label: `Inter · ${t("leveling.card.fontInter")}` },
            { v: "fredoka", label: `Fredoka · ${t("leveling.card.fontFredoka")}` },
          ]}
        />
      </Section>

      <Section title={t("leveling.v2.card.test")}>
        <div className="flex flex-wrap items-center gap-2">
          <select value={testCh} onChange={(e) => setTestCh(e.target.value)} className={cn(fieldCls, "w-auto max-w-[240px]")}>
            <option value="">{t("leveling.v2.notify.pick")}</option>
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                # {ch.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => void test()} disabled={!testCh || testing || cardDirty} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-50">
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {t("leveling.card.send")}
          </button>
        </div>
        <p className="mt-2 text-xs text-white/40">{cardDirty ? t("leveling.v2.card.saveFirst") : t("leveling.v2.card.testHint")}</p>
        {testRes && <p className={cn("mt-1 text-xs", testRes.ok ? "text-emerald-400" : "text-red-400")}>{testRes.text}</p>}
      </Section>
    </div>
  )
}

// ─── Tab: rules ───────────────────────────────────────────────

function RulesTab({
  f,
  set,
  roles,
  textChannels,
  voiceChannels,
  perms,
  permsError,
}: {
  f: Form
  set: (p: Partial<Form>) => void
  roles: GuildRole[]
  textChannels: Channel[]
  voiceChannels: Channel[]
  perms: LevelingPermissionsResponse | null
  permsError: boolean
}) {
  const { t } = useTranslation()
  const roleItems = roles.map((r) => ({ id: r.id, label: "@" + r.name }))
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      <Section title={t("leveling.v2.rules.noXp")}>
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-sm text-white/75">{t("leveling.v2.rules.roles")}</p>
            <Tokens items={roleItems} value={f.noRoles} onChange={(noRoles) => set({ noRoles })} empty={t("leveling.v2.rules.none")} addLabel={t("leveling.v2.rules.addRole")} />
          </div>
          <div>
            <p className="mb-1.5 text-sm text-white/75">{t("leveling.v2.rules.text")}</p>
            <Tokens items={textChannels.map((c) => ({ id: c.id, label: "# " + c.name }))} value={f.noText} onChange={(noText) => set({ noText })} empty={t("leveling.v2.rules.none")} addLabel={t("leveling.v2.rules.addChannel")} />
          </div>
          <div>
            <p className="mb-1.5 text-sm text-white/75">{t("leveling.v2.rules.voice")}</p>
            <Tokens items={voiceChannels.map((c) => ({ id: c.id, label: "🔊 " + c.name }))} value={f.noVoice} onChange={(noVoice) => set({ noVoice })} empty={t("leveling.v2.rules.none")} addLabel={t("leveling.v2.rules.addChannel")} />
          </div>
          <div>
            <p className="mb-1.5 text-sm text-white/75">{t("leveling.v2.rules.users")}</p>
            {f.ignored.length === 0 ? (
              <span className="text-xs text-white/35">{t("leveling.v2.rules.none")}</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {f.ignored.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] py-1 pl-2.5 pr-1 font-mono text-xs text-white/80">
                    {id}
                    <button type="button" onClick={() => set({ ignored: f.ignored.filter((x) => x !== id) })} className="grid h-4 w-4 place-items-center rounded-full text-white/40 hover:bg-white/10 hover:text-white" aria-label={t("leveling.v2.remove")}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="mt-1.5 text-xs text-white/40">{t("leveling.v2.rules.usersHint")}</p>
          </div>
        </div>
      </Section>

      <Section title={t("leveling.v2.rules.perms")}>
        <p className="mb-3 text-xs text-white/45">{t("leveling.permissions.description")}</p>
        {permsError || !perms ? (
          <p className="text-sm text-red-300">{t("leveling.permissions.loadError")}</p>
        ) : (
          <div className="divide-y divide-white/5">
            {perms.commands.map(({ command }) => {
              const p = f.perms[command]
              if (!p) return null
              const setP = (np: Perm) => set({ perms: { ...f.perms, [command]: np } })
              return (
                <div key={command} className="space-y-2 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="w-[110px] shrink-0 font-mono text-sm text-white">{t(`leveling.permissions.commands.${command}`)}</code>
                    <Seg<LevelingPermMode>
                      value={p.mode}
                      onChange={(mode) => setP({ ...p, mode })}
                      options={[
                        { v: "everyone", label: t("leveling.permissions.modeEveryone") },
                        { v: "admins", label: t("leveling.permissions.modeAdmins") },
                        { v: "roles", label: t("leveling.permissions.modeRoles") },
                      ]}
                    />
                  </div>
                  {p.mode === "roles" && (
                    <div className="pl-0 sm:pl-[118px]">
                      <Tokens items={roleItems} value={p.roles} onChange={(r) => setP({ ...p, roles: r })} empty={t("leveling.permissions.noRoles")} addLabel={t("leveling.v2.rules.addRole")} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Section>
    </div>
  )
}

// ─── Tab: log ─────────────────────────────────────────────────

const EVENT_TYPES: { v: XpEventType | "watch" | "goal_gift"; color: string }[] = [
  { v: "chat", color: "bg-blue-500/20 text-blue-300" },
  { v: "voice", color: "bg-cyan-500/20 text-cyan-300" },
  { v: "watch", color: "bg-fuchsia-500/20 text-fuchsia-300" },
  { v: "admin_give", color: "bg-emerald-500/20 text-emerald-300" },
  { v: "admin_remove", color: "bg-amber-500/20 text-amber-300" },
  { v: "admin_set", color: "bg-violet-500/20 text-violet-300" },
  { v: "admin_reset", color: "bg-red-500/20 text-red-300" },
  { v: "goal_gift", color: "bg-amber-500/20 text-amber-200" },
]
const PAGE = 25

function LogTab({ guildId }: { guildId: string }) {
  const { t } = useTranslation()
  const [events, setEvents] = useState<LevelingEvent[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [user, setUser] = useState("")
  const [types, setTypes] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<"recalc" | "wipe" | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [word, setWord] = useState("")
  const [fans, setFans] = useState<TopFanRow[] | null>(null)
  const wipeWord = t("leveling.v2.log.wipeWord")

  async function load(next = offset) {
    setLoading(true)
    setErr(null)
    try {
      const r = await getLevelingEvents(guildId, { userId: user.trim() || undefined, types: types.size ? ([...types] as XpEventType[]) : undefined, limit: PAGE, offset: next })
      setEvents(r.events)
      setTotal(r.total)
      setOffset(next)
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("leveling.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const h = setTimeout(() => void load(0), user ? 400 : 0)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, user, types])

  useEffect(() => {
    getTopFans(guildId).then(setFans).catch(() => setFans([]))
  }, [guildId])

  async function recalc() {
    setBusy("recalc")
    setResult(null)
    try {
      const r = await recalcLeveling(guildId)
      setResult({ ok: true, text: t("leveling.advanced.recalcResult", { n: r.updated }) })
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  async function wipe() {
    if (word.trim().toUpperCase() !== wipeWord.toUpperCase()) return
    setBusy("wipe")
    setResult(null)
    try {
      const r = await wipeLeveling(guildId)
      setResult({ ok: true, text: t("leveling.advanced.wipeResult", { n: r.affected }) })
      setWord("")
      void load(0)
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE))
  const cur = Math.floor(offset / PAGE) + 1

  return (
    <div className="space-y-4">
      <Section
        title={t("leveling.v2.log.title")}
        aside={
          <button type="button" onClick={() => void load(offset)} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs hover:bg-white/[0.06] disabled:opacity-50">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {t("leveling.audit.refresh")}
          </button>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input value={user} onChange={(e) => setUser(e.target.value.replace(/\D/g, ""))} placeholder={t("leveling.audit.userIdPlaceholder")} className={cn(fieldCls, "w-full max-w-[260px] py-1.5 font-mono")} />
          <div className="flex flex-wrap gap-1">
            {EVENT_TYPES.map((o) => {
              const on = types.has(o.v)
              return (
                <button
                  key={o.v}
                  type="button"
                  onClick={() =>
                    setTypes((s) => {
                      const n = new Set(s)
                      if (n.has(o.v)) n.delete(o.v)
                      else n.add(o.v)
                      return n
                    })
                  }
                  className={cn("rounded-full border px-2.5 py-1 text-[11px] font-medium", on ? "border-amber-300/70 bg-amber-300/15 text-white" : "border-white/10 bg-white/[0.03] text-white/60 hover:bg-white/[0.06]")}
                >
                  {t(`leveling.audit.types.${o.v}`)}
                </button>
              )
            })}
          </div>
        </div>
        {err && <div className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</div>}
        <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/30">
          <table className="w-full text-xs">
            <thead className="border-b border-white/5 text-white/40">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t("leveling.audit.colTime")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leveling.audit.colUser")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leveling.audit.colType")}</th>
                <th className="px-3 py-2 text-right font-medium">XP</th>
                <th className="px-3 py-2 text-right font-medium">{t("leveling.v2.log.total")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leveling.v2.log.level")}</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && !loading && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-white/40">
                    {t("leveling.audit.noEvents")}
                  </td>
                </tr>
              )}
              {events.map((e) => {
                const meta = EVENT_TYPES.find((o) => o.v === e.eventType)
                return (
                  <tr key={e.id} className="border-b border-white/5 last:border-b-0">
                    <td className="whitespace-nowrap px-3 py-1.5 text-white/60" title={new Date(e.createdAt).toLocaleString()}>
                      {ago(e.createdAt)}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-white/70">
                      <button type="button" onClick={() => setUser(e.discordId)} className="hover:text-white hover:underline">
                        {e.discordId}
                      </button>
                    </td>
                    <td className="px-3 py-1.5">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium", meta?.color ?? "bg-white/10 text-white/60")}>{t(`leveling.audit.types.${e.eventType}`, { defaultValue: e.eventType })}</span>
                    </td>
                    <td className={cn("px-3 py-1.5 text-right font-mono", e.xpAmount >= 0 ? "text-emerald-400" : "text-red-400")}>
                      {e.xpAmount >= 0 ? "+" : ""}
                      {e.xpAmount.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono text-white/80">{Number(e.newTotal).toLocaleString("en-US")}</td>
                    <td className="px-3 py-1.5 text-right text-white/80">{e.newLevel}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex items-center gap-2 text-xs text-white/50">
          <button type="button" onClick={() => void load(Math.max(0, offset - PAGE))} disabled={loading || offset === 0} className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 hover:bg-white/[0.06] disabled:opacity-40">
            {t("leveling.audit.prev")}
          </button>
          <span>{t("leveling.audit.pageInfo", { current: cur, total: pages, n: total.toLocaleString("en-US") })}</span>
          <button type="button" onClick={() => void load(offset + PAGE)} disabled={loading || offset + PAGE >= total} className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 hover:bg-white/[0.06] disabled:opacity-40">
            {t("leveling.audit.next")}
          </button>
        </div>
      </Section>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Section title={t("leveling.v2.log.tools")}>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void recalc()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm hover:bg-white/[0.08] disabled:opacity-50">
              {busy === "recalc" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {t("leveling.advanced.recalc")}
            </button>
            <a href={levelingCsvExportUrl(guildId)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm hover:bg-white/[0.08]">
              <Download className="h-4 w-4" />
              {t("leveling.advanced.exportCsv")}
            </a>
          </div>
          <p className="mt-2 text-xs text-white/40">{t("leveling.v2.log.recalcHint")}</p>
          {result && <p className={cn("mt-2 text-xs", result.ok ? "text-emerald-400" : "text-red-400")}>{result.text}</p>}

          <div className="mt-4 rounded-xl border border-red-500/25 bg-red-500/[0.06] p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-red-200">
              <AlertTriangle className="h-4 w-4" />
              {t("leveling.v2.log.danger")}
            </p>
            <p className="mt-1 text-xs text-red-200/70">{t("leveling.v2.log.wipeText", { word: wipeWord })}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <input value={word} onChange={(e) => setWord(e.target.value)} placeholder={wipeWord} className={cn(fieldCls, "w-[160px] py-1.5")} aria-label={t("leveling.v2.log.wipeText", { word: wipeWord })} />
              <button type="button" onClick={() => void wipe()} disabled={busy !== null || word.trim().toUpperCase() !== wipeWord.toUpperCase()} className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-sm text-red-200 hover:bg-red-500/25 disabled:opacity-40">
                {busy === "wipe" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {t("leveling.advanced.wipe")}
              </button>
            </div>
          </div>
        </Section>

        <Section title={t("leveling.v2.log.fans")}>
          <p className="mb-2 text-xs text-white/45">{t("leveling.watch.topFansDesc")}</p>
          {!fans ? (
            <Loader2 className="h-4 w-4 animate-spin text-white/40" />
          ) : fans.length === 0 ? (
            <p className="text-sm text-white/45">{t("leveling.watch.noFans")}</p>
          ) : (
            <div className="space-y-1">
              {fans.map((r, i) => (
                <div key={r.discordId} className="flex items-center gap-3 rounded-lg border border-white/5 px-3 py-1.5 text-sm">
                  <span className="w-6 text-white/40">#{i + 1}</span>
                  {r.avatarUrl && <img src={r.avatarUrl} alt="" className="h-6 w-6 rounded-full" />}
                  <span className="flex-1 truncate text-white/85">{r.tag ?? r.discordId}</span>
                  <span className="text-xs text-white/50">
                    {Math.floor(r.watchMinutes / 60)}h {r.watchMinutes % 60}m
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  )
}

function ago(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d`
  return new Date(iso).toLocaleDateString()
}

function normalizeHex(s: string): string {
  if (/^#[0-9a-f]{6}$/i.test(s)) return s
  if (/^#[0-9a-f]{3}$/i.test(s)) return "#" + s.slice(1).split("").map((c) => c + c).join("")
  return "#000000"
}
