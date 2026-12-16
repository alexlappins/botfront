import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AdminHeader } from "@/components/admin-header"
import { useAuth } from "@/contexts/auth-context"
import {
  adminAccessGrants,
  adminListStoreTemplates,
  createServerTemplate,
  devTemplateImport,
  deleteServerTemplate,
  getServerTemplates,
  type AdminAccessGrant,
  type ServerTemplate,
  type StoreTemplateProduct,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"
import { FileUp, KeyRound, Pencil, Plus, Rocket, Trash2 } from "lucide-react"

/** Cover gradients for templates without an icon; picked by name so they stay stable. */
const COVERS = [
  ["#8B5E3C", "#D9A066"],
  ["#C2577D", "#F2A7C3"],
  ["#6B4FA8", "#E0A2D9"],
  ["#2F6B4F", "#8DDAC5"],
  ["#7A3E2A", "#FFB58A"],
  ["#2B2468", "#7468DA"],
  ["#4B2A6B", "#B4A6FF"],
  ["#1F5B7A", "#8FD3F4"],
]
function coverFor(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const [a, b] = COVERS[h % COVERS.length]
  return `linear-gradient(135deg, ${a}, ${b})`
}
function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
}

/**
 * Card cover: the shop cover (or first screenshot) when the template has one,
 * with the server icon as a small badge; otherwise the icon or initials on the
 * gradient. A file that no longer loads falls back the same way.
 */
function TemplateCover({ name, cover, iconUrl }: { name: string; cover: string | null; iconUrl: string | null }) {
  const [broken, setBroken] = useState(false)
  if (!cover || broken) {
    return (
      <span className="lvl-tpl-mark">
        <TemplateIcon name={name} url={iconUrl} />
      </span>
    )
  }
  return (
    <>
      <img src={cover} alt="" loading="lazy" onError={() => setBroken(true)} className="lvl-tpl-img" />
      {iconUrl && (
        <span className="lvl-tpl-ava">
          <TemplateIcon name={name} url={iconUrl} />
        </span>
      )}
    </>
  )
}

/** Server icon; falls back to initials when there is none or the file no longer loads. */
function TemplateIcon({ name, url }: { name: string; url: string | null }) {
  const [broken, setBroken] = useState(false)
  if (!url || broken) {
    return <span className="lvl-display lvl-tpl-initials font-bold text-[#FFF6E6]/90">{initials(name)}</span>
  }
  return (
    <img
      src={url}
      alt=""
      onError={() => setBroken(true)}
      className="lvl-tpl-icon rounded-full border-2 border-[#241F45] object-cover"
    />
  )
}

type Filter = "all" | "onsale" | "nosale"

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("uk-UA", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

export function ServerTemplatesListPage() {
  const { user, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [templates, setTemplates] = useState<ServerTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)

  async function importFile(file: File | undefined) {
    if (!file) return
    setImportError(null)
    setImporting(true)
    try {
      let data: unknown
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw new Error("Це не файл шаблону: не вдалося прочитати JSON.")
      }
      const created = await devTemplateImport(data)
      navigate(`/server-templates/${created.id}`)
    } catch (e) {
      setImportError(e instanceof Error ? e.message : "Імпорт не вдався")
    } finally {
      setImporting(false)
      if (importInput.current) importInput.current.value = ""
    }
  }
  const [createName, setCreateName] = useState("")
  const [createDescription, setCreateDescription] = useState("")
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createDiscordUrl, setCreateDiscordUrl] = useState("")
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ServerTemplate | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [products, setProducts] = useState<StoreTemplateProduct[]>([])
  const [grants, setGrants] = useState<AdminAccessGrant[]>([])
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState("")

  useEffect(() => {
    if (!user) return
    getServerTemplates()
      .then(setTemplates)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
    // Shop / access numbers are decoration on the cards — never block the list on them.
    adminListStoreTemplates().then(setProducts).catch(() => setProducts([]))
    adminAccessGrants().then(setGrants).catch(() => setGrants([]))
  }, [user])

  useEffect(() => {
    if (!authLoading && !user) navigate("/login", { replace: true })
  }, [authLoading, user, navigate])

  async function handleCreate() {
    const name = createName.trim()
    if (!name) return
    setCreateError(null)
    setCreating(true)
    try {
      const created = await createServerTemplate({
        name,
        description: createDescription.trim() || null,
        discordTemplateUrl: createDiscordUrl.trim() || null,
      })
      setTemplates((prev) => [created, ...prev])
      setCreateOpen(false)
      setCreateName("")
      setCreateDescription("")
      setCreateDiscordUrl("")
      navigate(`/server-templates/${created.id}`)
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Не вдалося створити")
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeletingId(deleteTarget.id)
    setDeleteError(null)
    try {
      await deleteServerTemplate(deleteTarget.id)
      setTemplates((prev) => prev.filter((x) => x.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Не вдалося видалити")
    } finally {
      setDeletingId(null)
    }
  }

  if (authLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-[hsl(var(--muted-foreground))]">Завантаження…</div>
      </div>
    )
  }

  const productOf = (id: string) => products.find((p) => p.templateId === id)
  const onSaleCount = templates.filter((t) => productOf(t.id)).length
  const q = query.trim().toLowerCase()
  const shown = templates.filter((t) => {
    if (q && !t.name.toLowerCase().includes(q)) return false
    if (filter === "onsale") return Boolean(productOf(t.id))
    if (filter === "nosale") return !productOf(t.id)
    return true
  })
  const FILTERS: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "Усі", count: templates.length },
    { id: "onsale", label: "У магазині", count: onSaleCount },
    { id: "nosale", label: "Не в магазині", count: templates.length - onSaleCount },
  ]

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Каталог" title="Шаблони серверів" wide />

      <main className="lvl-fit lvl-wide space-y-5 px-4 py-6">
        {importError && <p className="text-sm text-[hsl(var(--destructive))]">{importError}</p>}
        {error && (
          <div className="rounded-lg bg-[hsl(var(--destructive)/0.2)] p-4 text-[hsl(var(--destructive))]">{error}</div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="lvl-tabs" role="group" aria-label="Фільтр шаблонів">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className={cn("lvl-tab", filter === f.id && "on")}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                <span>{f.count}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Знайти шаблон"
              aria-label="Знайти шаблон"
              className="min-w-[180px] max-w-sm flex-1"
            />
            <input
              ref={importInput}
              id="template-import-file"
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => void importFile(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              disabled={importing}
              onClick={() => importInput.current?.click()}
              title="Створити новий шаблон із файлу .json"
            >
              <FileUp className="h-4 w-4" />
              {importing ? "Імпортую…" : "Імпорт із файлу"}
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Новий шаблон
            </Button>
          </div>
        </div>

        {loading ? (
          <p className="text-[hsl(var(--muted-foreground))]">Завантаження…</p>
        ) : templates.length === 0 ? (
          <div className="lvl-panel px-6 py-12 text-center text-[hsl(var(--muted-foreground))]">
            <p>Шаблонів ще немає.</p>
            <p className="mt-2 text-sm">
              Створи шаблон і налаштуй ролі, канали, повідомлення й авторолі, щоб ставити його на сервери.
            </p>
          </div>
        ) : shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">Нічого не знайдено.</p>
        ) : (
          <ul className="lvl-fill lvl-tpl-grid">
            {shown.map((t) => {
              const product = productOf(t.id)
              const mine = grants.filter((g) => g.templateId === t.id)
              const installed = mine.filter((g) => g.installedGuildId).length
              const cover = product?.coverImageUrl || product?.screenshots?.[0] || null
              return (
                <li key={t.id} className="lvl-panel lvl-tpl-card !p-0">
                  <Link
                    to={`/server-templates/${t.id}`}
                    className="lvl-tpl-cover"
                    style={{ background: coverFor(t.name) }}
                    aria-label={`Відкрити ${t.name}`}
                  >
                    <TemplateCover name={t.name} cover={cover} iconUrl={t.iconUrl} />
                    {product ? (
                      <span className="lvl-badge lvl-badge-ok lvl-tpl-badge border-2 border-[#241F45]">
                        У магазині · {formatCents(product.price, product.currency)}
                      </span>
                    ) : (
                      <span className="lvl-badge lvl-badge-soft lvl-tpl-badge border-2 border-[#241F45]">Не в магазині</span>
                    )}
                  </Link>
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div>
                      <h2 className="text-lg font-bold leading-tight">{t.name}</h2>
                      <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-[hsl(var(--muted-foreground))]">
                        {t.description || "Без опису"}
                      </p>
                    </div>
                    <dl className="lvl-tpl-stats">
                      <div>
                        <dd>{product ? (product.salesCount ?? 0) : "—"}</dd>
                        <dt>Продажів</dt>
                      </div>
                      <div>
                        <dd>{mine.length}</dd>
                        <dt>Доступів</dt>
                      </div>
                      <div>
                        <dd>{installed}</dd>
                        <dt>Встановлено</dt>
                      </div>
                    </dl>
                    <p className="text-xs text-[#B9AEE8]">Створено {formatDate(t.createdAt)}</p>
                    <div className="mt-auto grid gap-2">
                      <Button asChild size="sm" className="w-full">
                        <Link to={`/server-templates/${t.id}`}>
                          <Pencil className="h-3.5 w-3.5" />
                          Редагувати
                        </Link>
                      </Button>
                      <div className="lvl-tpl-actions">
                        {/* Owner shortcut (TZ §14): the same install wizard customers use. */}
                        <Link to={`/install-template/${t.id}`} aria-label={`Встановити ${t.name} на сервер`}>
                          <Rocket aria-hidden="true" />
                          Встановити
                        </Link>
                        <Link to={`/admin/template-access?template=${t.id}`} aria-label={`Видати доступ до ${t.name}`}>
                          <KeyRound aria-hidden="true" />
                          Доступ
                        </Link>
                        <button
                          type="button"
                          className="danger"
                          aria-label={`Видалити ${t.name}`}
                          onClick={() => {
                            setDeleteError(null)
                            setDeleteTarget(t)
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                          Видалити
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </main>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новий шаблон</DialogTitle>
            <DialogDescription>Потрібна лише назва. Опис можна додати пізніше в редакторі.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="st-name">Назва *</Label>
              <Input
                id="st-name"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="наприклад, Cozy Cats"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="st-desc">Опис</Label>
              <Input
                id="st-desc"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder="Короткий опис шаблону"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="st-discord-url">Посилання на шаблон Discord</Label>
              <Input
                id="st-discord-url"
                value={createDiscordUrl}
                onChange={(e) => setCreateDiscordUrl(e.target.value)}
                placeholder="https://discord.new/..."
              />
            </div>
            {createError && (
              <p className="text-sm text-[hsl(var(--destructive))]">{createError}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Скасувати</Button>
            <Button onClick={handleCreate} disabled={creating || !createName.trim()}>
              {creating ? "Створюю…" : "Створити"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Видалити шаблон?</DialogTitle>
            <DialogDescription>
              Шаблон «{deleteTarget?.name}» буде видалено назавжди разом з усіма повідомленнями,
              авторолями й налаштуваннями. Це не можна скасувати.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p className="text-sm text-[hsl(var(--destructive))]">{deleteError}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={!!deletingId}>
              Скасувати
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={!!deletingId}
            >
              {deletingId ? "Видаляю…" : "Видалити"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
