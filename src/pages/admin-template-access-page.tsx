import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AdminHeader } from "@/components/admin-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
  const [templateId, setTemplateId] = useState("")
  const [users, setUsers] = useState<SelectOption[]>([])
  const [templates, setTemplates] = useState<SelectOption[]>([])
  const [grants, setGrants] = useState<AdminAccessGrant[] | null>(null)
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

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
    try {
      if (action === "grant") await adminGrantTemplateAccess({ userId, templateId })
      else await adminRevokeTemplateAccess(userId, templateId)
      setSuccess(action === "grant" ? "Access granted." : "Access revoked.")
      await loadGrants()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
      if (e instanceof ApiError && e.status === 403) return setError("No access")
      setError(e instanceof Error ? e.message : "Error")
    }
  }

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Каталог" title="Доступи до шаблонів" />
      <main className="container mx-auto max-w-3xl space-y-4 px-4 py-8">
        <Card>
          <CardHeader>
            <CardTitle>Grant / Revoke</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2">
              <Label>User</Label>
              <SearchableSelect
                options={users}
                value={userId}
                onChange={setUserId}
                onSearch={loadUsers}
                loading={loadingUsers}
                placeholder="Pick a user"
                searchPlaceholder="Search by name or paste a Discord ID"
                emptyText="No match. Paste a full Discord ID to look it up."
              />
              <p className="text-xs text-[hsl(var(--muted-foreground))]">
                Buyers and existing grant holders come first, then owners of servers the bot is on.
              </p>
            </div>

            <div className="grid gap-2">
              <Label>Template</Label>
              <SearchableSelect
                options={templates}
                value={templateId}
                onChange={setTemplateId}
                placeholder="Pick a template"
                searchPlaceholder="Search templates"
              />
            </div>

            {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}
            {success && <p className="text-sm text-[hsl(var(--primary))]">{success}</p>}

            <div className="flex gap-2">
              <Button onClick={() => void run("grant")} disabled={!userId || !templateId}>
                Grant
              </Button>
              <Button variant="outline" onClick={() => void run("revoke")} disabled={!userId || !templateId}>
                Revoke
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Current access {grants ? `(${grants.length})` : ""}</CardTitle>
          </CardHeader>
          <CardContent>
            {!grants ? (
              <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
            ) : grants.length === 0 ? (
              <p className="text-sm text-[hsl(var(--muted-foreground))]">Nobody has manual access yet.</p>
            ) : (
              <div className="space-y-1.5">
                {grants.map((g) => (
                  <div
                    key={`${g.userId}-${g.templateId}`}
                    className="flex items-center gap-3 rounded-lg border border-[hsl(var(--border))] px-3 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate">
                        {g.userTag ?? g.userId}
                        <span className="text-[hsl(var(--muted-foreground))]"> → {g.templateName}</span>
                      </p>
                      <p className="font-mono text-[10px] text-[hsl(var(--muted-foreground))]">
                        {g.userId} · {new Date(g.grantedAt).toLocaleDateString()}
                        {g.installedGuildId ? " · installed" : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      title="Revoke"
                      onClick={async () => {
                        if (!confirm(`Revoke ${g.templateName} from ${g.userTag ?? g.userId}?`)) return
                        await adminRevokeTemplateAccess(g.userId, g.templateId).catch(() => null)
                        await loadGrants()
                      }}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--destructive))]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
