import { useCallback, useEffect, useState } from "react"
import { useOutletContext } from "react-router-dom"
import { Loader2, Plus, RotateCcw, Trash2 } from "lucide-react"
import {
  devListUsers,
  devRemoveUser,
  devReset2fa,
  devUpsertUser,
  type DevMe,
  type DevRole,
  type DevUserRow,
} from "@/lib/api"
import { cn } from "@/lib/utils"

const ROLES: { v: DevRole; hint: string }[] = [
  { v: "owner", hint: "Усе, включно з фінансами, видачею Premium і видаленням даних" },
  { v: "admin", hint: "Усе, крім керування ролями й видалення даних" },
  { v: "support", hint: "Лише перегляд, зокрема очима користувача" },
  { v: "marketer", hint: "Аналітика, джерела, магазин — без фінансів і даних користувачів" },
]

/** Whitelist management. Owner-only; the API enforces that independently. */
export function DevTeamPage() {
  const me = useOutletContext<DevMe>()
  const [rows, setRows] = useState<DevUserRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [discordId, setDiscordId] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [role, setRole] = useState<DevRole>("support")
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setRows(await devListUsers())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load")
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!me.capabilities.manageDevUsers) {
    return <p className="text-sm text-white/50">Твоя роль не може керувати доступом до панелі.</p>
  }

  async function add() {
    setBusy(true)
    setError(null)
    try {
      await devUpsertUser({ discordId: discordId.trim(), role, displayName: displayName.trim() || undefined })
      setDiscordId("")
      setDisplayName("")
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save")
    } finally {
      setBusy(false)
    }
  }

  async function remove(row: DevUserRow) {
    // Irreversible and security-relevant — make them type the id (ТЗ UI rules).
    const typed = prompt(`Type the Discord ID to remove access for ${row.displayName ?? row.discordId}:`)
    if (typed?.trim() !== row.discordId) return
    await devRemoveUser(row.discordId).catch((e) => setError(String(e)))
    await load()
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">Доступ до панелі</h1>
        <p className="mt-0.5 text-xs text-white/45">
          Список доступу зберігається в базі: нова людина отримує доступ одразу.
        </p>
      </div>

      <div className="dev-card space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input
            value={discordId}
            onChange={(e) => setDiscordId(e.target.value.replace(/\D/g, ""))}
            placeholder="Discord ID"
            className="dev-mono rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Імʼя (необовʼязково)"
            className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#FFDA78]/60"
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy || discordId.length < 5}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FFDA78] px-4 py-2 text-sm font-semibold text-[#241F45] disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Add
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ROLES.map((r) => (
            <button
              key={r.v}
              type="button"
              onClick={() => setRole(r.v)}
              title={r.hint}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-medium",
                role === r.v
                  ? "border-[#FFDA78] bg-[#FFDA78]/15 text-white"
                  : "border-white/10 text-white/55 hover:bg-white/5",
              )}
            >
              {r.v}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-white/35">{ROLES.find((r) => r.v === role)?.hint}</p>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="dev-card divide-y divide-white/5">
          {rows.map((r) => (
            <div key={r.discordId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate text-white">{r.displayName ?? r.discordId}</p>
                <p className="dev-mono text-[11px] text-white/35">{r.discordId}</p>
              </div>
              <span className="dev-mono text-[11px] uppercase tracking-wider text-[#FFDA78]">{r.role}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px]",
                  r.totpEnabled ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300",
                )}
              >
                {r.totpEnabled ? "2FA on" : "2FA pending"}
              </span>
              <span className="dev-mono text-[11px] text-white/30">
                {r.lastLoginAt ? new Date(r.lastLoginAt).toLocaleDateString() : "never"}
              </span>
              <button
                type="button"
                onClick={() => void devReset2fa(r.discordId).then(load)}
                title="Скинути 2FA (налаштує заново при наступному вході)"
                className="grid h-8 w-8 place-items-center rounded-lg text-white/35 hover:bg-white/5 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              {r.discordId !== me.discordId && (
                <button
                  type="button"
                  onClick={() => void remove(r)}
                  className="grid h-8 w-8 place-items-center rounded-lg text-white/35 hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
