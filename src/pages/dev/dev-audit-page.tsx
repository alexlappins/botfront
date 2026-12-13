import { useCallback, useEffect, useState } from "react"
import { Loader2, Search } from "lucide-react"
import { devAuditLog, type AdminAuditRow } from "@/lib/api"

/** Read-only by construction: the API has no update or delete path (ТЗ §1). */
export function DevAuditPage() {
  const [rows, setRows] = useState<AdminAuditRow[] | null>(null)
  const [filter, setFilter] = useState("")
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setRows(null)
    try {
      setRows(await devAuditLog({ limit: 100, action: filter.trim() || undefined }))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [filter])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="lvl-fit space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Журнал дій</h1>
        <p className="mt-0.5 text-xs text-white/45">
          Кожна дія в цій панелі. Тільки додавання: змінити чи видалити запис звідси не можна.
        </p>
      </div>

      <div className="relative max-w-xs">
        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Фільтр за дією, наприклад dev.user"
          className="w-full rounded-lg border border-white/10 bg-black/40 py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#FFDA78]/60"
        />
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-white/40">Записів ще немає.</p>
      ) : (
        <div className="dev-card lvl-fill divide-y divide-white/5">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="dev-mono text-[#FFDA78]">{r.action}</span>
              <span className="text-white/70">{r.actorName ?? r.actorId}</span>
              {r.actorRole && (
                <span className="dev-mono text-[10px] uppercase text-white/35">{r.actorRole}</span>
              )}
              {r.objectId && (
                <span className="dev-mono text-xs text-white/45">
                  {r.objectType}:{r.objectLabel ?? r.objectId}
                </span>
              )}
              {(r.valueBefore || r.valueAfter) && (
                <span className="dev-mono text-[11px] text-white/35">
                  {JSON.stringify(r.valueBefore)} → {JSON.stringify(r.valueAfter)}
                </span>
              )}
              <span className="dev-mono ml-auto text-[11px] text-white/30" title={r.createdAt}>
                {new Date(r.createdAt).toLocaleString()} {r.ip ? `· ${r.ip}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
