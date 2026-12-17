import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import {
  Check,
  ExternalLink,
  GripVertical,
  Loader2,
  Plus,
  SmilePlus,
  Trash2,
  Undo2,
  UserRoundCheck,
  Wand2,
  X,
} from "lucide-react"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import {
  addGuildReactionRole,
  createGuildMessage,
  deleteGuildReactionRole,
  getChannels,
  getGuildMessages,
  getGuildReactionRoles,
  getGuildRoles,
  updateGuildMessage,
  updateGuildReactionRole,
  type Channel,
  type GuildMessage,
  type GuildReactionRole,
  type GuildRole,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

/**
 * Owner panel: "Role picker". Every message that hands out roles is a panel —
 * buttons under it (custom_id rr/…) or emoji reactions bound to roles.
 * One page edits them all; one Save writes every changed panel to Discord.
 *
 * Button custom_id formats the bot listens to (botback reaction-roles.components.ts):
 *   rr/<roleId>              toggle
 *   rr/give/<roleId>         give only
 *   rr/take/<roleId>         take only
 *   rr/one/<group>/<roleId>  toggle, and drop the other roles of the same group
 */

type Mode = "toggle" | "give" | "take" | "one"
type Kind = "buttons" | "reactions" | "both"

type Btn = { k: string; emoji: string; label: string; roleId: string; style: 1 | 2 | 3 | 4; mode: Mode; group: string }
type Rx = { k: string; id?: string; emoji: string; roleId: string; origEmoji?: string; origRole?: string }

type Panel = {
  key: string
  msg: GuildMessage | null
  /** For reactions bound to a message the dashboard does not know. */
  channelId: string
  discordMessageId: string | null
  isNew: boolean
  title: string
  text: string
  kind: Kind
  pickOne: boolean
  buttons: Btn[]
  reactions: Rx[]
  /** Rows of the message that are not role buttons (link buttons etc.) — kept as they are. */
  otherRows: unknown[]
}

const COLORS: Record<1 | 2 | 3 | 4, string> = { 1: "#5865F2", 2: "#4E5058", 3: "#248046", 4: "#DA373C" }
const EMOJI = ["🎥", "🦊", "🎮", "🎨", "🎵", "📚", "💻", "🎤", "🔔", "🎁", "📢", "⭐", "💜", "💙", "💚", "💛", "❤️", "🧡", "🤍", "🖤", "✨", "🔥", "🌙", "☁️", "👑", "🛡️", "⚔️", "🍕", "☕", "🐱", "🐶", "🌸", "✅", "❌", "🔞", "👶", "🙋", "💬", "🎬", "📸"]
const MAX_REACTIONS = 20
const NEW_COLOR = 0xb4a6ff

const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))

// ─── Parsing / serialising ─────────────────────────────────

function cidOf(c: Record<string, unknown>): string {
  const v = c.customId ?? c.custom_id
  return typeof v === "string" ? v : ""
}

function parseRoleCid(cid: string): { mode: Mode; roleId: string; group: string } | null {
  let m = /^rr\/one\/([^/]+)\/(\d{17,20})$/.exec(cid)
  if (m) return { mode: "one", group: m[1], roleId: m[2] }
  m = /^rr\/give\/(\d{17,20})$/.exec(cid)
  if (m) return { mode: "give", group: "", roleId: m[1] }
  m = /^rr\/take\/(\d{17,20})$/.exec(cid)
  if (m) return { mode: "take", group: "", roleId: m[1] }
  m = /^rr\/(\d{17,20})$/.exec(cid)
  if (m) return { mode: "toggle", group: "", roleId: m[1] }
  return null
}

function splitComponents(raw: unknown): { buttons: Btn[]; otherRows: unknown[] } {
  const buttons: Btn[] = []
  const otherRows: unknown[] = []
  const rows = Array.isArray(raw) ? raw : []
  for (const row of rows) {
    const comps = ((row as { components?: unknown[] })?.components ?? []) as Record<string, unknown>[]
    const keep: unknown[] = []
    for (const c of comps) {
      const parsed = c && c.type === 2 && !c.url ? parseRoleCid(cidOf(c)) : null
      if (!parsed) {
        keep.push(c)
        continue
      }
      const em = (c.emoji ?? null) as { id?: string; name?: string } | null
      const st = c.style
      buttons.push({
        k: uid(),
        emoji: em?.id ? String(em.id) : em?.name ? String(em.name) : "",
        label: typeof c.label === "string" ? c.label : "",
        roleId: parsed.roleId,
        style: st === 1 || st === 2 || st === 3 || st === 4 ? st : 2,
        mode: parsed.mode,
        group: parsed.group,
      })
    }
    if (keep.length) otherRows.push({ ...(row as object), type: 1, components: keep })
  }
  return { buttons, otherRows }
}

function customEmojiId(v: string): string | null {
  if (/^\d{17,20}$/.test(v)) return v
  const m = /^<a?:\w+:(\d{17,20})>$/.exec(v.trim())
  return m ? m[1] : null
}

function buildCid(b: Btn, pickOne: boolean, group: string): string {
  if (pickOne) return `rr/one/${group}/${b.roleId}`
  if (b.mode === "one") return `rr/one/${b.group || group}/${b.roleId}`
  if (b.mode === "give") return `rr/give/${b.roleId}`
  if (b.mode === "take") return `rr/take/${b.roleId}`
  return `rr/${b.roleId}`
}

function serialize(p: Panel): unknown[] {
  const group = p.buttons.find((b) => b.group)?.group || "pick"
  const roleRows: { type: 1; components: Record<string, unknown>[] }[] = []
  for (const b of p.kind === "reactions" ? [] : p.buttons) {
    const btn: Record<string, unknown> = { type: 2, style: b.style, customId: buildCid(b, p.pickOne, group) }
    if (b.label.trim()) btn.label = b.label.trim().slice(0, 80)
    const em = b.emoji.trim()
    if (em) {
      const id = customEmojiId(em)
      btn.emoji = id ? { id } : { name: em }
    }
    const last = roleRows[roleRows.length - 1]
    if (!last || last.components.length >= 5) roleRows.push({ type: 1, components: [btn] })
    else last.components.push(btn)
  }
  return [...p.otherRows, ...roleRows]
}

/** Stored embeds come in two shapes: the embed itself, or { embeds: [embed, …] } (template installs). */
function firstEmbed(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null
  const list = (raw as { embeds?: unknown }).embeds
  if (Array.isArray(list)) return (list[0] as Record<string, unknown>) ?? null
  return raw as Record<string, unknown>
}

/**
 * The backend renders only a flat embed on edit; a stored { embeds: [...] } would be
 * sent as "no embed" and wipe the text in Discord. So every edit that touches the
 * buttons also sends the embed in the flat shape (same as Message templates does).
 */
function embedFix(m: GuildMessage | null): { embedJson?: Record<string, unknown> } {
  const raw = m?.embedJson as { embeds?: unknown } | null
  if (raw && Array.isArray(raw.embeds) && raw.embeds.length === 1) return { embedJson: raw.embeds[0] as Record<string, unknown> }
  return {}
}

function multiEmbed(m: GuildMessage | null): boolean {
  const raw = m?.embedJson as { embeds?: unknown } | null
  return !!raw && Array.isArray(raw.embeds) && raw.embeds.length > 1
}

function headline(m: GuildMessage | null, fallback: string): string {
  const e = firstEmbed(m?.embedJson) as { title?: unknown; description?: unknown } | null
  const title = typeof e?.title === "string" ? e.title.trim() : ""
  if (title) return title
  const c = m?.content?.trim()
  if (c) return c.split("\n")[0].slice(0, 60)
  const d = typeof e?.description === "string" ? e.description.trim() : ""
  if (d) return d.split("\n")[0].slice(0, 60)
  return fallback
}

function buildPanels(messages: GuildMessage[], bindings: GuildReactionRole[], t: (k: string, o?: Record<string, unknown>) => string): Panel[] {
  const out: Panel[] = []
  const byMsg = new Map<string, GuildReactionRole[]>()
  for (const b of bindings) {
    const list = byMsg.get(b.discordMessageId) ?? []
    list.push(b)
    byMsg.set(b.discordMessageId, list)
  }
  const rxOf = (list: GuildReactionRole[]): Rx[] =>
    list.map((b) => ({ k: uid(), id: b.id, emoji: b.emojiKey, roleId: b.discordRoleId, origEmoji: b.emojiKey, origRole: b.discordRoleId }))

  for (const m of messages) {
    const { buttons, otherRows } = splitComponents(m.componentsJson)
    const rx = byMsg.get(m.discordMessageId) ?? []
    byMsg.delete(m.discordMessageId)
    if (!buttons.length && !rx.length) continue
    const one = buttons.length > 0 && buttons.every((b) => b.mode === "one") && new Set(buttons.map((b) => b.group)).size === 1
    out.push({
      key: m.id,
      msg: m,
      channelId: m.discordChannelId,
      discordMessageId: m.discordMessageId,
      isNew: false,
      title: headline(m, ""),
      text: "",
      kind: buttons.length && rx.length ? "both" : buttons.length ? "buttons" : "reactions",
      pickOne: one,
      buttons: one ? buttons.map((b) => ({ ...b, mode: "toggle" as Mode })) : buttons,
      reactions: rxOf(rx),
      otherRows,
    })
  }
  // Reactions on messages the dashboard never stored (made with /reactionrole or by hand).
  for (const [mid, list] of byMsg) {
    out.push({
      key: `rx:${mid}`,
      msg: null,
      channelId: list[0].discordChannelId,
      discordMessageId: mid,
      isNew: false,
      title: t("reactionRoles.v2.foreignTitle"),
      text: "",
      kind: "reactions",
      pickOne: false,
      buttons: [],
      reactions: rxOf(list),
      otherRows: [],
    })
  }
  return out
}

/** The buttons that fit next to the message's other rows (5 rows × 5 buttons). */
function maxButtons(p: Panel): number {
  return Math.max(0, (5 - p.otherRows.length) * 5)
}

type Problem = { key: string; text: string }

function problems(p: Panel, t: (k: string, o?: Record<string, unknown>) => string): Problem[] {
  const out: Problem[] = []
  if (p.msg && multiEmbed(p.msg) && (p.buttons.length > 0 || p.kind !== "reactions")) out.push({ key: "multi", text: t("reactionRoles.v2.err.multiEmbed") })
  if (p.isNew && !p.channelId) out.push({ key: "ch", text: t("reactionRoles.v2.err.channel") })
  if (p.isNew && !p.title.trim() && !p.text.trim()) out.push({ key: "txt", text: t("reactionRoles.v2.err.text") })
  if (p.kind !== "reactions") {
    const noRole = p.buttons.filter((b) => !b.roleId).length
    if (noRole) out.push({ key: "brole", text: t("reactionRoles.v2.err.buttonRole", { n: noRole }) })
    const bare = p.buttons.filter((b) => !b.label.trim() && !b.emoji.trim()).length
    if (bare) out.push({ key: "blabel", text: t("reactionRoles.v2.err.buttonLabel", { n: bare }) })
    const group = p.buttons.find((b) => b.group)?.group || "pick"
    const ids = p.buttons.filter((b) => b.roleId).map((b) => buildCid(b, p.pickOne, group))
    if (new Set(ids).size !== ids.length) out.push({ key: "bdup", text: t("reactionRoles.v2.err.buttonDup") })
    if (p.buttons.length > maxButtons(p)) out.push({ key: "bmax", text: t("reactionRoles.v2.err.buttonMax", { n: maxButtons(p) }) })
  }
  if (p.kind !== "buttons") {
    const noRole = p.reactions.filter((r) => !r.roleId).length
    if (noRole) out.push({ key: "rrole", text: t("reactionRoles.v2.err.reactionRole", { n: noRole }) })
    const noEmoji = p.reactions.filter((r) => !r.emoji.trim()).length
    if (noEmoji) out.push({ key: "remoji", text: t("reactionRoles.v2.err.reactionEmoji", { n: noEmoji }) })
    const keys = p.reactions.map((r) => customEmojiId(r.emoji) ?? r.emoji.trim()).filter(Boolean)
    if (new Set(keys).size !== keys.length) out.push({ key: "rdup", text: t("reactionRoles.v2.err.reactionDup") })
  }
  if (p.isNew && p.kind === "buttons" && !p.buttons.length) out.push({ key: "empty", text: t("reactionRoles.v2.err.empty") })
  if (p.isNew && p.kind === "reactions" && !p.reactions.length) out.push({ key: "empty", text: t("reactionRoles.v2.err.empty") })
  return out
}

/** Comparable form of what a panel writes to Discord. */
function sig(p: Panel) {
  return JSON.stringify({
    kind: p.kind,
    pickOne: p.pickOne,
    b: p.kind === "reactions" ? [] : p.buttons.map(({ emoji, label, roleId, style, mode, group }) => [emoji, label, roleId, style, mode, group]),
    r: p.kind === "buttons" ? [] : p.reactions.map(({ id, emoji, roleId }) => [id ?? "", emoji, roleId]),
    title: p.title,
    text: p.text,
    channelId: p.channelId,
  })
}

// ─── Page ──────────────────────────────────────────────────

export function GuildAutoRolesPage() {
  const { t } = useTranslation()
  const guildId = useCurrentGuildId()

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [messages, setMessages] = useState<GuildMessage[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [panels, setPanels] = useState<Panel[]>([])
  const [base, setBase] = useState<Panel[]>([])
  const [removed, setRemoved] = useState<Panel[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [showProblems, setShowProblems] = useState(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wroteAny = useRef(false)
  const track = <T,>(pr: Promise<T>) =>
    pr.then((r) => {
      wroteAny.current = true
      return r
    })

  async function load(keepSel?: string | null) {
    if (!guildId) return
    setLoading(true)
    setLoadError(null)
    try {
      const [m, b, r, c] = await Promise.all([
        getGuildMessages(guildId),
        getGuildReactionRoles(guildId),
        getGuildRoles(guildId),
        getChannels(guildId).catch(() => [] as Channel[]),
      ])
      const ps = buildPanels(m, b, t)
      setMessages(m)
      setRoles(r)
      setChannels(c)
      setPanels(ps)
      setBase(ps)
      setRemoved([])
      setConfirmRemove(false)
      setShowProblems(false)
      setSel((prev) => {
        const want = keepSel ?? prev
        return want && ps.some((p) => p.key === want) ? want : (ps[0]?.key ?? null)
      })
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t("reactionRoles.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setSel(null)
    void load(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  const baseSig = useMemo(() => new Map(base.map((p) => [p.key, sig(p)])), [base])
  const changed = panels.filter((p) => p.isNew || baseSig.get(p.key) !== sig(p))
  const dirty = changed.length > 0 || removed.length > 0
  const textChannels = useMemo(() => channels.filter((c) => c.type === 0 || c.type === 5), [channels])
  const channelName = (id: string) => channels.find((c) => c.id === id)?.name ?? messages.find((m) => m.discordChannelId === id)?.channelName ?? "…"
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? ""

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("reactionRoles.selectServer")}</p>
      </div>
    )
  }

  const cur = panels.find((p) => p.key === sel) ?? null
  const curProblems = cur ? problems(cur, t) : []
  const usedMsgIds = new Set(panels.map((p) => p.discordMessageId).filter(Boolean))
  const freeMessages = messages.filter((m) => !usedMsgIds.has(m.discordMessageId))

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 6000)
  }

  function patch(p: Partial<Panel>) {
    if (!cur) return
    setPanels((all) => all.map((x) => (x.key === cur.key ? { ...x, ...p } : x)))
  }

  function newPanel(from: GuildMessage | null) {
    const key = `new:${uid()}`
    const ch = from?.discordChannelId ?? textChannels.find((c) => /role/i.test(c.name))?.id ?? textChannels[0]?.id ?? ""
    const p: Panel = from
      ? {
          key,
          msg: from,
          channelId: from.discordChannelId,
          discordMessageId: from.discordMessageId,
          isNew: false,
          title: headline(from, ""),
          text: "",
          kind: "buttons",
          pickOne: false,
          buttons: [{ k: uid(), emoji: "", label: "", roleId: "", style: 2, mode: "toggle", group: "" }],
          reactions: [],
          otherRows: splitComponents(from.componentsJson).otherRows,
        }
      : {
          key,
          msg: null,
          channelId: ch,
          discordMessageId: null,
          isNew: true,
          title: "",
          text: "",
          kind: "buttons",
          pickOne: false,
          buttons: [{ k: uid(), emoji: "", label: "", roleId: "", style: 2, mode: "toggle", group: "" }],
          reactions: [],
          otherRows: [],
        }
    setPanels((all) => [...all, p])
    setSel(key)
    setAdding(false)
    setConfirmRemove(false)
  }

  function removePanel() {
    if (!cur) return
    const wasSaved = base.some((b) => b.key === cur.key)
    if (wasSaved) setRemoved((r) => [...r, base.find((b) => b.key === cur.key)!])
    const rest = panels.filter((p) => p.key !== cur.key)
    setPanels(rest)
    setSel(rest[0]?.key ?? null)
    setConfirmRemove(false)
  }

  function undo() {
    setFlash(null)
    setPanels(base)
    setRemoved([])
    setConfirmRemove(false)
    setShowProblems(false)
    setSel((s) => (s && base.some((p) => p.key === s) ? s : (base[0]?.key ?? null)))
  }

  async function saveReactions(p: Panel, msgId: string, channelId: string, prev: Rx[]) {
    const want = p.kind === "buttons" ? [] : p.reactions
    const keepIds = new Set(want.filter((r) => r.id).map((r) => r.id))
    for (const r of prev) if (r.id && !keepIds.has(r.id)) await track(deleteGuildReactionRole(guildId!, r.id))
    for (const r of want) {
      if (r.id) {
        const emojiChanged = r.emoji !== r.origEmoji
        if (emojiChanged || r.roleId !== r.origRole) {
          await track(updateGuildReactionRole(guildId!, r.id, {
            ...(emojiChanged ? { emojiKey: r.emoji.trim() } : {}),
            discordRoleId: r.roleId,
          }))
        }
      } else {
        await track(addGuildReactionRole(guildId!, { discordChannelId: channelId, discordMessageId: msgId, emojiKey: r.emoji.trim(), discordRoleId: r.roleId }))
      }
    }
  }

  async function save() {
    if (!guildId) return
    const bad = panels.filter((p) => (p.isNew || baseSig.get(p.key) !== sig(p)) && problems(p, t).length)
    if (bad.length) {
      setShowProblems(true)
      setSel(bad[0].key)
      say(false, t("reactionRoles.v2.fixFirst"))
      return
    }
    setSaving(true)
    wroteAny.current = false
    let done = 0
    let failedAt: Panel | null = null
    let failText = ""
    try {
      for (const p of removed) {
        failedAt = p
        if (p.msg && p.buttons.length) await track(updateGuildMessage(guildId, p.msg.id, { ...embedFix(p.msg), componentsJson: p.otherRows.length ? p.otherRows : null }))
        for (const r of p.reactions) if (r.id) await track(deleteGuildReactionRole(guildId, r.id))
        done++
      }
      for (const p of changed) {
        failedAt = p
        const prev = base.find((b) => b.key === p.key)
        if (p.isNew) {
          const rows = serialize(p)
          const embed: Record<string, unknown> = { color: NEW_COLOR }
          if (p.title.trim()) embed.title = p.title.trim().slice(0, 256)
          if (p.text.trim()) embed.description = p.text.trim().slice(0, 4000)
          const created = await track(createGuildMessage(guildId, {
            discordChannelId: p.channelId,
            embedJson: embed,
            componentsJson: rows.length ? rows : null,
          }))
          await saveReactions(p, created.discordMessageId, created.discordChannelId, [])
        } else {
          const prevButtons = prev && prev.kind !== "reactions" ? prev.buttons : []
          const buttonsChanged =
            JSON.stringify(serialize(p)) !== JSON.stringify(prev ? serialize(prev) : p.otherRows) || (prevButtons.length > 0 && p.kind === "reactions")
          if (p.msg && buttonsChanged) {
            const rows = serialize(p)
            await track(updateGuildMessage(guildId, p.msg.id, { ...embedFix(p.msg), componentsJson: rows.length ? rows : null }))
          }
          if (p.discordMessageId) await saveReactions(p, p.discordMessageId, p.channelId, prev?.reactions ?? [])
        }
        done++
      }
      failedAt = null
    } catch (e) {
      failText = e instanceof Error ? e.message : t("reactionRoles.v2.saveFailed")
    } finally {
      setSaving(false)
    }
    if (failedAt && done === 0 && !wroteAny.current) {
      // Nothing reached Discord: keep the edits on screen so they can be fixed and saved again.
      say(false, t("reactionRoles.v2.saveNone", { title: failedAt.title || channelName(failedAt.channelId), error: failText }))
      return
    }
    const keep = sel && !sel.startsWith("new:") ? sel : null
    await load(keep)
    if (failedAt) {
      say(false, t("reactionRoles.v2.savePartly", { title: failedAt.title || channelName(failedAt.channelId), error: failText, n: done }))
    } else {
      say(true, t("reactionRoles.v2.saved"))
    }
  }

  // ─── Render ──────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <UserRoundCheck className="h-7 w-7 text-violet-400" />
          {t("reactionRoles.v2.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("reactionRoles.v2.sub")}</p>
        <HelpLink to="role-picker" />
      </div>

      {loading && panels.length === 0 && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {loadError && !loading && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{loadError}</div>
      )}

      {!loadError && !(loading && panels.length === 0) && (
        <div className="lc-rr-grid grid grid-cols-1 items-start gap-4">
          {/* ── Panels ── */}
          <nav className="space-y-2" aria-label={t("reactionRoles.v2.listTitle")}>
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{t("reactionRoles.v2.listTitle")}</p>
            {panels.map((p) => {
              const n = p.kind === "reactions" ? p.reactions.length : p.kind === "buttons" ? p.buttons.length : p.buttons.length + p.reactions.length
              const isDirty = p.isNew || baseSig.get(p.key) !== sig(p)
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setSel(p.key)
                    setConfirmRemove(false)
                  }}
                  aria-current={p.key === sel}
                  className={cn(
                    "flex w-full flex-col gap-1.5 rounded-2xl border px-3 py-2.5 text-left transition-colors",
                    p.key === sel ? "border-amber-300/70 bg-amber-300/[0.07]" : "border-white/10 bg-[#11111c] hover:border-white/25",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{p.title || t("reactionRoles.v2.untitled")}</span>
                    {isDirty && <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" title={t("reactionRoles.v2.dirty")} />}
                  </span>
                  <span className="truncate text-[11.5px] text-white/45">#{channelName(p.channelId)}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        p.kind === "reactions" ? "bg-emerald-400/15 text-emerald-300" : "bg-violet-400/15 text-violet-200",
                      )}
                    >
                      {t(`reactionRoles.v2.kind.${p.kind}`)} · {n}
                    </span>
                    {p.isNew && <span className="rounded-full bg-amber-300/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">{t("reactionRoles.v2.newBadge")}</span>}
                  </span>
                  {p.kind !== "reactions" && p.buttons.length > 0 && (
                    <span className="flex flex-wrap gap-[3px]" aria-hidden="true">
                      {p.buttons.slice(0, 15).map((b) => (
                        <i key={b.k} className="h-[6px] w-5 rounded-[3px]" style={{ background: COLORS[b.style] }} />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}

            {!adding ? (
              <button
                type="button"
                onClick={() => (freeMessages.length ? setAdding(true) : newPanel(null))}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 px-3 py-3 text-sm font-semibold text-white/75 hover:border-amber-300/70 hover:text-amber-200"
              >
                <Plus className="h-4 w-4" />
                {t("reactionRoles.v2.newPanel")}
              </button>
            ) : (
              <div className="space-y-2 rounded-2xl border border-white/15 bg-[#11111c] p-3">
                <p className="text-xs font-semibold text-white/70">{t("reactionRoles.v2.newHow")}</p>
                <button
                  type="button"
                  onClick={() => newPanel(null)}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-white hover:bg-white/10"
                >
                  {t("reactionRoles.v2.newMessage")}
                </button>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const m = freeMessages.find((x) => x.id === e.target.value)
                    if (m) newPanel(m)
                  }}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-2 py-2 text-sm text-white outline-none focus:border-violet-500/60"
                  aria-label={t("reactionRoles.v2.attachExisting")}
                >
                  <option value="">{t("reactionRoles.v2.attachExisting")}</option>
                  {freeMessages.map((m) => (
                    <option key={m.id} value={m.id}>
                      {headline(m, t("reactionRoles.v2.untitled"))} · #{m.channelName}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={() => setAdding(false)} className="w-full text-xs text-white/50 hover:text-white/80">
                  {t("reactionRoles.reactions.cancel")}
                </button>
              </div>
            )}
          </nav>

          {/* ── Editor ── */}
          <div className="min-w-0 space-y-3">
            {!cur ? (
              <section className="rounded-2xl border border-white/5 bg-[#11111c] p-6">
                <p className="text-base font-semibold text-white">{t("reactionRoles.v2.emptyTitle")}</p>
                <p className="mt-1 text-sm text-white/55">{t("reactionRoles.v2.emptyText")}</p>
                <button
                  type="button"
                  onClick={() => newPanel(null)}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-semibold text-white"
                >
                  <Plus className="h-4 w-4" />
                  {t("reactionRoles.v2.newPanel")}
                </button>
              </section>
            ) : (
              <Editor
                key={cur.key}
                guildId={guildId}
                panel={cur}
                patch={patch}
                roles={roles}
                channels={textChannels}
                channelName={channelName}
                problems={showProblems ? curProblems : []}
                dirty={dirty}
              />
            )}
          </div>

          {/* ── Preview ── */}
          {cur && (
            <aside className="lc-rr-preview min-w-0 space-y-2">
              <p className="text-sm font-semibold text-white">{t("reactionRoles.v2.preview")}</p>
              <Preview panel={cur} roleName={roleName} channelName={channelName} />
            </aside>
          )}
        </div>
      )}

      {!loadError && !(loading && panels.length === 0) && (
        <div className="sticky bottom-[-24px] z-20 pb-6 pt-3" style={{ background: "linear-gradient(to top, #1c1846 72%, rgba(28,24,70,0))" }}>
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
              <span className="min-w-0">{flash ? flash.text : dirty ? t("reactionRoles.v2.dirty") : t("reactionRoles.v2.clean")}</span>
            </span>
            {cur &&
              (confirmRemove ? (
                <span className="flex flex-wrap items-center gap-2 text-sm text-red-200">
                  {cur.isNew || !base.some((b) => b.key === cur.key) ? t("reactionRoles.v2.removeDraftQ") : t("reactionRoles.v2.removeQ")}
                  <button type="button" onClick={removePanel} className="rounded-xl border border-red-400/40 px-3 py-1.5 font-medium text-red-200 hover:bg-red-500/10">
                    {t("reactionRoles.v2.removeYes")}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-white/80 hover:bg-white/5">
                    {t("reactionRoles.v2.removeNo")}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRemove(true)}
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl border border-red-400/30 px-3 py-2 text-sm font-medium text-red-200 hover:bg-red-500/10 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                  {t("reactionRoles.v2.remove")}
                </button>
              ))}
            <button
              type="button"
              onClick={undo}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
              {t("reactionRoles.v2.undo")}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {t("reactionRoles.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Editor ────────────────────────────────────────────────

function Editor({
  guildId,
  panel: p,
  patch,
  roles,
  channels,
  channelName,
  problems: probs,
  dirty,
}: {
  guildId: string
  panel: Panel
  patch: (p: Partial<Panel>) => void
  roles: GuildRole[]
  channels: Channel[]
  channelName: (id: string) => string
  problems: Problem[]
  dirty: boolean
}) {
  const { t } = useTranslation()
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [modeOpen, setModeOpen] = useState<Set<string>>(new Set())
  const max = maxButtons(p)

  function setButtons(next: Btn[]) {
    patch({ buttons: next })
  }
  function setReactions(next: Rx[]) {
    patch({ reactions: next })
  }

  function switchKind(k: "buttons" | "reactions") {
    if (p.kind === k) return
    if (k === "reactions") {
      // Carry the roles over so nothing typed is lost.
      const have = new Set(p.reactions.map((r) => r.roleId))
      const carried = p.buttons
        .filter((b) => b.roleId && !have.has(b.roleId))
        .map((b) => ({ k: uid(), emoji: b.emoji && !customEmojiId(b.emoji) ? b.emoji : "", roleId: b.roleId }))
      const list = [...p.reactions, ...carried].slice(0, MAX_REACTIONS)
      patch({ kind: "reactions", reactions: list.length ? list : [{ k: uid(), emoji: "", roleId: "" }] })
    } else {
      const have = new Set(p.buttons.map((b) => b.roleId))
      const carried: Btn[] = p.reactions
        .filter((r) => r.roleId && !have.has(r.roleId))
        .map((r) => ({ k: uid(), emoji: customEmojiId(r.emoji) ? "" : r.emoji, label: roleNameOf(roles, r.roleId), roleId: r.roleId, style: 2, mode: "toggle", group: "" }))
      const list = [...p.buttons, ...carried].slice(0, Math.max(max, 1))
      patch({ kind: "buttons", buttons: list.length ? list : [{ k: uid(), emoji: "", label: "", roleId: "", style: 2, mode: "toggle", group: "" }] })
    }
  }

  const discordUrl = p.discordMessageId ? `https://discord.com/channels/${guildId}/${p.channelId}/${p.discordMessageId}` : null
  const showButtons = p.kind !== "reactions"
  const showReactions = p.kind !== "buttons"

  return (
    <>
      {/* Message */}
      <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
        {p.isNew ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="text-sm font-semibold text-white">{t("reactionRoles.v2.message")}</h2>
              <span className="text-xs text-white/45">{t("reactionRoles.v2.newNote")}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={p.channelId}
                onChange={(e) => patch({ channelId: e.target.value })}
                aria-label={t("reactionRoles.v2.channel")}
                className="min-w-[180px] rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
              >
                <option value="">{t("reactionRoles.v2.pickChannel")}</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    # {c.name}
                  </option>
                ))}
              </select>
              <input
                value={p.title}
                onChange={(e) => patch({ title: e.target.value })}
                maxLength={256}
                placeholder={t("reactionRoles.v2.titlePh")}
                className="min-w-[200px] flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
              />
            </div>
            <textarea
              value={p.text}
              onChange={(e) => patch({ text: e.target.value })}
              rows={2}
              maxLength={4000}
              placeholder={t("reactionRoles.v2.textPh")}
              className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/40 p-3 text-sm text-white outline-none focus:border-violet-500/60"
            />
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-sm font-semibold text-white">{t("reactionRoles.v2.message")}</h2>
              <span className="min-w-0 truncate text-sm text-white/70">
                {p.title ? `«${p.title}» · ` : ""}#{channelName(p.channelId)}
              </span>
              <span className="flex-1" />
              {discordUrl && (
                <a href={discordUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-sm text-white/80 hover:bg-white/5">
                  {t("reactionRoles.v2.openDiscord")}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {p.msg &&
                (dirty ? (
                  <span className="rounded-xl border border-white/10 px-3 py-1.5 text-sm text-white/40" title={t("reactionRoles.v2.saveBeforeLeave")}>
                    {t("reactionRoles.v2.editText")}
                  </span>
                ) : (
                  <Link to={`/server-messages?edit=${p.msg.id}`} className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-sm text-white/80 hover:bg-white/5">
                    {t("reactionRoles.v2.editText")}
                  </Link>
                ))}
            </div>
            <p className="mt-2 text-xs text-white/45">{p.msg ? t("reactionRoles.v2.textHint") : t("reactionRoles.v2.foreignHint")}</p>
          </>
        )}
      </section>

      {/* Kind + rows */}
      <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-white">{t("reactionRoles.v2.how")}</h2>
          {p.kind === "both" ? (
            <span className="text-xs text-white/55">{t("reactionRoles.v2.bothNote")}</span>
          ) : (
            <div className="flex rounded-xl border border-white/10 bg-black/30 p-0.5">
              {(["buttons", "reactions"] as const).map((k) => {
                const disabled = k === "buttons" && !p.msg && !p.isNew
                return (
                  <button
                    key={k}
                    type="button"
                    disabled={disabled}
                    title={disabled ? t("reactionRoles.v2.foreignNoButtons") : undefined}
                    onClick={() => switchKind(k)}
                    className={cn(
                      "rounded-[10px] px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-40",
                      p.kind === k ? "bg-violet-500/25 text-white" : "text-white/55 hover:text-white/85",
                    )}
                  >
                    {t(`reactionRoles.v2.kind.${k}`)}
                  </button>
                )
              })}
            </div>
          )}
          {p.kind !== "both" && (
            <span className="text-xs text-white/50">{t(p.kind === "buttons" ? "reactionRoles.v2.howButtons" : "reactionRoles.v2.howReactions")}</span>
          )}
        </div>

        {showButtons && (
          <div className="mt-3">
            {p.kind === "both" && <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-white/50">{t("reactionRoles.v2.kind.buttons")}</p>}
            <label className="mb-3 flex w-fit cursor-pointer items-center gap-2 text-sm text-white/80">
              <input
                type="checkbox"
                checked={p.pickOne}
                onChange={(e) => patch({ pickOne: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
              {t("reactionRoles.v2.pickOne")}
              <span className="text-xs text-white/45">{t("reactionRoles.v2.pickOneHint")}</span>
            </label>
            {p.buttons.length > 0 && (
              <div className="mb-1 hidden grid-cols-[16px_40px_minmax(0,1fr)_minmax(0,1fr)_112px_32px] gap-2 px-1.5 text-[11px] font-semibold text-white/45 md:grid">
                <span />
                <span>{t("reactionRoles.v2.col.emoji")}</span>
                <span>{t("reactionRoles.v2.col.label")}</span>
                <span>{t("reactionRoles.v2.col.role")}</span>
                <span>{t("reactionRoles.v2.col.color")}</span>
                <span />
              </div>
            )}
            <div className="space-y-1.5">
              {p.buttons.map((b, i) => {
                const upd = (x: Partial<Btn>) => setButtons(p.buttons.map((y, n) => (n === i ? { ...y, ...x } : y)))
                const openMode = modeOpen.has(b.k) || (b.mode !== "toggle" && !p.pickOne)
                return (
                  <div
                    key={b.k}
                    draggable
                    onDragStart={() => setDragFrom(i)}
                    onDragEnd={() => setDragFrom(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragFrom == null || dragFrom === i) return
                      const next = [...p.buttons]
                      const [x] = next.splice(dragFrom, 1)
                      next.splice(i, 0, x)
                      setButtons(next)
                      setDragFrom(null)
                    }}
                    className={cn(
                      "grid grid-cols-[16px_40px_minmax(0,1fr)_32px] items-center gap-2 rounded-xl border border-white/10 bg-black/25 p-1.5 md:grid-cols-[16px_40px_minmax(0,1fr)_minmax(0,1fr)_112px_32px]",
                      dragFrom === i && "opacity-40",
                    )}
                  >
                    <GripVertical className="h-4 w-4 cursor-grab text-white/35" aria-hidden="true" />
                    <EmojiPicker value={b.emoji} onChange={(emoji) => upd({ emoji })} allowCustomId />
                    <input
                      value={b.label}
                      onChange={(e) => upd({ label: e.target.value })}
                      maxLength={80}
                      placeholder={t("reactionRoles.v2.labelPh")}
                      aria-label={t("reactionRoles.v2.col.label")}
                      className="min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-500/60"
                    />
                    <button
                      type="button"
                      onClick={() => setButtons(p.buttons.filter((_, n) => n !== i))}
                      aria-label={t("reactionRoles.v2.removeRow")}
                      className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-red-500/10 hover:text-red-400 md:col-start-6 md:row-start-1"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <div className="col-start-3 md:col-start-4 md:row-start-1">
                      <RoleSelect
                        roles={roles}
                        value={b.roleId}
                        onChange={(roleId) => upd({ roleId, label: !b.label || b.label === roleNameOf(roles, b.roleId) ? roleNameOf(roles, roleId) : b.label })}
                      />
                    </div>
                    <div className="col-start-3 flex items-center gap-1.5 md:col-start-5 md:row-start-1" role="radiogroup" aria-label={t("reactionRoles.v2.col.color")}>
                      {([1, 2, 3, 4] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          aria-checked={b.style === c}
                          aria-label={t(`reactionRoles.v2.colors.${c}`)}
                          title={t(`reactionRoles.v2.colors.${c}`)}
                          onClick={() => upd({ style: c })}
                          className={cn("h-5 w-5 rounded-full border-2", b.style === c ? "border-white" : "border-transparent")}
                          style={{ background: COLORS[c] }}
                        />
                      ))}
                    </div>
                    {!p.pickOne && (
                      <div className="col-start-3 col-end-[-1] flex flex-wrap items-center gap-1.5 px-0.5 text-xs text-white/50 md:col-end-6">
                        {openMode ? (
                          <>
                            <span>{t("reactionRoles.v2.modeLabel")}</span>
                            {(["toggle", "give", "take", ...(b.mode === "one" ? ["one" as const] : [])] as Mode[]).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => upd({ mode: m })}
                                className={cn(
                                  "whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium",
                                  b.mode === m ? "border-violet-400 bg-violet-400/15 text-white" : "border-white/10 text-white/55 hover:text-white/85",
                                )}
                              >
                                {t(`reactionRoles.v2.mode.${m}`)}
                              </button>
                            ))}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setModeOpen((s) => new Set(s).add(b.k))}
                            className="underline decoration-white/25 underline-offset-2 hover:text-white/80"
                          >
                            {t("reactionRoles.v2.modeDefault")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              {p.buttons.length < max && (
                <button
                  type="button"
                  onClick={() => setButtons([...p.buttons, { k: uid(), emoji: "", label: "", roleId: "", style: 2, mode: "toggle", group: "" }])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("reactionRoles.v2.addButton")}
                </button>
              )}
              <span className="text-xs text-white/45">{t("reactionRoles.v2.buttonsMeta", { n: p.buttons.length, max })}</span>
            </div>
          </div>
        )}

        {showReactions && (
          <div className="mt-3">
            {p.kind === "both" && <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-white/50">{t("reactionRoles.v2.kind.reactions")}</p>}
            {p.reactions.length > 0 && (
              <div className="mb-1 grid grid-cols-[40px_16px_minmax(0,1fr)_32px] gap-2 px-1.5 text-[11px] font-semibold text-white/45">
                <span>{t("reactionRoles.v2.col.emoji")}</span>
                <span />
                <span>{t("reactionRoles.v2.col.role")}</span>
                <span />
              </div>
            )}
            <div className="space-y-1.5">
              {p.reactions.map((r, i) => {
                const upd = (x: Partial<Rx>) => setReactions(p.reactions.map((y, n) => (n === i ? { ...y, ...x } : y)))
                return (
                  <div key={r.k} className="grid grid-cols-[40px_16px_minmax(0,1fr)_32px] items-center gap-2 rounded-xl border border-white/10 bg-black/25 p-1.5">
                    <EmojiPicker value={r.emoji} onChange={(emoji) => upd({ emoji })} />
                    <span className="text-center text-white/35">→</span>
                    <RoleSelect roles={roles} value={r.roleId} onChange={(roleId) => upd({ roleId })} />
                    <button
                      type="button"
                      onClick={() => setReactions(p.reactions.filter((_, n) => n !== i))}
                      aria-label={t("reactionRoles.v2.removeRow")}
                      className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-red-500/10 hover:text-red-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              {p.reactions.length < MAX_REACTIONS && (
                <button
                  type="button"
                  onClick={() => setReactions([...p.reactions, { k: uid(), emoji: "", roleId: "" }])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("reactionRoles.v2.addReaction")}
                </button>
              )}
              <span className="text-xs text-white/45">{t("reactionRoles.v2.reactionsMeta", { n: p.reactions.length, max: MAX_REACTIONS })}</span>
            </div>
          </div>
        )}

        {probs.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-xs text-amber-200">
            {probs.map((x) => (
              <li key={x.key}>{x.text}</li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-white/40">{t("reactionRoles.v2.hierarchyHint")}</p>
      </section>
    </>
  )
}

function roleNameOf(roles: GuildRole[], id: string): string {
  return roles.find((r) => r.id === id)?.name ?? ""
}

function RoleSelect({ roles, value, onChange }: { roles: GuildRole[]; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const known = !value || roles.some((r) => r.id === value)
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={t("reactionRoles.v2.col.role")}
      className={cn(
        "w-full min-w-0 rounded-lg border bg-black/40 px-2 py-2 text-sm text-white outline-none focus:border-violet-500/60",
        value ? "border-white/10" : "border-amber-300/40",
      )}
    >
      <option value="">{t("reactionRoles.reactions.pickRole")}</option>
      {!known && <option value={value}>{t("reactionRoles.v2.goneRole")}</option>}
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </select>
  )
}

function EmojiView({ value, className }: { value: string; className?: string }) {
  const id = customEmojiId(value)
  if (id) return <img src={`https://cdn.discordapp.com/emojis/${id}.png?size=48`} alt="" className={cn("h-5 w-5 object-contain", className)} />
  return <span className={className}>{value}</span>
}

function EmojiPicker({ value, onChange, allowCustomId }: { value: string; onChange: (v: string) => void; allowCustomId?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [custom, setCustom] = useState("")
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  function applyCustom() {
    const v = custom.trim()
    if (!v) return
    const id = customEmojiId(v)
    onChange(allowCustomId && id ? id : v)
    setCustom("")
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("reactionRoles.v2.pickEmoji")}
        aria-expanded={open}
        className={cn(
          "grid h-9 w-10 place-items-center rounded-lg border bg-white/[0.04] text-lg hover:border-amber-300/60",
          open ? "border-amber-300/70" : "border-white/15",
        )}
      >
        {value ? <EmojiView value={value} /> : <SmilePlus className="h-4 w-4 text-white/40" />}
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-40 w-[300px] rounded-xl border border-white/15 bg-[#15151f] p-2 shadow-2xl">
          <div className="grid grid-cols-8 gap-1">
            {EMOJI.map((e) => (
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
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  applyCustom()
                }
              }}
              placeholder={t("reactionRoles.v2.customEmojiPh")}
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-white outline-none focus:border-violet-500/60"
            />
            <button type="button" onClick={applyCustom} className="rounded-lg border border-white/10 px-2 text-xs text-white/80 hover:bg-white/5">
              OK
            </button>
          </div>
          <p className="mt-1.5 text-[10.5px] leading-snug text-white/40">{t("reactionRoles.v2.customEmojiHint")}</p>
          {value && allowCustomId && (
            <button
              type="button"
              onClick={() => {
                onChange("")
                setOpen(false)
              }}
              className="mt-1.5 w-full rounded-lg py-1 text-xs text-white/55 hover:bg-white/5"
            >
              {t("reactionRoles.v2.noEmoji")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Preview ───────────────────────────────────────────────

function Preview({ panel: p, roleName, channelName }: { panel: Panel; roleName: (id: string) => string; channelName: (id: string) => string }) {
  const { t } = useTranslation()
  const [have, setHave] = useState<Set<string>>(new Set())
  const [reply, setReply] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const e = p.isNew ? { title: p.title, description: p.text, color: NEW_COLOR } : firstEmbed(p.msg?.embedJson)
  const title = typeof e?.title === "string" ? e.title : ""
  const desc = typeof e?.description === "string" ? e.description : ""
  const color = typeof e?.color === "number" ? `#${e.color.toString(16).padStart(6, "0")}` : "#b4a6ff"
  const img = (e?.image as { url?: string } | undefined)?.url
  const content = p.isNew ? "" : (p.msg?.content ?? "")

  function show(text: string) {
    setReply(text)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setReply(null), 3500)
  }

  function pressButton(b: Btn) {
    if (!b.roleId) return show(t("reactionRoles.v2.pvNoRole"))
    const name = roleName(b.roleId) || "role"
    const next = new Set(have)
    const has = have.has(b.roleId)
    const mode = p.pickOne ? "one" : b.mode
    if (mode === "give") {
      if (has) return show(`You already have the **${name}** role.`)
      next.add(b.roleId)
      setHave(next)
      return show(`Role **${name}** granted.`)
    }
    if (mode === "take") {
      if (!has) return show(`You did not have the **${name}** role.`)
      next.delete(b.roleId)
      setHave(next)
      return show(`Role **${name}** removed.`)
    }
    if (has) {
      next.delete(b.roleId)
      setHave(next)
      return show(`Role **${name}** removed.`)
    }
    if (mode === "one") for (const o of p.buttons) if (o.roleId !== b.roleId) next.delete(o.roleId)
    next.add(b.roleId)
    setHave(next)
    show(`Role **${name}** granted.`)
  }

  const otherButtons: { label: string; url?: string }[] = []
  for (const row of p.otherRows) for (const c of ((row as { components?: unknown[] }).components ?? []) as Record<string, unknown>[]) otherButtons.push({ label: String(c.label ?? ""), url: typeof c.url === "string" ? c.url : undefined })

  return (
    <div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          # {channelName(p.channelId)}
        </div>
        <div className="flex gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: "#5865f2", color: "#fff" }}>
            UP
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
              Level UP
              <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
                APP
              </span>
            </div>
            {content && (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                {content}
              </p>
            )}
            {(title || desc || img) && (
              <div className="mt-1.5 max-w-[420px] rounded px-3.5 py-2.5" style={{ background: "#2b2d31", borderLeft: `4px solid ${color}` }}>
                {title && <p className="mb-1 font-semibold" style={{ color: "#f2f3f5" }}>{title}</p>}
                {desc && (
                  <p className="whitespace-pre-wrap break-words text-sm leading-[1.4]" style={{ color: "#dbdee1" }}>
                    {desc}
                  </p>
                )}
                {img && <img src={img} alt="" className="mt-2 max-h-40 rounded" />}
              </div>
            )}
            {!content && !title && !desc && !img && (
              <p className="mt-0.5 text-sm" style={{ color: "#949ba4" }}>
                {p.msg || p.isNew ? t("reactionRoles.v2.pvEmpty") : t("reactionRoles.v2.pvForeign")}
              </p>
            )}

            {(otherButtons.length > 0 || (p.kind !== "reactions" && p.buttons.length > 0)) && (
              <div className="mt-2 flex max-w-[440px] flex-wrap gap-2">
                {otherButtons.map((b, i) => (
                  <span key={`o${i}`} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                    {b.label}
                    {b.url && <ExternalLink className="h-3.5 w-3.5" />}
                  </span>
                ))}
                {p.kind !== "reactions" &&
                  p.buttons.map((b, i) => (
                    <span key={b.k} className="contents">
                      {i > 0 && i % 5 === 0 && <span className="basis-full" />}
                      <button
                        type="button"
                        onClick={() => pressButton(b)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium text-white transition hover:brightness-110"
                        style={{ background: COLORS[b.style] }}
                      >
                        {b.emoji && <EmojiView value={b.emoji} />}
                        {b.label || (!b.emoji ? "…" : "")}
                      </button>
                    </span>
                  ))}
              </div>
            )}

            {p.kind !== "buttons" && p.reactions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {p.reactions.map((r) => {
                  const me = !!r.roleId && have.has(r.roleId)
                  return (
                    <button
                      key={r.k}
                      type="button"
                      onClick={() => {
                        if (!r.roleId) return show(t("reactionRoles.v2.pvNoRole"))
                        const next = new Set(have)
                        if (me) next.delete(r.roleId)
                        else next.add(r.roleId)
                        setHave(next)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-sm"
                      style={{ background: me ? "rgba(88,101,242,.25)" : "#2b2d31", border: `1px solid ${me ? "#5865f2" : "#3f4147"}`, color: "#dbdee1" }}
                    >
                      {r.emoji ? <EmojiView value={r.emoji} /> : "?"}
                      <span>{me ? 2 : 1}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {reply && (
              <div className="mt-3">
                <div className="inline-block rounded-lg px-3 py-2 text-sm" style={{ background: "#2b2d31", color: "#dbdee1" }}>
                  {reply.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
                </div>
                <p className="mt-1 text-[11.5px]" style={{ color: "#949ba4" }}>
                  {t("reactionRoles.v2.pvOnlyYou")}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-white/45">
        {t(p.kind === "reactions" ? "reactionRoles.v2.pvHintReactions" : "reactionRoles.v2.pvHintButtons")}
      </p>
    </div>
  )
}
