import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useSearchParams } from "react-router-dom"
import {
  Check,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Palette,
  Pause,
  Play,
  Search,
  SmilePlus,
  Trash2,
  X,
} from "lucide-react"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"
import {
  createGuildMessage,
  createScheduledPost,
  deleteGuildMessage,
  deleteScheduledPost,
  getChannels,
  getGuildMessages,
  getGuildRoles,
  listScheduledPosts,
  resendGuildMessage,
  updateGuildMessage,
  updateScheduledPost,
  uploadFile,
  type Channel,
  type GuildMessage,
  type GuildRole,
  type ScheduledPost,
  type ScheduledPostInput,
  type TemplateButton,
} from "@/lib/api"
import { usePremium } from "@/contexts/premium-context"
import { PremiumChip, usePremiumModal } from "@/components/premium"
import { friendlyToMentions, mentionsToFriendly } from "@/lib/discord-mentions"
import { MAX_TEMPLATE_BUTTONS, usableButtons, validateButtonsClientSide } from "@/components/template-buttons-editor"
import { cn } from "@/lib/utils"
import { HelpLink } from "@/components/help-link"

/**
 * Owner panel: Messages. Three tabs — write, published, scheduled — and one
 * simple editor: title + text, then optional picture, colour, link buttons and
 * "text above the card" (the only place mentions ping). A message turns into a
 * card (embed) as soon as it has a title, colour or picture.
 *
 * Embed keys this editor does not show (fields, thumbnail, footer, author, url)
 * are carried over untouched on save.
 */

type Tab = "write" | "posted" | "scheduled"
const HELP_TAB: Record<Tab, string> = { write: "messages#write", posted: "messages#edit", scheduled: "messages#schedule" }
type When = "now" | "once" | "daily" | "weekly" | "monthly"

type Draft = {
  channelId: string
  title: string
  text: string
  /** Plain text above the card. Only used when the message is a card. */
  above: string
  showAbove: boolean
  color: string
  image: string
  links: TemplateButton[]
  when: When
  date: string
  time: string
  /** Local weekdays, 0 = Sunday (JS getDay). */
  days: number[]
  dayOfMonth: number
  /** Embed keys we keep as they are. */
  extra: Record<string, unknown>
}

type Editing = { kind: "msg"; id: string } | { kind: "post"; id: string } | null

const PALETTE = ["#b4a6ff", "#ffda78", "#ff9ac2", "#8ddac5", "#5865f2", "#ed4245", "#57f287", "#f0b232"]
const SHOWN_KEYS = ["title", "description", "color", "image"]
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] // Mon … Sun
const EMOJI = ["✨", "🎉", "🎮", "🔴", "📢", "💜", "🌙", "⭐", "🔥", "🎁", "📜", "☁️", "👋", "❤️", "✅", "📌"]

const pad = (n: number) => String(n).padStart(2, "0")
const hexToInt = (h: string) => parseInt(h.replace("#", ""), 16)
const intToHex = (n: unknown) => (typeof n === "number" ? `#${n.toString(16).padStart(6, "0")}` : "")

function todayPlus(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function blankDraft(channelId = ""): Draft {
  return {
    channelId,
    title: "",
    text: "",
    above: "",
    showAbove: false,
    color: "",
    image: "",
    links: [],
    when: "now",
    date: todayPlus(1),
    time: "18:00",
    days: [5],
    dayOfMonth: 1,
    extra: {},
  }
}

function firstEmbed(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null
  const list = (raw as { embeds?: unknown }).embeds
  if (Array.isArray(list)) return (list[0] as Record<string, unknown>) ?? null
  return raw as Record<string, unknown>
}

function multiEmbed(raw: unknown): boolean {
  const list = (raw as { embeds?: unknown } | null)?.embeds
  return Array.isArray(list) && list.length > 1
}

function roleButtonCount(components: unknown): number {
  let n = 0
  for (const row of Array.isArray(components) ? components : []) {
    for (const c of ((row as { components?: unknown[] })?.components ?? []) as Record<string, unknown>[]) {
      const id = c?.customId ?? c?.custom_id
      if (typeof id === "string" && id.startsWith("rr/")) n++
    }
  }
  return n
}

function linksFromComponents(components: unknown): TemplateButton[] {
  const out: TemplateButton[] = []
  for (const row of Array.isArray(components) ? components : []) {
    for (const c of ((row as { components?: unknown[] })?.components ?? []) as Record<string, unknown>[]) {
      if (typeof c?.url !== "string") continue
      const e = c.emoji as { id?: string; name?: string; animated?: boolean } | undefined
      out.push({ label: String(c.label ?? ""), url: c.url, emoji: e?.id ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : (e?.name ?? null), style: 5 })
    }
  }
  return out
}

/** Link buttons as a raw Discord action row (scheduled posts send components as stored). */
function linksToComponents(links: TemplateButton[]): unknown[] | null {
  const usable = usableButtons(links)
  if (!usable.length) return null
  return [
    {
      type: 1,
      components: usable.map((b) => {
        const btn: Record<string, unknown> = { type: 2, style: 5, label: b.label, url: b.url }
        const em = b.emoji?.trim()
        if (em) {
          const m = /^<(a?):(\w+):(\d+)>$/.exec(em)
          btn.emoji = m ? { id: m[3], name: m[2], animated: m[1] === "a" } : { name: em }
        }
        return btn
      }),
    },
  ]
}

// ── Weekly schedule: the bot works in UTC, people pick local days ──

/** Local day+time → the UTC day+time the bot stores. */
function localToUtc(days: number[], time: string): { days: number[]; time: string } {
  const [h, m] = time.split(":").map(Number)
  const ref = new Date()
  ref.setHours(h, m, 0, 0)
  const shift = (ref.getUTCDay() - ref.getDay() + 7) % 7 // 0, 1 or 6
  return {
    days: [...new Set(days.map((d) => (d + shift) % 7))].sort(),
    time: `${pad(ref.getUTCHours())}:${pad(ref.getUTCMinutes())}`,
  }
}

function utcToLocal(days: number[], time: string): { days: number[]; time: string } {
  const [h, m] = time.split(":").map(Number)
  const ref = new Date()
  ref.setUTCHours(h, m, 0, 0)
  const shift = (ref.getDay() - ref.getUTCDay() + 7) % 7
  return {
    days: [...new Set(days.map((d) => (d + shift) % 7))].sort(),
    time: `${pad(ref.getHours())}:${pad(ref.getMinutes())}`,
  }
}

// ── Message ↔ draft ──

function draftFromMessage(m: GuildMessage, channels: Channel[], roles: GuildRole[]): Draft {
  const e = firstEmbed(m.embedJson) ?? {}
  const friendly = (s: unknown) => (typeof s === "string" ? mentionsToFriendly(s, channels, roles) : "")
  const extra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(e)) if (!SHOWN_KEYS.includes(k)) extra[k] = v
  const isCard = Object.keys(e).length > 0
  const content = friendly(m.content)
  return {
    ...blankDraft(m.discordChannelId),
    title: friendly(e.title),
    text: isCard ? friendly(e.description) : content,
    above: isCard ? content : "",
    showAbove: isCard && !!content,
    color: intToHex(e.color) || (isCard ? "#b4a6ff" : ""),
    image: ((e.image as { url?: string } | undefined)?.url as string) ?? "",
    links: m.buttons ?? linksFromComponents(m.componentsJson),
    extra,
  }
}

function draftFromPost(p: ScheduledPost, channels: Channel[], roles: GuildRole[]): Draft {
  const base = draftFromMessage(
    { content: p.content, embedJson: p.embedJson, componentsJson: p.componentsJson, discordChannelId: p.channelId } as GuildMessage,
    channels,
    roles,
  )
  base.links = linksFromComponents(p.componentsJson)
  if (p.kind === "once") {
    const d = p.nextRunAt ? new Date(p.nextRunAt) : new Date(Date.now() + 864e5)
    return { ...base, when: "once", date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
  }
  const local = utcToLocal(p.daysOfWeek ?? [], p.timeOfDay ?? "12:00")
  return { ...base, when: p.kind, time: local.time, days: p.kind === "weekly" ? local.days : base.days, dayOfMonth: p.dayOfMonth ?? 1 }
}

function isCard(d: Draft): boolean {
  return !!(d.title.trim() || d.color || d.image || Object.keys(d.extra).length)
}

function buildPayload(d: Draft, channels: Channel[], roles: GuildRole[]) {
  const raw = (s: string) => friendlyToMentions(s, channels, roles)
  if (!isCard(d)) return { content: raw(d.text).trim() || null, embedJson: null as Record<string, unknown> | null }
  const embed: Record<string, unknown> = { ...d.extra }
  if (d.title.trim()) embed.title = raw(d.title.trim()).slice(0, 256)
  if (d.text.trim()) embed.description = raw(d.text.trim()).slice(0, 4096)
  embed.color = hexToInt(d.color || "#b4a6ff")
  if (d.image.trim()) embed.image = { url: d.image.trim() }
  return { content: d.showAbove ? raw(d.above).trim() || null : null, embedJson: embed }
}

function hasBody(d: Draft): boolean {
  return !!(d.text.trim() || d.title.trim() || d.image.trim() || (d.showAbove && d.above.trim()) || Object.keys(d.extra).length)
}

// ─── Page ───────────────────────────────────────────────────

export function GuildServerMessagesPage() {
  const { t, i18n } = useTranslation()
  const guildId = useCurrentGuildId()
  const { premium } = usePremium()
  const openPremiumModal = usePremiumModal()
  const [params, setParams] = useSearchParams()

  const [messages, setMessages] = useState<GuildMessage[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [roles, setRoles] = useState<GuildRole[]>([])
  const [posts, setPosts] = useState<ScheduledPost[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [tab, setTab] = useState<Tab>("write")
  const [editing, setEditing] = useState<Editing>(null)
  const [draft, setDraft] = useState<Draft>(blankDraft())
  const [base, setBase] = useState<string>(JSON.stringify(blankDraft()))
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const textChannels = useMemo(() => channels.filter((c) => c.type === 0 || c.type === 5), [channels])

  async function load() {
    if (!guildId) return
    setLoading(true)
    setLoadError(null)
    try {
      const [m, c, r, sp] = await Promise.all([
        getGuildMessages(guildId),
        getChannels(guildId).catch(() => [] as Channel[]),
        getGuildRoles(guildId).catch(() => [] as GuildRole[]),
        listScheduledPosts(guildId).catch(() => [] as ScheduledPost[]),
      ])
      setMessages(m)
      setChannels(c)
      setRoles(r)
      setPosts(sp)
      return { m, c, r }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t("serverMessages.loadError"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setEditing(null)
    setTab("write")
    void load().then((res) => {
      if (!res) return
      const fresh = blankDraft(res.c.find((c) => (c.type === 0 || c.type === 5) && /announce|news|оголош/i.test(c.name))?.id ?? "")
      setDraft(fresh)
      setBase(JSON.stringify(fresh))
      const want = params.get("edit")
      const m = want ? res.m.find((x) => x.id === want) : null
      if (m) {
        const d = draftFromMessage(m, res.c, res.r)
        setEditing({ kind: "msg", id: m.id })
        setDraft(d)
        setBase(JSON.stringify(d))
        setParams({}, { replace: true })
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId])

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    },
    [],
  )

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("serverMessages.selectServer")}</p>
      </div>
    )
  }

  const dirty = JSON.stringify(draft) !== base
  const editedMsg = editing?.kind === "msg" ? messages.find((m) => m.id === editing.id) ?? null : null
  const editedPost = editing?.kind === "post" ? posts.find((p) => p.id === editing.id) ?? null : null
  const blockedMulti = !!editedMsg && multiEmbed(editedMsg.embedJson)

  function say(ok: boolean, text: string) {
    setFlash({ ok, text })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 6000)
  }

  function startNew() {
    const fresh = blankDraft(draft.channelId && !editing ? draft.channelId : (textChannels[0]?.id ?? ""))
    setEditing(null)
    setDraft(fresh)
    setBase(JSON.stringify(fresh))
    setConfirmDelete(false)
    setTab("write")
  }

  function openMessage(m: GuildMessage) {
    const d = draftFromMessage(m, channels, roles)
    setEditing({ kind: "msg", id: m.id })
    setDraft(d)
    setBase(JSON.stringify(d))
    setConfirmDelete(false)
    setTab("write")
  }

  function openPost(p: ScheduledPost) {
    const d = draftFromPost(p, channels, roles)
    setEditing({ kind: "post", id: p.id })
    setDraft(d)
    setBase(JSON.stringify(d))
    setConfirmDelete(false)
    setTab("write")
  }

  function problem(): string | null {
    if (blockedMulti) return t("serverMessages.v2.err.multi")
    if (!draft.channelId) return t("serverMessages.v2.err.channel")
    if (!hasBody(draft)) return t("serverMessages.v2.err.empty")
    const b = validateButtonsClientSide(draft.links, t)
    if (b) return b
    if (draft.when === "once") {
      const at = new Date(`${draft.date}T${draft.time}`)
      if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now() + 30_000) return t("serverMessages.v2.err.past")
    }
    if (draft.when === "weekly" && !draft.days.length) return t("serverMessages.v2.err.days")
    return null
  }

  async function submit() {
    const err = problem()
    if (err) return say(false, err)
    if (draft.when !== "now" && !premium) return openPremiumModal()
    setBusy(true)
    try {
      const { content, embedJson } = buildPayload(draft, channels, roles)
      if (draft.when === "now") {
        if (editing?.kind === "msg") {
          await updateGuildMessage(guildId!, editing.id, { content, embedJson, buttons: usableButtons(draft.links) })
          say(true, t("serverMessages.v2.savedMsg"))
        } else {
          if (editing?.kind === "post") await deleteScheduledPost(guildId!, editing.id)
          await createGuildMessage(guildId!, { discordChannelId: draft.channelId, content, embedJson, buttons: usableButtons(draft.links) })
          say(true, t("serverMessages.v2.posted", { channel: channelName(draft.channelId) }))
        }
      } else {
        const body: ScheduledPostInput = {
          channelId: draft.channelId,
          content,
          embedJson,
          componentsJson: linksToComponents(draft.links),
          kind: draft.when,
        }
        if (draft.when === "once") body.runAt = new Date(`${draft.date}T${draft.time}`).toISOString()
        else {
          const u = localToUtc(draft.days, draft.time)
          body.timeOfDay = u.time
          if (draft.when === "weekly") body.daysOfWeek = u.days
          if (draft.when === "monthly") body.dayOfMonth = draft.dayOfMonth
        }
        if (editing?.kind === "post") {
          await updateScheduledPost(guildId!, editing.id, { ...body, status: "active" })
          say(true, t("serverMessages.v2.savedPost"))
        } else {
          await createScheduledPost(guildId!, body)
          say(true, t("serverMessages.v2.scheduled"))
        }
      }
      const res = await load()
      const fresh = blankDraft(draft.channelId)
      setEditing(null)
      setDraft(fresh)
      setBase(JSON.stringify(fresh))
      if (res) setTab(draft.when === "now" ? "posted" : "scheduled")
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("serverMessages.v2.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!editing) return
    setBusy(true)
    try {
      if (editing.kind === "msg") await deleteGuildMessage(guildId!, editing.id)
      else await deleteScheduledPost(guildId!, editing.id)
      const was = editing.kind
      await load()
      startNew()
      setTab(was === "msg" ? "posted" : "scheduled")
      say(true, t("serverMessages.v2.deleted"))
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("serverMessages.v2.saveFailed"))
    } finally {
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  async function repost(m: GuildMessage, channelId: string) {
    setBusy(true)
    try {
      await resendGuildMessage(guildId!, m.id, channelId)
      await load()
      say(true, t("serverMessages.v2.reposted", { channel: channelName(channelId) }))
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("serverMessages.v2.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  async function togglePause(p: ScheduledPost) {
    if (!premium) return openPremiumModal()
    setBusy(true)
    try {
      await updateScheduledPost(guildId!, p.id, { status: p.status === "paused" ? "active" : "paused" })
      await load()
    } catch (e) {
      say(false, e instanceof Error ? e.message : t("serverMessages.v2.saveFailed"))
    } finally {
      setBusy(false)
    }
  }

  function channelName(id: string) {
    return channels.find((c) => c.id === id)?.name ?? messages.find((m) => m.discordChannelId === id)?.channelName ?? "…"
  }

  const activePosts = posts.filter((p) => p.status !== "done")
  const lang = i18n.language || "en"

  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <MessageSquare className="h-7 w-7 text-violet-400" />
          {t("serverMessages.v2.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("serverMessages.v2.sub")}</p>
        <HelpLink to="messages" />
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-white/5" role="tablist">
        {(["write", "posted", "scheduled"] as Tab[]).map((k) => (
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
            {k === "write" ? (editing ? t("serverMessages.v2.tabs.editing") : t("serverMessages.v2.tabs.write")) : t(`serverMessages.v2.tabs.${k}`)}
            {k === "write" && dirty && <span className="h-2 w-2 rounded-full bg-amber-300" />}
            {k !== "write" && (
              <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                {k === "posted" ? messages.length : activePosts.length}
              </span>
            )}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {flash && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm",
            flash.ok ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-red-400/30 bg-red-500/10 text-red-200",
          )}
        >
          {flash.ok ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0" />}
          <span className="min-w-0">{flash.text}</span>
        </div>
      )}

      {loading && messages.length === 0 && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {loadError && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{loadError}</div>}

      {!loadError && !(loading && messages.length === 0) && tab === "write" && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <Composer
            draft={draft}
            setDraft={setDraft}
            channels={textChannels}
            editing={editing}
            editedMsg={editedMsg}
            editedPost={editedPost}
            premium={premium}
            openPremiumModal={openPremiumModal}
            blockedMulti={blockedMulti}
            busy={busy}
            dirty={dirty}
            onSubmit={() => void submit()}
            onNew={startNew}
            onCancel={() => {
              const was = editing?.kind
              startNew()
              if (was) setTab(was === "msg" ? "posted" : "scheduled")
            }}
            confirmDelete={confirmDelete}
            setConfirmDelete={setConfirmDelete}
            onDelete={() => void remove()}
            onRepost={editedMsg ? (ch) => void repost(editedMsg, ch) : undefined}
          />
          <aside className="lc-msg-preview min-w-0 space-y-2">
            <p className="text-sm font-semibold text-white">{t("serverMessages.v2.preview")}</p>
            <Preview
              draft={draft}
              channelName={channelName(draft.channelId)}
              roleButtons={editedMsg ? roleButtonCount(editedMsg.componentsJson) : 0}
              lang={lang}
            />
          </aside>
        </div>
      )}

      {!loadError && !(loading && messages.length === 0) && tab === "posted" && (
        <PostedList messages={messages} channels={textChannels} lang={lang} busy={busy} onOpen={openMessage} onRepost={(m, ch) => void repost(m, ch)} onNew={startNew} />
      )}

      {!loadError && !(loading && messages.length === 0) && tab === "scheduled" && (
        <ScheduledList posts={posts} channels={textChannels} channelName={channelName} lang={lang} busy={busy} onOpen={openPost} onPause={(p) => void togglePause(p)} onNew={startNew} />
      )}
    </div>
  )
}

// ─── Composer ───────────────────────────────────────────────

const inputCls = "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60"

function Composer({
  draft: d,
  setDraft,
  channels,
  editing,
  editedMsg,
  editedPost,
  premium,
  openPremiumModal,
  blockedMulti,
  busy,
  dirty,
  onSubmit,
  onNew,
  onCancel,
  confirmDelete,
  setConfirmDelete,
  onDelete,
  onRepost,
}: {
  draft: Draft
  setDraft: (d: Draft) => void
  channels: Channel[]
  editing: Editing
  editedMsg: GuildMessage | null
  editedPost: ScheduledPost | null
  premium: boolean
  openPremiumModal: () => void
  blockedMulti: boolean
  busy: boolean
  dirty: boolean
  onSubmit: () => void
  onNew: () => void
  onCancel: () => void
  confirmDelete: boolean
  setConfirmDelete: (v: boolean) => void
  onDelete: () => void
  onRepost?: (channelId: string) => void
}) {
  const { t } = useTranslation()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [repostOpen, setRepostOpen] = useState(false)
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p })
  const card = isCard(d)
  const posted = editing?.kind === "msg"
  const roleButtons = editedMsg ? roleButtonCount(editedMsg.componentsJson) : 0
  const extraKeys = Object.keys(d.extra).filter((k) => k !== "type")

  async function onFile(f: File) {
    setUploadErr(null)
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(f.type)) return setUploadErr(t("serverMessages.v2.err.imageType"))
    setUploading(true)
    try {
      const { url } = await uploadFile(f)
      set({ image: url, color: d.color || "#b4a6ff" })
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : t("serverMessages.v2.err.upload"))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  function insertEmoji(e: string) {
    const ta = textRef.current
    const at = ta?.selectionStart ?? d.text.length
    const end = ta?.selectionEnd ?? at
    set({ text: d.text.slice(0, at) + e + d.text.slice(end) })
    setEmojiOpen(false)
    requestAnimationFrame(() => {
      if (!ta) return
      ta.focus()
      ta.selectionStart = ta.selectionEnd = at + e.length
    })
  }

  const goLabel = editing
    ? t("serverMessages.v2.go.save")
    : d.when === "now"
      ? t("serverMessages.v2.go.now")
      : d.when === "once"
        ? t("serverMessages.v2.go.once")
        : t("serverMessages.v2.go.repeat")

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold text-white">
          {editing ? (posted ? t("serverMessages.v2.headEditMsg") : t("serverMessages.v2.headEditPost")) : t("serverMessages.v2.headNew")}
        </h2>
        {editing && (
          <button type="button" onClick={onNew} className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-sm text-white/80 hover:bg-white/5">
            <MessageSquarePlus className="h-4 w-4" />
            {t("serverMessages.v2.newInstead")}
          </button>
        )}
      </div>

      {blockedMulti && <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">{t("serverMessages.v2.err.multi")}</p>}

      <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
        <input
          value={d.title}
          onChange={(e) => set({ title: e.target.value, color: d.color || (e.target.value ? "#b4a6ff" : "") })}
          maxLength={256}
          placeholder={t("serverMessages.v2.titlePh")}
          aria-label={t("serverMessages.v2.titleLabel")}
          className="w-full border-0 border-b border-dashed border-white/20 bg-transparent px-0 py-1.5 text-lg font-semibold text-white outline-none placeholder:text-white/35 focus:border-amber-300/70"
        />
        <textarea
          ref={textRef}
          value={d.text}
          onChange={(e) => set({ text: e.target.value })}
          rows={5}
          maxLength={card ? 4096 : 2000}
          placeholder={t("serverMessages.v2.textPh")}
          aria-label={t("serverMessages.v2.textLabel")}
          className="w-full resize-y rounded-xl border border-white/10 bg-black/40 p-3 text-sm leading-relaxed text-white outline-none focus:border-amber-300/60"
        />
        <p className="-mt-1 text-xs text-white/40">{card ? t("serverMessages.v2.textHintCard") : t("serverMessages.v2.textHintPlain")}</p>

        {d.image && (
          <Part icon={<ImagePlus className="h-4 w-4" />} name={t("serverMessages.v2.parts.image")} onRemove={() => set({ image: "" })}>
            <img src={d.image} alt="" className="h-10 w-16 rounded-md object-cover" />
            <span className="min-w-0 truncate text-xs text-white/45">{d.image.split("/").pop()}</span>
            <button type="button" onClick={() => fileRef.current?.click()} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-white/80 hover:bg-white/5">
              {t("serverMessages.v2.replace")}
            </button>
          </Part>
        )}
        {card && (
          <Part icon={<Palette className="h-4 w-4" />} name={t("serverMessages.v2.parts.color")} onRemove={!d.title.trim() && !d.image && !Object.keys(d.extra).length ? () => set({ color: "" }) : undefined}>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t("serverMessages.v2.parts.color")}>
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={d.color === c}
                  aria-label={c}
                  onClick={() => set({ color: c })}
                  className={cn("h-6 w-6 rounded-full border-2", d.color === c ? "border-white" : "border-transparent")}
                  style={{ background: c }}
                />
              ))}
              <label className="relative ml-1 h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-white/20" title={t("serverMessages.v2.ownColor")}>
                <input type="color" value={d.color || "#b4a6ff"} onChange={(e) => set({ color: e.target.value })} className="absolute -inset-2 h-10 w-10 cursor-pointer opacity-0" />
                <span className="block h-full w-full" style={{ background: "conic-gradient(red,yellow,lime,cyan,blue,magenta,red)" }} />
              </label>
            </div>
          </Part>
        )}
        {d.showAbove && (
          <Part icon={<span className="text-sm font-bold">@</span>} name={t("serverMessages.v2.parts.above")} onRemove={() => set({ showAbove: false, above: "" })}>
            <input value={d.above} onChange={(e) => set({ above: e.target.value })} maxLength={2000} placeholder={t("serverMessages.v2.abovePh")} className={inputCls} />
          </Part>
        )}
        {d.links.map((b, i) => {
          const upd = (p: Partial<TemplateButton>) => set({ links: d.links.map((x, n) => (n === i ? { ...x, ...p } : x)) })
          return (
            <Part key={i} icon={<Link2 className="h-4 w-4" />} name={t("serverMessages.v2.parts.link")} onRemove={() => set({ links: d.links.filter((_, n) => n !== i) })}>
              <input value={b.label} onChange={(e) => upd({ label: e.target.value })} maxLength={80} placeholder={t("serverMessages.v2.linkLabelPh")} className={cn(inputCls, "min-w-[120px] flex-1")} />
              <input value={b.url} onChange={(e) => upd({ url: e.target.value })} placeholder="https://…" className={cn(inputCls, "min-w-[160px] flex-[1.4]")} />
            </Part>
          )
        })}
        {extraKeys.length > 0 && <p className="text-xs text-white/45">{t("serverMessages.v2.extraKept")}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-white/45">{t("serverMessages.v2.add")}</span>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
          {!d.image && (
            <AddBtn onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              {t("serverMessages.v2.addImage")}
            </AddBtn>
          )}
          {d.links.length < MAX_TEMPLATE_BUTTONS && (
            <AddBtn onClick={() => set({ links: [...d.links, { label: "", url: "", emoji: null, style: 5 }] })}>
              <Link2 className="h-4 w-4" />
              {t("serverMessages.v2.addLink")}
            </AddBtn>
          )}
          {!card && (
            <AddBtn onClick={() => set({ color: "#b4a6ff" })}>
              <Palette className="h-4 w-4" />
              {t("serverMessages.v2.addColor")}
            </AddBtn>
          )}
          {card && !d.showAbove && (
            <AddBtn onClick={() => set({ showAbove: true })}>
              <span className="text-sm font-bold">@</span>
              {t("serverMessages.v2.addAbove")}
            </AddBtn>
          )}
          <span className="relative">
            <AddBtn onClick={() => setEmojiOpen((o) => !o)}>
              <SmilePlus className="h-4 w-4" />
              {t("serverMessages.v2.addEmoji")}
            </AddBtn>
            {emojiOpen && (
              <span className="absolute left-0 top-11 z-30 grid w-[248px] grid-cols-8 gap-1 rounded-xl border border-white/15 bg-[#15151f] p-2 shadow-2xl">
                {EMOJI.map((e) => (
                  <button key={e} type="button" onClick={() => insertEmoji(e)} className="grid h-7 w-7 place-items-center rounded-md text-lg hover:bg-white/10">
                    {e}
                  </button>
                ))}
              </span>
            )}
          </span>
        </div>
        {uploadErr && <p className="text-xs text-red-300">{uploadErr}</p>}
        {roleButtons > 0 && (
          <p className="text-xs text-white/50">
            {t("serverMessages.v2.roleButtons", { n: roleButtons })}{" "}
            <Link to="/reaction-roles" className="font-semibold text-amber-200 underline underline-offset-2">
              {t("serverMessages.v2.roleButtonsLink")}
            </Link>
          </p>
        )}
      </section>

      {/* Where & when */}
      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
        {posted ? (
          <p className="text-sm text-white/70">
            {t("serverMessages.v2.postedIn", { channel: editedMsg?.channelName ?? "" })} <span className="text-white/45">{t("serverMessages.v2.postedHint")}</span>
          </p>
        ) : (
          <>
            <span className="text-sm font-semibold text-white">{t("serverMessages.v2.where")}</span>
            <select value={d.channelId} onChange={(e) => set({ channelId: e.target.value })} aria-label={t("serverMessages.v2.where")} className={cn(inputCls, "w-auto min-w-[190px]")}>
              <option value="">{t("serverMessages.v2.pickChannel")}</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  # {c.name}
                </option>
              ))}
            </select>
            <span className="text-sm font-semibold text-white">{t("serverMessages.v2.when")}</span>
            <div className="flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-0.5">
              {(["now", "once", "daily", "weekly", ...(d.when === "monthly" ? ["monthly" as const] : [])] as When[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => (w !== "now" && !premium ? openPremiumModal() : set({ when: w }))}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-medium",
                    d.when === w ? "bg-violet-500/25 text-white" : "text-white/55 hover:text-white/85",
                  )}
                >
                  {t(`serverMessages.v2.whenOpt.${w}`)}
                  {w !== "now" && !premium && <PremiumChip />}
                </button>
              ))}
            </div>
            {d.when === "once" && (
              <>
                <input type="date" value={d.date} min={todayPlus(0)} onChange={(e) => set({ date: e.target.value })} className={cn(inputCls, "w-auto")} aria-label={t("serverMessages.v2.date")} />
                <input type="time" value={d.time} onChange={(e) => set({ time: e.target.value })} className={cn(inputCls, "w-auto")} aria-label={t("serverMessages.v2.time")} />
              </>
            )}
            {(d.when === "daily" || d.when === "weekly" || d.when === "monthly") && (
              <>
                {d.when === "weekly" && (
                  <div className="flex gap-1">
                    {WEEK_ORDER.map((day) => (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={d.days.includes(day)}
                        onClick={() => set({ days: d.days.includes(day) ? d.days.filter((x) => x !== day) : [...d.days, day].sort() })}
                        className={cn(
                          "h-8 w-9 rounded-lg border text-xs font-semibold",
                          d.days.includes(day) ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/55 hover:text-white/85",
                        )}
                      >
                        {t(`serverMessages.v2.dayShort.${day}`)}
                      </button>
                    ))}
                  </div>
                )}
                {d.when === "monthly" && (
                  <input type="number" min={1} max={31} value={d.dayOfMonth} onChange={(e) => set({ dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} className={cn(inputCls, "w-20")} aria-label={t("serverMessages.v2.dayOfMonth")} />
                )}
                <span className="flex items-center gap-2">
                  <span className="text-sm text-white/55">{t("serverMessages.v2.at")}</span>
                  <input type="time" value={d.time} onChange={(e) => set({ time: e.target.value })} className={cn(inputCls, "w-auto")} aria-label={t("serverMessages.v2.time")} />
                </span>
              </>
            )}
          </>
        )}
        <button
          type="button"
          onClick={onSubmit}
          disabled={busy || blockedMulti || (!!editing && !dirty)}
          className="ml-auto inline-flex items-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {goLabel}
        </button>
      </section>

      {editing && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onCancel} className="rounded-xl border border-white/10 px-3 py-2 text-sm text-white/80 hover:bg-white/5">
            {dirty ? t("serverMessages.v2.discard") : t("serverMessages.v2.close")}
          </button>
          {onRepost && (
            <span className="relative">
              <button type="button" onClick={() => setRepostOpen((o) => !o)} disabled={busy} className="rounded-xl border border-white/10 px-3 py-2 text-sm text-white/80 hover:bg-white/5">
                {t("serverMessages.v2.repost")} ▾
              </button>
              {repostOpen && (
                <ChannelMenu
                  channels={channels}
                  note={t("serverMessages.v2.repostNote")}
                  onPick={(ch) => {
                    setRepostOpen(false)
                    onRepost(ch)
                  }}
                  onClose={() => setRepostOpen(false)}
                />
              )}
            </span>
          )}
          {editedPost && editedPost.status === "done" && <span className="text-xs text-white/45">{t("serverMessages.v2.doneHint")}</span>}
          <span className="flex-1" />
          {confirmDelete ? (
            <span className="flex flex-wrap items-center gap-2 text-sm text-red-200">
              {posted ? t("serverMessages.v2.deleteMsgQ") : t("serverMessages.v2.deletePostQ")}
              <button type="button" onClick={onDelete} disabled={busy} className="rounded-xl border border-red-400/40 px-3 py-1.5 font-medium text-red-200 hover:bg-red-500/10">
                {t("serverMessages.v2.deleteYes")}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-xl border border-white/10 px-3 py-1.5 text-white/80 hover:bg-white/5">
                {t("serverMessages.v2.deleteNo")}
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/30 px-3 py-2 text-sm text-red-200 hover:bg-red-500/10">
              <Trash2 className="h-4 w-4" />
              {t("serverMessages.v2.delete")}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Part({ icon, name, children, onRemove }: { icon: React.ReactNode; name: string; children: React.ReactNode; onRemove?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-400/15 text-violet-200">{icon}</span>
      <span className="w-24 shrink-0 text-sm font-semibold text-white">{name}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={t("serverMessages.v2.remove")} title={t("serverMessages.v2.remove")} className="grid h-8 w-8 place-items-center rounded-lg text-white/40 hover:bg-red-500/10 hover:text-red-400">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

function AddBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-white/20 px-3 py-1.5 text-sm font-medium text-white/80 hover:border-amber-300/70 hover:text-amber-200 disabled:opacity-50"
    >
      {children}
    </button>
  )
}

function ChannelMenu({ channels, note, onPick, onClose }: { channels: Channel[]; note: string; onPick: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", key)
    return () => {
      document.removeEventListener("mousedown", down)
      document.removeEventListener("keydown", key)
    }
  }, [onClose])
  return (
    <div ref={ref} className="absolute bottom-11 left-0 z-30 max-h-72 w-64 overflow-y-auto rounded-xl border border-white/15 bg-[#15151f] p-2 shadow-2xl sm:bottom-auto sm:top-11">
      <p className="px-2 pb-2 text-xs text-white/50">{note}</p>
      {channels.map((c) => (
        <button key={c.id} type="button" onClick={() => onPick(c.id)} className="block w-full rounded-lg px-2 py-1.5 text-left text-sm text-white/85 hover:bg-white/10">
          # {c.name}
        </button>
      ))}
    </div>
  )
}

// ─── Preview ────────────────────────────────────────────────

function md(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  text.split(/(\*\*[^*\n]+\*\*|(?:^|(?<=\s))[#@][^\s#@]+)/g).forEach((part, i) => {
    if (!part) return
    if (/^\*\*[^*\n]+\*\*$/.test(part)) out.push(<strong key={i}>{part.slice(2, -2)}</strong>)
    else if (/^[#@]\S+$/.test(part))
      out.push(
        <span key={i} className="rounded-[3px] px-0.5 font-medium" style={{ background: "rgba(88,101,242,.3)", color: "#c9cdfb" }}>
          {part}
        </span>,
      )
    else out.push(part)
  })
  return out
}

function Preview({ draft: d, channelName, roleButtons, lang }: { draft: Draft; channelName: string; roleButtons: number; lang: string }) {
  const { t } = useTranslation()
  const card = isCard(d)
  const fields = Array.isArray(d.extra.fields) ? (d.extra.fields as { name?: string; value?: string; inline?: boolean }[]) : []
  const thumb = (d.extra.thumbnail as { url?: string } | undefined)?.url
  const footer = (d.extra.footer as { text?: string } | undefined)?.text
  const links = d.links.filter((b) => b.label.trim())
  const empty = !hasBody(d)

  let when: string | null = null
  if (d.when === "once") {
    const at = new Date(`${d.date}T${d.time}`)
    if (!Number.isNaN(at.getTime())) when = t("serverMessages.v2.pvOnce", { date: at.toLocaleString(lang, { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })
  } else if (d.when === "daily") when = t("serverMessages.v2.pvDaily", { time: d.time })
  else if (d.when === "weekly") when = t("serverMessages.v2.pvWeekly", { days: WEEK_ORDER.filter((x) => d.days.includes(x)).map((x) => t(`serverMessages.v2.dayShort.${x}`)).join(", ") || "—", time: d.time })
  else if (d.when === "monthly") when = t("serverMessages.v2.pvMonthly", { day: d.dayOfMonth, time: d.time })

  return (
    <div>
      <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          # {channelName}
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
            {empty && <p className="mt-0.5 text-sm" style={{ color: "#949ba4" }}>{t("serverMessages.v2.pvEmpty")}</p>}
            {!card && d.text && (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                {md(d.text)}
              </p>
            )}
            {card && d.showAbove && d.above && (
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                {md(d.above)}
              </p>
            )}
            {card && !empty && (
              <div className="mt-1.5 max-w-[420px] overflow-hidden rounded px-3.5 py-2.5" style={{ background: "#2b2d31", borderLeft: `4px solid ${d.color || "#b4a6ff"}` }}>
                {thumb && <img src={thumb} alt="" className="float-right ml-3 h-16 w-16 rounded object-cover" />}
                {d.title && <p className="mb-1 font-semibold" style={{ color: "#f2f3f5" }}>{md(d.title)}</p>}
                {d.text && (
                  <p className="whitespace-pre-wrap break-words text-sm leading-[1.4]" style={{ color: "#dbdee1" }}>
                    {md(d.text)}
                  </p>
                )}
                {fields.length > 0 && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {fields.map((f, i) => (
                      <div key={i} className={f.inline ? "" : "col-span-3"}>
                        <p className="text-[13px] font-semibold" style={{ color: "#f2f3f5" }}>{f.name}</p>
                        <p className="text-[13px]" style={{ color: "#dbdee1" }}>{f.value}</p>
                      </div>
                    ))}
                  </div>
                )}
                {d.image && <img src={d.image} alt="" className="mt-2.5 block max-h-64 w-full rounded object-cover" />}
                {footer && <p className="mt-2 text-xs" style={{ color: "#949ba4" }}>{footer}</p>}
              </div>
            )}
            {(links.length > 0 || roleButtons > 0) && (
              <div className="mt-2 flex flex-wrap gap-2">
                {links.map((b, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                    {b.emoji && <span>{b.emoji}</span>}
                    {b.label}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </span>
                ))}
                {Array.from({ length: Math.min(roleButtons, 10) }).map((_, i) => (
                  <span key={`r${i}`} className="inline-block h-[30px] w-20 rounded-lg opacity-50" style={{ background: "#5865f2" }} title={t("serverMessages.v2.roleButtonTip")} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {when && <p className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">⏰ {when} · #{channelName}</p>}
      <p className="mt-2 text-xs text-white/45">{t("serverMessages.v2.pvNote")}</p>
    </div>
  )
}

// ─── Lists ──────────────────────────────────────────────────

function ListHead({
  title,
  q,
  setQ,
  ch,
  setCh,
  channels,
}: {
  title: string
  q: string
  setQ: (v: string) => void
  ch: string
  setCh: (v: string) => void
  channels: Channel[]
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      <label className="ml-auto flex h-9 min-w-[200px] items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 text-white/45 focus-within:border-amber-300/60">
        <Search className="h-4 w-4" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("serverMessages.v2.search")} className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none" />
      </label>
      <select value={ch} onChange={(e) => setCh(e.target.value)} aria-label={t("serverMessages.v2.allChannels")} className="h-9 rounded-xl border border-white/10 bg-black/40 px-2 text-sm text-white outline-none">
        <option value="">{t("serverMessages.v2.allChannels")}</option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            # {c.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function msgTitle(m: { content: string | null; embedJson: unknown }, fallback: string, channels: Channel[] = []): { title: string; sub: string } {
  const e = firstEmbed(m.embedJson) ?? {}
  const nice = (s: string) => mentionsToFriendly(s, channels, []).replace(/<@&?\d+>/g, "@…")
  const title = typeof e.title === "string" ? nice(e.title.trim()) : ""
  const desc = typeof e.description === "string" ? nice(e.description.trim()) : ""
  const content = nice(m.content?.trim() ?? "")
  if (title) return { title, sub: (desc || content).replace(/\n+/g, " · ") }
  const first = (content || desc).split("\n")
  return { title: first[0] || fallback, sub: first.slice(1).join(" · ") }
}

function relTime(iso: string, lang: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" })
  const abs = Math.abs(diff)
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute")
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour")
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day")
  return new Date(iso).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })
}

function PostedList({
  messages,
  channels,
  lang,
  busy,
  onOpen,
  onRepost,
  onNew,
}: {
  messages: GuildMessage[]
  channels: Channel[]
  lang: string
  busy: boolean
  onOpen: (m: GuildMessage) => void
  onRepost: (m: GuildMessage, ch: string) => void
  onNew: () => void
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [ch, setCh] = useState("")
  const [menu, setMenu] = useState<string | null>(null)
  const list = [...messages]
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
    .filter((m) => (!ch || m.discordChannelId === ch) && (!q || JSON.stringify([m.content, m.embedJson, m.channelName]).toLowerCase().includes(q.toLowerCase())))

  return (
    <div className="space-y-3">
      <ListHead title={t("serverMessages.v2.tabs.posted")} q={q} setQ={setQ} ch={ch} setCh={setCh} channels={channels} />
      {list.length === 0 ? (
        <Empty text={q || ch ? t("serverMessages.v2.nothingFound") : t("serverMessages.v2.emptyPosted")} onNew={q || ch ? undefined : onNew} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#11111c]">
          <div className="hidden grid-cols-[6px_minmax(0,1fr)_160px_130px_120px_180px] gap-4 bg-black/20 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-white/45 lg:grid">
            <span />
            <span>{t("serverMessages.v2.col.message")}</span>
            <span>{t("serverMessages.v2.col.channel")}</span>
            <span>{t("serverMessages.v2.col.inside")}</span>
            <span>{t("serverMessages.v2.col.changed")}</span>
            <span />
          </div>
          {list.map((m) => {
            const e = firstEmbed(m.embedJson) ?? {}
            const { title, sub } = msgTitle(m, t("serverMessages.v2.untitled"), channels)
            const links = (m.buttons ?? linksFromComponents(m.componentsJson)).length
            const roles = roleButtonCount(m.componentsJson)
            const img = !!(e.image as { url?: string } | undefined)?.url
            return (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(m)}
                onKeyDown={(ev) => ev.key === "Enter" && onOpen(m)}
                className="grid cursor-pointer grid-cols-[6px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-white/5 px-4 py-3 first:border-t-0 hover:bg-amber-300/[0.05] lg:grid-cols-[6px_minmax(0,1fr)_160px_130px_120px_180px]"
              >
                <span className="row-span-2 h-9 w-[6px] rounded-full lg:row-span-1" style={{ background: intToHex(e.color) || "#4e5058" }} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-white">{title}</span>
                  {sub && <span className="block truncate text-xs text-white/45">{sub}</span>}
                </span>
                <span className="justify-self-start truncate rounded-full bg-violet-400/15 px-2.5 py-0.5 text-xs font-semibold text-violet-200">#{m.channelName}</span>
                <span className="hidden items-center gap-3 text-sm text-white/70 lg:flex">
                  {img && <span title={t("serverMessages.v2.parts.image")}>🖼️</span>}
                  {links > 0 && <span title={t("serverMessages.v2.parts.link")}>🔗 {links}</span>}
                  {roles > 0 && <span title={t("serverMessages.v2.roleButtonTip")}>🎭 {roles}</span>}
                  {!img && !links && !roles && <span className="text-xs text-white/40">{t("serverMessages.v2.textOnly")}</span>}
                </span>
                <span className="hidden text-xs text-white/45 lg:block">{m.updatedAt ? relTime(m.updatedAt, lang) : ""}</span>
                <span className="col-start-2 flex justify-end gap-2 lg:col-start-auto" onClick={(ev) => ev.stopPropagation()}>
                  <button type="button" onClick={() => onOpen(m)} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-white/85 hover:bg-white/5">
                    {t("serverMessages.v2.edit")}
                  </button>
                  <span className="relative">
                    <button type="button" disabled={busy} onClick={() => setMenu(menu === m.id ? null : m.id)} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-white/85 hover:bg-white/5">
                      {t("serverMessages.v2.again")}
                    </button>
                    {menu === m.id && (
                      <ChannelMenu
                        channels={channels}
                        note={t("serverMessages.v2.repostNote")}
                        onPick={(c) => {
                          setMenu(null)
                          onRepost(m, c)
                        }}
                        onClose={() => setMenu(null)}
                      />
                    )}
                  </span>
                </span>
              </div>
            )
          })}
        </div>
      )}
      <p className="text-xs text-white/40">{t("serverMessages.v2.postedListHint")}</p>
    </div>
  )
}

function ScheduledList({
  posts,
  channels,
  channelName,
  lang,
  busy,
  onOpen,
  onPause,
  onNew,
}: {
  posts: ScheduledPost[]
  channels: Channel[]
  channelName: (id: string) => string
  lang: string
  busy: boolean
  onOpen: (p: ScheduledPost) => void
  onPause: (p: ScheduledPost) => void
  onNew: () => void
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState("")
  const [ch, setCh] = useState("")
  const rank = (p: ScheduledPost) => (p.status === "done" ? 2 : p.status === "paused" ? 1 : 0)
  const list = [...posts]
    .sort((a, b) => rank(a) - rank(b) || (a.nextRunAt || "9").localeCompare(b.nextRunAt || "9"))
    .filter((p) => (!ch || p.channelId === ch) && (!q || JSON.stringify([p.content, p.embedJson]).toLowerCase().includes(q.toLowerCase())))

  function freq(p: ScheduledPost): string {
    if (p.kind === "once") return t("serverMessages.v2.freq.once")
    const local = utcToLocal(p.daysOfWeek ?? [], p.timeOfDay ?? "00:00")
    if (p.kind === "daily") return t("serverMessages.v2.freq.daily", { time: local.time })
    if (p.kind === "monthly") return t("serverMessages.v2.freq.monthly", { day: p.dayOfMonth, time: local.time })
    return t("serverMessages.v2.freq.weekly", { days: WEEK_ORDER.filter((x) => local.days.includes(x)).map((x) => t(`serverMessages.v2.dayShort.${x}`)).join(", "), time: local.time })
  }

  return (
    <div className="space-y-3">
      <ListHead title={t("serverMessages.v2.tabs.scheduled")} q={q} setQ={setQ} ch={ch} setCh={setCh} channels={channels} />
      {list.length === 0 ? (
        <Empty text={q || ch ? t("serverMessages.v2.nothingFound") : t("serverMessages.v2.emptyScheduled")} onNew={q || ch ? undefined : onNew} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#11111c]">
          <div className="hidden grid-cols-[170px_minmax(0,1fr)_160px_200px_190px] gap-4 bg-black/20 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-white/45 lg:grid">
            <span>{t("serverMessages.v2.col.next")}</span>
            <span>{t("serverMessages.v2.col.message")}</span>
            <span>{t("serverMessages.v2.col.channel")}</span>
            <span>{t("serverMessages.v2.col.often")}</span>
            <span />
          </div>
          {list.map((p) => {
            const { title, sub } = msgTitle(p, t("serverMessages.v2.untitled"), channels)
            const next = p.nextRunAt ? new Date(p.nextRunAt) : null
            const off = p.status !== "active"
            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(p)}
                onKeyDown={(ev) => ev.key === "Enter" && onOpen(p)}
                className={cn(
                  "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-white/5 px-4 py-3 first:border-t-0 hover:bg-amber-300/[0.05] lg:grid-cols-[170px_minmax(0,1fr)_160px_200px_190px]",
                  off && "opacity-60",
                )}
              >
                <span className="flex flex-col">
                  <span className="font-semibold text-amber-200">
                    {p.status === "paused" ? t("serverMessages.v2.paused") : p.status === "done" ? t("serverMessages.v2.done") : next ? next.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" }) : "—"}
                  </span>
                  {p.status === "active" && next && (
                    <span className="text-xs text-white/45">
                      {next.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })} · {relTime(p.nextRunAt!, lang)}
                    </span>
                  )}
                </span>
                <span className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:row-start-auto">
                  <span className="block truncate font-semibold text-white">{title}</span>
                  {sub && <span className="block truncate text-xs text-white/45">{sub}</span>}
                </span>
                <span className="hidden justify-self-start truncate rounded-full bg-violet-400/15 px-2.5 py-0.5 text-xs font-semibold text-violet-200 lg:inline">#{channelName(p.channelId)}</span>
                <span className="hidden text-sm text-white/70 lg:block">
                  {freq(p)}
                  {p.kind !== "once" && <span className="block text-xs text-white/40">{t("serverMessages.v2.runs", { n: p.runCount })}</span>}
                </span>
                <span className="row-start-1 flex justify-end gap-2 lg:row-start-auto" onClick={(ev) => ev.stopPropagation()}>
                  {p.kind !== "once" && p.status !== "done" && (
                    <button type="button" disabled={busy} onClick={() => onPause(p)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-white/85 hover:bg-white/5">
                      {p.status === "paused" ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      {p.status === "paused" ? t("serverMessages.v2.resume") : t("serverMessages.v2.pause")}
                    </button>
                  )}
                  <button type="button" onClick={() => onOpen(p)} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-white/85 hover:bg-white/5">
                    {t("serverMessages.v2.edit")}
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}
      <p className="text-xs text-white/40">{t("serverMessages.v2.scheduledListHint")}</p>
    </div>
  )
}

function Empty({ text, onNew }: { text: string; onNew?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-10 text-center">
      <p className="text-sm text-white/55">{text}</p>
      {onNew && (
        <button type="button" onClick={onNew} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-semibold text-white">
          <MessageSquarePlus className="h-4 w-4" />
          {t("serverMessages.v2.writeFirst")}
        </button>
      )}
    </div>
  )
}
