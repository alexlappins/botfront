import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, FolderOpen, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { updateTemplateLevelingSettings, uploadFile } from "@/lib/api"
import { cn } from "@/lib/utils"

/**
 * "Graphics from the pack": the admin picks an unzipped Discord pack folder, the page sorts the
 * art by the pack's folder names (Bot Cards / Store / Banner) and offers each slot's options.
 * Only the chosen files are uploaded. Card backgrounds are saved to the template straight away;
 * cover and banner go into the product form and are saved with the product.
 */

type Slot = "card" | "cardTall" | "cover" | "banner"

type PackFile = { file: File; path: string; name: string; url: string; animated: boolean }

const IMAGE_RE = /\.(gif|png|jpe?g|webp)$/i

function classify(path: string): Slot | null {
  const p = path.toLowerCase()
  if (!IMAGE_RE.test(p)) return null
  if (p.includes("/bot cards/")) {
    if (!p.includes("card background")) return null // sample Rank/Welcome cards are not backgrounds
    if (p.includes("tall")) return "cardTall"
    if (p.includes("wide")) return "card"
    return null
  }
  if (p.includes("/store/")) return "cover"
  if (p.includes("/banner/") && (p.includes("/pre-made/") || p.includes("/constellation/"))) return "banner"
  return null
}

/** Sensible first picks: animated "Constellation" cards, the title banner with the title in the middle. */
function defaultPick(slot: Slot, files: PackFile[]): PackFile | undefined {
  const by = (fn: (f: PackFile) => boolean) => files.find(fn)
  if (slot === "card" || slot === "cardTall") {
    return by((f) => f.animated && /constellation/i.test(f.name)) ?? by((f) => f.animated) ?? files[0]
  }
  if (slot === "banner") return by((f) => /title banner 03/i.test(f.name) && !f.animated) ?? by((f) => !f.animated) ?? files[0]
  return files[0]
}

const SLOTS: Array<{ key: Slot; title: string; hint: string; aspect: string }> = [
  { key: "card", title: "Фон карток", hint: "/rank і картка нового рангу. GIF рухатиметься в Discord.", aspect: "aspect-[2.56/1]" },
  { key: "cardTall", title: "Фон лідерборду", hint: "Вища картка — беремо високий варіант, щоб не різало рамку.", aspect: "aspect-[1.71/1]" },
  { key: "cover", title: "Обкладинка товару", hint: "Картка в магазині і в «Моїх покупках».", aspect: "aspect-video" },
  { key: "banner", title: "Банер", hint: "Вузька смуга в превʼю сервера на сторінці встановлення. Напис має бути по центру.", aspect: "aspect-video" },
]

export function PackImport({
  templateId,
  onCover,
  onBanner,
}: {
  templateId: string
  onCover: (url: string) => void
  onBanner: (url: string) => void
}) {
  const [files, setFiles] = useState<PackFile[]>([])
  const [picked, setPicked] = useState<Partial<Record<Slot, string>>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const bySlot = useMemo(() => {
    const m: Record<Slot, PackFile[]> = { card: [], cardTall: [], cover: [], banner: [] }
    for (const f of files) {
      const s = classify(f.path)
      if (s) m[s].push(f)
    }
    for (const k of Object.keys(m) as Slot[]) m[k].sort((a, b) => Number(b.animated) - Number(a.animated) || a.name.localeCompare(b.name))
    return m
  }, [files])

  // Free the local previews when the list changes or the block goes away.
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), [files])

  function onFolder(list: FileList | null) {
    setDone(null)
    setError(null)
    const next: PackFile[] = []
    for (const file of Array.from(list ?? [])) {
      const path = "/" + ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      if (!classify(path)) continue
      next.push({ file, path, name: file.name.replace(/\.[^.]+$/, ""), url: URL.createObjectURL(file), animated: /\.gif$/i.test(file.name) })
    }
    if (!next.length) {
      setError("У цій папці не знайшлось Bot Cards, Store чи Banner. Вибери розпаковану папку паку цілком.")
      setFiles([])
      return
    }
    setFiles(next)
    const pre: Partial<Record<Slot, string>> = {}
    for (const s of SLOTS) {
      const group = next.filter((f) => classify(f.path) === s.key)
      const d = defaultPick(s.key, group)
      if (d) pre[s.key] = d.path
    }
    setPicked(pre)
  }

  async function apply() {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const urls: Partial<Record<Slot, string>> = {}
      for (const s of SLOTS) {
        const f = files.find((x) => x.path === picked[s.key])
        if (f) urls[s.key] = (await uploadFile(f.file)).url
      }
      if (urls.card || urls.cardTall) {
        await updateTemplateLevelingSettings(templateId, {
          ...(urls.card ? { rankBgImageUrl: urls.card } : {}),
          ...(urls.cardTall ? { rankBgTallImageUrl: urls.cardTall } : {}),
        })
      }
      if (urls.cover) onCover(urls.cover)
      if (urls.banner) onBanner(urls.banner)
      setDone(
        [
          urls.card || urls.cardTall ? "фони карток збережено в шаблоні" : null,
          urls.cover || urls.banner ? "обкладинку й банер підставлено нижче — натисни «Зберегти» товар" : null,
        ]
          .filter(Boolean)
          .join("; "),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити графіку")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Графіка з паку</p>
          <p className="text-xs text-[hsl(var(--muted-foreground))]">
            Вибери розпаковану папку Discord-паку — сторінка сама знайде фони карток, обкладинку й банери.
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/30 px-3 py-2 text-sm hover:border-[#FFDA78] hover:text-[#FFDA78]">
          <FolderOpen className="h-4 w-4" /> Вибрати папку паку
          <input
            type="file"
            className="hidden"
            multiple
            // Folder picker: supported by Chrome, Edge and Firefox.
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              onFolder(e.target.files)
              e.target.value = ""
            }}
          />
        </label>
      </div>

      {files.length > 0 &&
        SLOTS.map((s) => (
          <div key={s.key} className="grid gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-sm font-medium">{s.title}</span>
              <span className="text-xs text-[hsl(var(--muted-foreground))]">{s.hint}</span>
            </div>
            {bySlot[s.key].length === 0 ? (
              <span className="text-xs text-[hsl(var(--muted-foreground))]">У паку немає — лишаємо як є.</span>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPicked({ ...picked, [s.key]: undefined })}
                  className={cn(
                    "rounded-md border px-2 text-xs",
                    !picked[s.key] ? "border-[#FFDA78] text-[#FFDA78]" : "border-white/15 text-white/50",
                  )}
                >
                  Не міняти
                </button>
                {bySlot[s.key].map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    title={f.name}
                    onClick={() => setPicked({ ...picked, [s.key]: f.path })}
                    className={cn(
                      "relative w-36 overflow-hidden rounded-md border-2",
                      s.aspect,
                      picked[s.key] === f.path ? "border-[#FFDA78]" : "border-transparent opacity-80 hover:opacity-100",
                    )}
                  >
                    <img src={f.url} alt={f.name} className="h-full w-full object-cover" />
                    {f.animated && (
                      <span className="absolute left-1 top-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-white">GIF</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

      {files.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => void apply()} disabled={busy || !Object.values(picked).some(Boolean)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Застосувати
          </Button>
          {done && (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4" /> {done}
            </span>
          )}
        </div>
      )}
      {error && <p className="text-xs text-red-300">{error}</p>}
    </div>
  )
}
