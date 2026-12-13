import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { useOutletContext } from "react-router-dom"
import { Copy, Layers, Loader2, Package, Search } from "lucide-react"
import {
  devTemplateDuplicate,
  devTemplates,
  type DevMe,
  type DevTemplateCard,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"

const STATUSES = ["", "draft", "published", "hidden", "unlisted"] as const

/** ТЗ этап 4: список шаблонов — превью, статус, цена, продажи, дублирование. */
export function DevTemplatesPage() {
  const me = useOutletContext<DevMe>()
  const [rows, setRows] = useState<DevTemplateCard[] | null>(null)
  const [q, setQ] = useState("")
  const [status, setStatus] = useState<string>("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setRows(await devTemplates({ q: q.trim() || undefined, status: status || undefined }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [q, status])

  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
  }, [load])

  async function duplicate(row: DevTemplateCard) {
    setBusy(row.id)
    try {
      await devTemplateDuplicate(row.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Duplicate failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Server templates</h1>
        <p className="text-xs text-white/45">{rows ? `${rows.length} template(s)` : "loading…"}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search templates"
            className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
        </div>
        {STATUSES.map((s) => (
          <button
            key={s || "all"}
            type="button"
            onClick={() => setStatus(s)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-xs",
              status === s
                ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                : "border-white/10 text-white/55 hover:bg-white/5",
            )}
          >
            {s || "all"}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => (
            <div key={t.id} className="dev-card overflow-hidden">
              <div className="relative h-28 bg-white/[0.04]">
                {t.coverImageUrl ? (
                  <img src={t.coverImageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full place-items-center text-white/15">
                    <Layers className="h-8 w-8" />
                  </div>
                )}
                <span
                  className={cn(
                    "absolute right-2 top-2 rounded-full px-2 py-0.5 text-[10px]",
                    t.status === "published"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : t.status === "draft"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-white/10 text-white/50",
                  )}
                >
                  {t.status}
                </span>
              </div>

              <div className="space-y-2 p-3">
                <div>
                  <p className="truncate text-sm font-medium text-white">{t.name}</p>
                  <p className="line-clamp-2 text-[11px] text-white/40">
                    {t.description ?? "No description"}
                  </p>
                </div>

                <div className="dev-mono flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/45">
                  <span>{t.price != null ? formatCents(t.price, t.currency) : "no price"}</span>
                  <span>{t.channels} ch</span>
                  <span className="inline-flex items-center gap-1">
                    <Package className="h-3 w-3" />
                    {t.sales}
                  </span>
                  <span className={t.latestVersion ? "text-[#FFDA78]" : "text-white/25"}>
                    {t.latestVersion ? `v${t.latestVersion}` : "unpublished"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <Link
                    to={`/dev/templates/${t.id}`}
                    className="flex-1 rounded-lg bg-[#FFDA78] px-3 py-1.5 text-center text-xs font-semibold text-[#241F45]"
                  >
                    Edit
                  </Link>
                  {me.capabilities.write && (
                    <button
                      type="button"
                      disabled={busy === t.id}
                      onClick={() => void duplicate(t)}
                      title="Duplicate this template"
                      className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5 hover:text-white"
                    >
                      {busy === t.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
