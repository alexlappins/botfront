import { useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ExternalLink, Loader2 } from "lucide-react"
import {
  fetchTicketPreview,
  fetchWelcomePreviewImage,
  type AvatarConfig,
  type ImageTextBlock,
  type ServerGoal,
  type TicketState,
  type UsernameConfig,
} from "@/lib/api"
import type { VariantState } from "@/components/welcome/variant-editor"
import { cn } from "@/lib/utils"

// Same defaults the bot uses (botback: welcome/image-config.types.ts). They
// decide whether a variant counts as "the owner's own design".
const DEF_BG = "#1f1f29"
const DEF_AVATAR: AvatarConfig = { enabled: true, x: 512, y: 170, radius: 80, borderColor: "#ffffff", borderWidth: 6 }
const DEF_USERNAME: UsernameConfig = {
  enabled: true, x: 512, y: 290, fontSize: 36, color: "#ffffff", bold: true, align: "center",
  strokeColor: "#000000", strokeWidth: 3,
}
const DEF_TEXT: ImageTextBlock = {
  enabled: true, text: "Welcome", x: 512, y: 60, fontSize: 30, color: "#ffffff", bold: true, align: "center",
  strokeColor: "#000000", strokeWidth: 2,
}

function differs(a: object | null, b: object): boolean {
  if (!a) return false
  const ar = a as Record<string, unknown>
  const br = b as Record<string, unknown>
  return Object.keys(br).some((k) => k in ar && JSON.stringify(ar[k]) !== JSON.stringify(br[k]))
}

/** Mirror of the bot's isCustomWelcomeImage(). */
export function isCustomImage(v: VariantState): boolean {
  if (v.backgroundImageUrl) return true
  if (v.backgroundFill && v.backgroundFill.toLowerCase() !== DEF_BG) return true
  return differs(v.avatarConfig, DEF_AVATAR) || differs(v.usernameConfig, DEF_USERNAME) || differs(v.imageTextConfig, DEF_TEXT)
}

/** Mirror of the bot's useTicket(): does this variant get the ticket or the owner's banner? */
export function drawsTicket(v: VariantState, style: ServerGoal["welcomeCardStyle"] | undefined, premium: boolean): boolean {
  if (style === "ticket") return true
  if (style === "classic") return false
  return !premium || !isCustomImage(v)
}

type Sample = { userName: string; userId: string; serverName: string; memberCount: number }

function resolvePlain(key: string, s: Sample): string | null {
  switch (key) {
    case "user.name":
    case "user.tag":
      return s.userName
    case "user.id":
      return s.userId
    case "server":
    case "server.name":
      return s.serverName
    case "server.memberCount":
    case "memberCount":
      return String(s.memberCount)
    default:
      return null
  }
}

/** Text the way Discord shows it: variables filled in, **bold**, mention pill. */
function renderText(text: string, s: Sample): ReactNode[] {
  const out: ReactNode[] = []
  const vars = (chunk: string, keyBase: string) => {
    chunk.split(/(\{[\w.]+\})/g).forEach((part, i) => {
      const m = /^\{([\w.]+)\}$/.exec(part)
      if (!m) {
        if (part) out.push(part)
        return
      }
      if (m[1] === "user") {
        out.push(
          <span key={`${keyBase}-${i}`} className="rounded-[3px] px-0.5 font-medium" style={{ background: "rgba(88,101,242,.3)", color: "#c9cdfb" }}>
            @{s.userName}
          </span>,
        )
        return
      }
      out.push(resolvePlain(m[1], s) ?? part)
    })
  }
  text.split(/(\*\*[^*\n]+\*\*)/g).forEach((chunk, i) => {
    const b = /^\*\*([^*\n]+)\*\*$/.exec(chunk)
    if (b) {
      const start = out.length
      vars(b[1], `b${i}`)
      const inner = out.splice(start)
      out.push(<strong key={`s${i}`} className="font-bold">{inner}</strong>)
    } else {
      vars(chunk, `t${i}`)
    }
  })
  return out
}

/** Bot-drawn picture for the preview: the ticket or the owner's banner, re-drawn (debounced) on change. */
function useBotImage(opts: {
  guildId: string
  on: boolean
  ticket: boolean
  goal: ServerGoal | null
  state: TicketState
  variant: VariantState
  kind: "welcome" | "goodbye"
}) {
  const { guildId, on, ticket, goal, state, variant, kind } = opts
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const last = useRef<string | null>(null)

  const key = !on
    ? "off"
    : ticket
      ? `t|${state}|${JSON.stringify(goal)}`
      : `c|${kind}|${JSON.stringify([variant.backgroundImageUrl, variant.backgroundFill, variant.avatarConfig, variant.usernameConfig, variant.imageTextConfig])}`

  useEffect(() => {
    if (!on || (ticket && !goal)) {
      setUrl(null)
      setLoading(false)
      setError(false)
      return
    }
    let alive = true
    setLoading(true)
    setError(false)
    const handle = setTimeout(() => {
      const req = ticket
        ? fetchTicketPreview(guildId, goal as ServerGoal, state)
        : fetchWelcomePreviewImage(
            guildId,
            {
              backgroundImageUrl: variant.backgroundImageUrl,
              backgroundFill: variant.backgroundFill ?? DEF_BG,
              avatarConfig: variant.avatarConfig ?? DEF_AVATAR,
              usernameConfig: variant.usernameConfig ?? DEF_USERNAME,
              imageTextConfig: variant.imageTextConfig ?? DEF_TEXT,
            },
            kind,
          )
      req
        .then((blob) => {
          if (!alive) return
          const next = URL.createObjectURL(blob)
          if (last.current) URL.revokeObjectURL(last.current)
          last.current = next
          setUrl(next)
        })
        .catch(() => {
          if (alive) setError(true)
        })
        .finally(() => {
          if (alive) setLoading(false)
        })
    }, 450)
    return () => {
      alive = false
      clearTimeout(handle)
    }
    // `key` carries every input that changes the picture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, key])

  useEffect(
    () => () => {
      if (last.current) URL.revokeObjectURL(last.current)
    },
    [],
  )

  return { url, loading, error }
}

export function DiscordPreview({
  guildId,
  variant,
  kind,
  showButtons,
  ticket,
  goal,
  states,
  state,
  onState,
  where,
  sample,
}: {
  guildId: string
  variant: VariantState | null
  kind: "welcome" | "goodbye"
  showButtons: boolean
  /** The bot draws the ticket (true) or the owner's banner (false). */
  ticket: boolean
  goal: ServerGoal | null
  states: TicketState[]
  state: TicketState
  onState: (s: TicketState) => void
  /** Header of the mock: "# channel" or the DM label. */
  where: string
  sample: Sample
}) {
  const { t } = useTranslation()
  const v = variant
  const botOn = !!v?.imageEnabled
  const img = useBotImage({
    guildId,
    on: botOn,
    ticket,
    goal,
    state,
    variant: v ?? ({} as VariantState),
    kind,
  })
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const fileBroken = !!v?.attachmentUrl && brokenUrl === v.attachmentUrl

  const hasImage = botOn || !!v?.attachmentUrl
  const textHidden = hasImage && v?.imageSendMode === "image_only"
  const buttons = showButtons ? (v?.buttonsConfig ?? []).filter((b) => b.label.trim()) : []
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

  return (
    <div className="space-y-2">
      {botOn && ticket && states.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-white/50">{t("welcome.v2.ticketState")}</span>
          {states.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onState(s)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                state === s
                  ? "border-violet-500 bg-violet-500/20 text-white"
                  : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white/90",
              )}
            >
              {t(`welcome.goal.st.${s}`)}
            </button>
          ))}
        </div>
      )}

      <div
        className="rounded-2xl p-4"
        style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}
      >
        <div className="mb-3 pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
          {where}
        </div>

        <div className="flex gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: "#5865f2", color: "#fff" }}>
            UP
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
              Level UP
              <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>APP</span>
              <span className="text-[11.5px] font-normal" style={{ color: "#949ba4" }}>{now}</span>
            </div>

            {!v ? (
              <p className="mt-1 text-sm" style={{ color: "#949ba4" }}>{t("welcome.variants.empty")}</p>
            ) : (
              <>
                {!textHidden && (
                  <div className="mt-0.5 whitespace-pre-wrap break-words text-[15px] leading-[1.4]" style={{ color: "#dbdee1" }}>
                    {v.text.trim() ? renderText(v.text, sample) : <span style={{ color: "#949ba4" }}>{t("welcome.v2.emptyText")}</span>}
                  </div>
                )}

                {botOn && (
                  <div className="relative mt-1.5 max-w-[400px] overflow-hidden rounded-lg" style={{ background: "#2b2d31", minHeight: img.url ? undefined : 120 }}>
                    {img.url && <img src={img.url} alt="" className="block w-full" />}
                    {!img.url && (
                      <div className="absolute inset-0 grid place-items-center text-xs" style={{ color: "#949ba4" }}>
                        {img.error || (ticket && !goal) ? t("welcome.goal.previewError") : <Loader2 className="h-5 w-5 animate-spin" />}
                      </div>
                    )}
                    {img.url && img.loading && (
                      <div className="absolute right-2 top-2 rounded-full bg-black/60 p-1">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-white/70" />
                      </div>
                    )}
                  </div>
                )}

                {v.attachmentUrl &&
                  (fileBroken ? (
                    <p className="mt-1.5 text-xs" style={{ color: "#f0b232" }}>{t("welcome.editor.attachment.unreachable")}</p>
                  ) : (
                    <img
                      src={v.attachmentUrl}
                      alt=""
                      className="mt-1.5 block max-h-64 max-w-[400px] rounded-lg object-contain"
                      style={{ maxWidth: "min(400px, 100%)" }}
                      onError={() => setBrokenUrl(v.attachmentUrl)}
                    />
                  ))}

                {buttons.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {buttons.map((b, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                        {b.label}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {textHidden && <p className="text-xs text-amber-300">{t("welcome.v2.imageOnlyNote")}</p>}
      <p className="text-xs text-white/40">{t("welcome.v2.previewNote")}</p>
    </div>
  )
}
