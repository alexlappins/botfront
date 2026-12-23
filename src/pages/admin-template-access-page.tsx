import { useCallback, useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { AdminHeader } from "@/components/admin-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SearchableSelect, type SelectOption } from "@/components/searchable-select"
import { Loader2, Trash2 } from "lucide-react"
import {
  ApiError,
  adminAccessGrants,
  adminAccessUsers,
  adminGrantTemplateAccess,
  adminRevokeTemplateAccess,
  getServerTemplates,
  type AdminAccessGrant,
} from "@/lib/api"

export function AdminTemplateAccessPage() {
  const navigate = useNavigate()
  const [userId, setUserId] = useState("")
  const [params] = useSearchParams()
  // "Видати доступ" on a template card links here with ?template=<id>.
  const [templateId, setTemplateId] = useState(params.get("template") ?? "")
  const [query, setQuery] = useState("")
  const [users, setUsers] = useState<SelectOption[]>([])
  const [templates, setTemplates] = useState<SelectOption[]>([])
  const [grants, setGrants] = useState<AdminAccessGrant[] | null>(null)
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  /** Text for the buyer (Etsy chat), shown after a successful grant. */
  const [buyerText, setBuyerText] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const loadUsers = useCallback(async (q: string) => {
    setLoadingUsers(true)
    try {
      const rows = await adminAccessUsers(q)
      setUsers(
        rows.map((u) => ({
          value: u.userId,
          // Tag first when we know it; the id is always shown underneath, so a
          // user with no cached tag is still selectable.
          label: u.tag ?? u.userId,
          hint: `${u.userId} · ${u.source}`,
          avatarUrl: u.avatarUrl,
        })),
      )
    } catch {
      setUsers([])
    } finally {
      setLoadingUsers(false)
    }
  }, [])

  const loadGrants = useCallback(async () => {
    setGrants(await adminAccessGrants().catch(() => []))
  }, [])

  useEffect(() => {
    void loadUsers("")
    void loadGrants()
    void getServerTemplates()
      .then((list) =>
        setTemplates(list.map((t) => ({ value: t.id, label: t.name, hint: t.id, avatarUrl: t.iconUrl }))),
      )
      .catch(() => setTemplates([]))
  }, [loadUsers, loadGrants])

  async function run(action: "grant" | "revoke") {
    setError(null)
    setSuccess(null)
    setBuyerText(null)
    setCopied(false)
    try {
      if (action === "grant") await adminGrantTemplateAccess({ userId, templateId })
      else await adminRevokeTemplateAccess(userId, templateId)
      setSuccess(action === "grant" ? "Доступ видано." : "Доступ забрано.")
      if (action === "grant") {
        const name = templates.find((t) => t.value === templateId)?.label ?? "Discord"
        setBuyerText(
          `Hi! Your ${name} server is ready.\n\n1. Open ${window.location.origin}/purchases and log in with the Discord account you sent us.\n2. Press Install next to your server and follow the three steps on the page.\n3. The bot fills everything in for you.\n\nIf anything looks off, just reply here and we will help.`,
        )
      }
      await loadGrants()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
      if (e instanceof ApiError && e.status === 403) return setError("Немає доступу")
      setError(e instanceof Error ? e.message : "Помилка")
    }
  }

  const q = query.trim().toLowerCase()
  const shown = (grants ?? []).filter(
    (g) => !q || `${g.userTag ?? ""} ${g.userId} ${g.templateName}`.toLowerCase().includes(q),
  )

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Каталог" title="Доступи до шаблонів" />
      <main className="lvl-fit mx-auto max-w-6xl space-y-5 px-4 py-6">
        <p className="max-w-3xl text-sm text-[#E6DEFF]">
          Покупці отримують доступ автоматично. Тут ручна видача: замовлення з Etsy, подарунки, партнери. Сервер з’явиться у людини в «Мої покупки», Premium на 30 днів увімкнеться після встановлення.
        </p>

        <section
          aria-label="Видати доступ"
          className="flex flex-wrap items-end gap-3 rounded-3xl border-2 border-[#FFDA78]/45 bg-gradient-to-br from-[#FFDA78]/[0.12] to-white/[0.03] p-5"
        >
          <div className="grid min-w-0 flex-[2_1_260px] gap-2">
            <Label>Користувач Discord</Label>
            <SearchableSelect
              options={users}
              value={userId}
              onChange={setUserId}
              onSearch={loadUsers}
              loading={loadingUsers}
              placeholder="Вибери користувача"
              searchPlaceholder="Нік або повний Discord ID"
              emptyText="Нікого не знайдено. Встав повний Discord ID."
            />
          </div>
          <div className="grid min-w-0 flex-[2_1_220px] gap-2">
            <Label>Шаблон</Label>
            <SearchableSelect
              options={templates}
              value={templateId}
              onChange={setTemplateId}
              placeholder="Вибери шаблон"
              searchPlaceholder="Пошук шаблону"
            />
          </div>
          <Button onClick={() => void run("grant")} disabled={!userId || !templateId}>
            Видати доступ
          </Button>
          <Button variant="outline" onClick={() => void run("revoke")} disabled={!userId || !templateId}>
            Забрати
          </Button>
          <p className="basis-full text-xs text-[hsl(var(--muted-foreground))]">
            У списку спершу покупці й ті, хто вже має доступ, далі власники серверів, де стоїть бот.
          </p>
          {error && <p className="basis-full text-sm text-[hsl(var(--destructive))]">{error}</p>}
          {success && <p className="basis-full text-sm text-[#8DDAC5]">{success}</p>}
          {buyerText && (
            <div className="basis-full space-y-2">
              <Label htmlFor="buyer-text">Повідомлення для покупця</Label>
              <textarea
                id="buyer-text"
                readOnly
                rows={8}
                value={buyerText}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-2xl border border-white/15 bg-black/20 p-3 text-sm text-[#FFF6E6]"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(buyerText)
                    .then(() => setCopied(true))
                    .catch(() => document.getElementById("buyer-text")?.focus())
                }
              >
                {copied ? "Скопійовано" : "Скопіювати"}
              </Button>
            </div>
          )}
        </section>

        <section className="lvl-panel lvl-fill">
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-1 pt-3">
            <h2 className="text-xl font-bold">Видані доступи {grants ? `· ${grants.length}` : ""}</h2>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Фільтр: користувач або шаблон"
              aria-label="Фільтр доступів"
              className="max-w-xs"
            />
          </div>
          {!grants ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
            </div>
          ) : grants.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
              Вручну доступ ще нікому не видано.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="lvl-table">
                <thead>
                  <tr>
                    <th scope="col">Користувач</th>
                    <th scope="col">Шаблон</th>
                    <th scope="col">Видано</th>
                    <th scope="col">Встановлено</th>
                    <th scope="col">
                      <span className="sr-only">Дії</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((g) => (
                    <tr key={`${g.userId}-${g.templateId}`}>
                      <td>
                        <span className="block font-semibold text-[#FFF6E6]">{g.userTag ?? g.userId}</span>
                        <span className="font-mono text-[11px] text-[#B9AEE8]">{g.userId}</span>
                      </td>
                      <td>{g.templateName}</td>
                      <td className="whitespace-nowrap">{new Date(g.grantedAt).toLocaleDateString("uk-UA")}</td>
                      <td>
                        {g.installedGuildId ? (
                          <span className="text-[#8DDAC5]">так</span>
                        ) : (
                          <span className="text-[#FFB58A]">ще ні</span>
                        )}
                      </td>
                      <td className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            if (!confirm(`Забрати «${g.templateName}» у ${g.userTag ?? g.userId}?`)) return
                            await adminRevokeTemplateAccess(g.userId, g.templateId).catch(() => null)
                            await loadGrants()
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Забрати
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
