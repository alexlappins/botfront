import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { ImagePlus, Loader2, Trash2 } from "lucide-react"
import { uploadFile } from "@/lib/api"

const MAX_BYTES = 8 * 1024 * 1024
const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif"]

/**
 * "Welcome image" (ТЗ №2): one picture or GIF attached to the message as a
 * file. Upload or paste a URL; preview below; delete button.
 *
 * Deliberately separate from the card designer in ImageControls — that one
 * renders a PNG frame with avatar/text overlays, so a GIF there can never move.
 * This field sends the file as-is, and the <img> preview animates the same way
 * Discord will. Shared by the user dashboard and the template builder, so the
 * data transfers 1:1.
 */
export function AttachmentField({
  value,
  onChange,
}: {
  value: string | null
  onChange: (url: string | null) => void
}) {
  const { t } = useTranslation()
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [broken, setBroken] = useState(false)

  async function handleFile(file: File) {
    setError(null)
    if (!ALLOWED.includes(file.type)) return setError(t("welcome.editor.attachment.badType"))
    if (file.size > MAX_BYTES) return setError(t("welcome.editor.attachment.tooLarge"))
    setUploading(true)
    try {
      // `purpose=welcome` makes the server enforce the same 8 MB cap.
      const { url } = await uploadFile(file, "welcome")
      setBroken(false)
      onChange(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : t("welcome.editor.attachment.uploadError"))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3 space-y-2">
      <div>
        <p className="text-sm font-semibold text-white flex items-center gap-2">
          <ImagePlus className="h-4 w-4 text-violet-400" />
          {t("welcome.editor.attachment.title")}
        </p>
        <p className="text-xs text-white/50 mt-0.5">{t("welcome.editor.attachment.description")}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED.join(",")}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleFile(f)
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-sm text-white/80 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          {value ? t("welcome.editor.attachment.replace") : t("welcome.editor.attachment.upload")}
        </button>
        <input
          type="url"
          value={value ?? ""}
          onChange={(e) => {
            setBroken(false)
            onChange(e.target.value.trim() || null)
          }}
          placeholder="https://…/welcome.gif"
          className="flex-1 min-w-[200px] rounded-lg bg-black/40 border border-white/10 text-xs text-white px-3 py-2 outline-none focus:border-violet-500/60"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            title={t("welcome.editor.attachment.remove")}
            className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-white/50 hover:text-red-400 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <p className="text-[10px] text-white/40">{t("welcome.editor.attachment.formats")}</p>
      {error && <p className="text-xs text-red-300">{error}</p>}

      {value && !broken && (
        <div className="rounded-lg overflow-hidden border border-white/10 bg-black/40">
          {/* A plain <img> plays GIFs — exactly what Discord will show. */}
          <img
            src={value}
            alt=""
            className="max-h-48 w-full object-contain"
            onError={() => setBroken(true)}
          />
        </div>
      )}
      {value && broken && (
        <p className="text-xs text-amber-300">{t("welcome.editor.attachment.unreachable")}</p>
      )}
    </div>
  )
}
