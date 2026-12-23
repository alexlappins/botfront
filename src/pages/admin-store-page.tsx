import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { AdminHeader } from "@/components/admin-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  ApiError,
  adminListStoreOrders,
  adminListStoreTemplates,
  adminRefundStoreOrder,
  adminUpsertStoreTemplate,
  getServerTemplates,
  updateServerTemplate,
  uploadFile,
  type AdminStoreOrder,
  type ProductStatus,
  type ServerTemplate,
  type StoreCategory,
  type StoreTemplateProduct,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { PackImport } from "@/components/admin/pack-import"
import { centsToInput, formatCents, parsePriceToCents } from "@/lib/price"
import { ExternalLink, Loader2, Pencil, Plus, RotateCcw, Star, Trash2, Upload, X } from "lucide-react"

const CATEGORIES: { value: StoreCategory; label: string }[] = [
  { value: "streamer", label: "Streamer" },
  { value: "vtuber", label: "VTuber" },
  { value: "gaming", label: "Gaming" },
  { value: "community", label: "Community" },
  { value: "anime", label: "Anime" },
  { value: "crypto", label: "Crypto" },
  { value: "streaming", label: "Streaming" },
  { value: "other", label: "Other" },
]

const STATUSES: { value: ProductStatus; label: string }[] = [
  { value: "draft", label: "Чернетка" },
  { value: "published", label: "Опубліковано" },
  { value: "archived", label: "В архіві" },
]

const CURRENCIES = ["USD", "EUR", "UAH"]

export function AdminStorePage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<"products" | "orders">("products")
  const [templates, setTemplates] = useState<ServerTemplate[]>([])
  const [storeRows, setStoreRows] = useState<StoreTemplateProduct[]>([])
  const [loading, setLoading] = useState(true)

  // Editor state
  const [templateId, setTemplateId] = useState("")
  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [price, setPrice] = useState("10")
  const [oldPrice, setOldPrice] = useState("")
  const [currency, setCurrency] = useState("USD")
  const [status, setStatus] = useState<ProductStatus>("draft")
  const [longDescription, setLongDescription] = useState("")
  const [category, setCategory] = useState<StoreCategory | "">("")
  const [tags, setTags] = useState<string[]>([])
  const [tagDraft, setTagDraft] = useState("")
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null)
  const [bannerImageUrl, setBannerImageUrl] = useState<string | null>(null)
  const [uploadingBanner, setUploadingBanner] = useState(false)
  const [screenshots, setScreenshots] = useState<string[]>([])
  const [featured, setFeatured] = useState(false)
  const [featuredOrder, setFeaturedOrder] = useState("0")
  const [discordTemplateUrl, setDiscordTemplateUrl] = useState("")

  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploadingShot, setUploadingShot] = useState(false)
  const [uploadingCover, setUploadingCover] = useState(false)
  /** The editor lives in a side panel; closed until a product is picked. */
  const [panelOpen, setPanelOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [orders, setOrders] = useState<AdminStoreOrder[] | null>(null)
  const [ordersError, setOrdersError] = useState<string | null>(null)
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null)

  async function loadOrders() {
    try {
      setOrders(await adminListStoreOrders())
      setOrdersError(null)
    } catch (e) {
      setOrdersError(e instanceof Error ? e.message : "Не вдалося завантажити замовлення")
    }
  }

  async function refund(o: AdminStoreOrder) {
    if (
      !confirm(
        `Повернути гроші за «${o.productName}» покупцю ${o.buyerTag ?? o.buyerId}? Уже встановлений сервер лишається без змін.`,
      )
    )
      return
    setBusyOrderId(o.id)
    setOrdersError(null)
    try {
      await adminRefundStoreOrder(o.id)
      await loadOrders()
    } catch (e) {
      setOrdersError(e instanceof Error ? e.message : "Не вдалося повернути гроші")
    } finally {
      setBusyOrderId(null)
    }
  }

  async function reload() {
    setLoading(true)
    try {
      const [tpls, rows] = await Promise.all([getServerTemplates(), adminListStoreTemplates()])
      setTemplates(tpls)
      setStoreRows(rows)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
      if (e instanceof ApiError && e.status === 403) return setError("Немає доступу")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
    void loadOrders()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Load the editor with the currently saved values for the selected template,
   * if a store row already exists. Falls back to defaults for new products.
   */
  function selectTemplate(id: string) {
    setTemplateId(id)
    setPanelOpen(true)
    setError(null)
    setSuccess(null)
    const tpl = templates.find((t) => t.id === id)
    setDiscordTemplateUrl(tpl?.discordTemplateUrl ?? "")
    const existing = storeRows.find((r) => r.templateId === id)
    if (existing) {
      setName(existing.name ?? "")
      setSlug(existing.slug ?? "")
      // Prices live in cents in the DB; the form edits dollars (99.99).
      setPrice(centsToInput(existing.price))
      setOldPrice(existing.oldPrice != null ? centsToInput(existing.oldPrice) : "")
      setCurrency(existing.currency)
      setStatus(existing.status ?? (existing.isActive ? "published" : "draft"))
      setLongDescription(existing.longDescription ?? "")
      setCategory((existing.category as StoreCategory | null) ?? "")
      setTags(existing.tags ?? [])
      setCoverImageUrl(existing.coverImageUrl ?? null)
      setBannerImageUrl(existing.bannerImageUrl ?? null)
      setScreenshots(existing.screenshots ?? [])
      setFeatured(Boolean(existing.featured))
      setFeaturedOrder(String(existing.featuredOrder ?? 0))
    } else {
      setName(tpl?.name ?? "")
      setSlug("")
      setPrice("10")
      setOldPrice("")
      setCurrency("USD")
      setStatus("draft")
      setLongDescription("")
      setCategory("")
      setTags([])
      setCoverImageUrl(null)
      setBannerImageUrl(null)
      setScreenshots([])
      setFeatured(false)
      setFeaturedOrder("0")
    }
  }

  async function uploadScreenshot(file: File) {
    if (screenshots.length >= 20) {
      setError("Максимум 20 скриншотів на товар.")
      return
    }
    setUploadingShot(true)
    setError(null)
    try {
      const { url } = await uploadFile(file)
      setScreenshots((s) => [...s, url])
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити файл")
    } finally {
      setUploadingShot(false)
    }
  }

  async function uploadBanner(file: File) {
    setUploadingBanner(true)
    setError(null)
    try {
      const { url } = await uploadFile(file)
      setBannerImageUrl(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити файл")
    } finally {
      setUploadingBanner(false)
    }
  }

  async function uploadCover(file: File) {
    setUploadingCover(true)
    setError(null)
    try {
      const { url } = await uploadFile(file)
      setCoverImageUrl(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не вдалося завантажити файл")
    } finally {
      setUploadingCover(false)
    }
  }

  async function submit() {
    setError(null)
    setSuccess(null)
    // Dollars → cents; both "." and "," accepted (TZ §3).
    const priceCents = parsePriceToCents(price)
    if (priceCents == null || priceCents <= 0) {
      setError("Некоректна ціна. Приклади: 99, 99.99, 99,99")
      return
    }
    const oldPriceCents = oldPrice.trim() ? parsePriceToCents(oldPrice) : null
    if (oldPrice.trim() && oldPriceCents == null) {
      setError("Некоректна стара ціна.")
      return
    }
    setSaving(true)
    try {
      await adminUpsertStoreTemplate({
        templateId,
        name: name.trim() || null,
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        price: priceCents,
        oldPrice: oldPriceCents,
        currency,
        status,
        longDescription: longDescription.trim() || null,
        category: category || null,
        tags,
        coverImageUrl,
        bannerImageUrl,
        screenshots,
        featured,
        featuredOrder: Number(featuredOrder) || 0,
      })
      // discord_template_url lives on the server template (TZ-2 §1/§5) —
      // saved alongside so the install flow always has the discord.new link.
      await updateServerTemplate(templateId, {
        discordTemplateUrl: discordTemplateUrl.trim() || null,
      })
      setSuccess("Збережено.")
      void reload()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return navigate("/login", { replace: true })
      setError(e instanceof Error ? e.message : "Помилка")
    } finally {
      setSaving(false)
    }
  }

  const isExisting = storeRows.some((r) => r.templateId === templateId)
  const tplName = (id: string) => templates.find((t) => t.id === id)?.name ?? "—"
  const statusOf = (r: StoreTemplateProduct): ProductStatus =>
    r.status ?? (r.isActive ? "published" : "draft")
  const q = query.trim().toLowerCase()
  const shownRows = q
    ? storeRows.filter((r) => `${r.name ?? ""} ${tplName(r.templateId)}`.toLowerCase().includes(q))
    : storeRows
  const totalSales = storeRows.reduce((n, r) => n + (r.salesCount ?? 0), 0)
  const published = storeRows.filter((r) => statusOf(r) === "published").length
  const paidOrders = (orders ?? []).filter((o) => o.status === "paid")
  const notDeployed = paidOrders.filter((o) => !o.deployedGuildId).length

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Каталог" title="Магазин" />
      <main className="lvl-fit mx-auto max-w-6xl space-y-5 px-4 py-6">
        <div className="lvl-stats">
          <Stat label="Товарів" value={storeRows.length} hint={`${published} опубліковано`} />
          <Stat label="Продажів усього" value={totalSales} />
          <Stat label="Замовлень" value={orders ? orders.length : "…"} hint={orders ? `${paidOrders.length} оплачено` : undefined} />
          <Stat
            label="Оплачено, але не встановлено"
            value={orders ? notDeployed : "…"}
            tone={notDeployed > 0 ? "warn" : "ok"}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="lvl-tabs" role="tablist" aria-label="Розділи магазину">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "products"}
              className={cn("lvl-tab", tab === "products" && "on")}
              onClick={() => setTab("products")}
            >
              Товари<span>{storeRows.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "orders"}
              className={cn("lvl-tab", tab === "orders" && "on")}
              onClick={() => setTab("orders")}
            >
              Замовлення<span>{orders ? orders.length : ""}</span>
            </button>
          </div>
          {tab === "products" && (
            <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Пошук товару"
                aria-label="Пошук товару"
                className="max-w-xs"
              />
              <Button onClick={() => selectTemplate("")}>
                <Plus className="h-4 w-4" />
                Додати товар
              </Button>
            </div>
          )}
        </div>

        {tab === "orders" && (
          <div className="lvl-panel lvl-fill overflow-x-auto">
            {ordersError && <p className="px-4 pt-3 text-sm text-[hsl(var(--destructive))]">{ordersError}</p>}
            {!orders ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
              </div>
            ) : orders.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">Замовлень ще немає.</p>
            ) : (
              <table className="lvl-table">
                <thead>
                  <tr>
                    <th scope="col">Товар</th>
                    <th scope="col">Покупець</th>
                    <th scope="col">Сума</th>
                    <th scope="col">Дата</th>
                    <th scope="col">Видача</th>
                    <th scope="col">
                      <span className="sr-only">Дії</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-semibold text-[#FFF6E6]">
                        {o.productName}
                        {o.status === "refunded" && <span className="lvl-badge lvl-badge-bad ml-2">повернено</span>}
                      </td>
                      <td>{o.buyerTag ?? o.buyerId}</td>
                      <td className="whitespace-nowrap">{formatCents(o.amount, o.currency)}</td>
                      <td className="whitespace-nowrap">{new Date(o.createdAt).toLocaleDateString("uk-UA")}</td>
                      <td>
                        {o.deployedGuildId ? (
                          <span className="text-[#8DDAC5]">встановлено: {o.deployedGuildName ?? o.deployedGuildId}</span>
                        ) : (
                          <span className="text-[#FFB58A]">не встановлено</span>
                        )}
                      </td>
                      <td className="text-right">
                        {o.status === "paid" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyOrderId === o.id}
                            onClick={() => void refund(o)}
                          >
                            {busyOrderId === o.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Повернути гроші
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "products" && (
          <div className="lvl-fill-row flex flex-wrap items-start gap-5">
            <div className="lvl-panel min-w-0 flex-[3_1_520px] overflow-x-auto">
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
                </div>
              ) : storeRows.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-[hsl(var(--muted-foreground))]">
                  Товарів ще немає. Натисни «Додати товар» і вибери шаблон сервера.
                </p>
              ) : (
                <table className="lvl-table">
                  <thead>
                    <tr>
                      <th scope="col">Товар</th>
                      <th scope="col">Ціна</th>
                      <th scope="col">Статус</th>
                      <th scope="col" className="text-right">
                        Продажі
                      </th>
                      <th scope="col">
                        <span className="sr-only">Дії</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((r) => {
                      const st = statusOf(r)
                      return (
                        <tr key={r.id} className={cn(panelOpen && templateId === r.templateId && "on")}>
                          <td>
                            <span className="flex items-center gap-1.5 font-semibold text-[#FFF6E6]">
                              {r.featured && <Star className="h-3.5 w-3.5 shrink-0 fill-[#FFDA78] text-[#FFDA78]" />}
                              {r.name}
                            </span>
                            <span className="text-xs text-[#B9AEE8]">
                              шаблон {tplName(r.templateId)}
                              {r.category ? ` · ${r.category}` : ""}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            {formatCents(r.price, r.currency)}
                            {r.oldPrice != null && (
                              <span className="ml-1.5 text-xs text-[#B9AEE8] line-through">
                                {formatCents(r.oldPrice, r.currency)}
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={cn(
                                "lvl-badge",
                                st === "published" ? "lvl-badge-ok" : st === "archived" ? "lvl-badge-bad" : "lvl-badge-soft",
                              )}
                            >
                              {STATUSES.find((x) => x.value === st)?.label ?? st}
                            </span>
                          </td>
                          <td className="text-right">{r.salesCount ?? 0}</td>
                          <td className="text-right">
                            <Button size="sm" variant="outline" onClick={() => selectTemplate(r.templateId)}>
                              <Pencil className="h-3.5 w-3.5" />
                              Змінити
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {panelOpen && (
              <aside className="lvl-sidepanel flex-[1_1_360px]" aria-label="Товар">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xl font-bold">{isExisting ? "Змінити товар" : "Новий товар"}</h2>
                  <button
                    type="button"
                    onClick={() => setPanelOpen(false)}
                    aria-label="Закрити"
                    className="grid h-10 w-10 place-items-center rounded-full border border-white/25 text-[#FFF6E6] hover:border-[#FFDA78] hover:text-[#FFDA78]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-2">
                  <Label>Шаблон сервера</Label>
                  <Select
                    value={templateId || "__none__"}
                    onValueChange={(v) => selectTemplate(v === "__none__" ? "" : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Вибери шаблон" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Не вибрано</SelectItem>
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label>Назва товару</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва, яку бачить покупець" />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label>Ціна</Label>
                    <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="99.99" />
                  </div>
                  <div className="grid gap-2">
                    <Label>Стара ціна (знижка)</Label>
                    <Input
                      value={oldPrice}
                      onChange={(e) => setOldPrice(e.target.value)}
                      inputMode="decimal"
                      placeholder="—"
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>Статус</Label>
                    <Select value={status} onValueChange={(v) => setStatus(v as ProductStatus)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUSES.map((x) => (
                          <SelectItem key={x.value} value={x.value}>
                            {x.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-2">
                    <Label>Валюта</Label>
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CURRENCIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>Категорія</Label>
                  <Select
                    value={category || "__none__"}
                    onValueChange={(v) => setCategory(v === "__none__" ? "" : (v as StoreCategory))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="—" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Без категорії</SelectItem>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-2">
                  <Label>Опис (markdown)</Label>
                  <textarea
                    value={longDescription}
                    onChange={(e) => setLongDescription(e.target.value)}
                    rows={5}
                    placeholder="Можна **жирний**, *курсив*, `код`."
                    className="w-full rounded-md border border-[hsl(var(--input))] bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))]"
                  />
                </div>

                {templateId && (
                  <PackImport templateId={templateId} onCover={setCoverImageUrl} onBanner={setBannerImageUrl} />
                )}

                <div className="grid gap-2">
                  <Label>Обкладинка (16:9)</Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/30 px-3 py-2 text-sm hover:border-[#FFDA78] hover:text-[#FFDA78]",
                        uploadingCover && "cursor-not-allowed opacity-50",
                      )}
                    >
                      {uploadingCover ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      {coverImageUrl ? "Замінити" : "Завантажити"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingCover}
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void uploadCover(f)
                          e.target.value = ""
                        }}
                      />
                    </label>
                    {coverImageUrl ? (
                      <div className="relative h-14 w-24 overflow-hidden rounded-md border border-[hsl(var(--border))]">
                        <img src={coverImageUrl} alt="Обкладинка" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setCoverImageUrl(null)}
                          aria-label="Прибрати обкладинку"
                          className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white hover:bg-red-500/80"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">без неї береться перший скриншот</span>
                    )}
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>Банер (широка смуга на сторінці встановлення)</Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/30 px-3 py-2 text-sm hover:border-[#FFDA78] hover:text-[#FFDA78]",
                        uploadingBanner && "cursor-not-allowed opacity-50",
                      )}
                    >
                      {uploadingBanner ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                      {bannerImageUrl ? "Замінити" : "Завантажити"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingBanner}
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void uploadBanner(f)
                          e.target.value = ""
                        }}
                      />
                    </label>
                    {bannerImageUrl ? (
                      <div className="relative h-10 w-[136px] overflow-hidden rounded-md border border-[hsl(var(--border))]">
                        <img src={bannerImageUrl} alt="Банер" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setBannerImageUrl(null)}
                          aria-label="Прибрати банер"
                          className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white hover:bg-red-500/80"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">без нього береться обкладинка; напис має бути по центру</span>
                    )}
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>Скриншоти ({screenshots.length} / 20)</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {screenshots.map((src, i) => (
                      <div
                        key={src + i}
                        className="relative aspect-video overflow-hidden rounded-md border border-[hsl(var(--border))]"
                      >
                        <img src={src} alt={`Скриншот ${i + 1}`} className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setScreenshots(screenshots.filter((_, idx) => idx !== i))}
                          aria-label="Видалити скриншот"
                          className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white hover:bg-red-500/80"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    <label
                      className={cn(
                        "grid aspect-video cursor-pointer place-items-center rounded-md border-2 border-dashed border-white/25 hover:border-[#FFDA78]",
                        (uploadingShot || screenshots.length >= 20) && "cursor-not-allowed opacity-50",
                      )}
                    >
                      {uploadingShot ? (
                        <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--muted-foreground))]" />
                      ) : (
                        <Upload className="h-5 w-5 text-[hsl(var(--muted-foreground))]" aria-label="Додати скриншот" />
                      )}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={uploadingShot || screenshots.length >= 20}
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          if (f) void uploadScreenshot(f)
                          e.target.value = ""
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>Теги</Label>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((t) => (
                        <span key={t} className="lvl-badge lvl-badge-soft">
                          {t}
                          <button
                            type="button"
                            onClick={() => setTags(tags.filter((x) => x !== t))}
                            aria-label={`Прибрати тег ${t}`}
                            className="ml-1 opacity-70 hover:opacity-100"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <Input
                    value={tagDraft}
                    placeholder="Новий тег і Enter"
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        const t = tagDraft.trim()
                        if (t && !tags.includes(t) && tags.length < 24) setTags([...tags, t])
                        setTagDraft("")
                      }
                    }}
                  />
                </div>

                <details className="rounded-xl border border-white/10 px-3 py-2 text-sm">
                  <summary className="cursor-pointer select-none text-[#E6DEFF]">Додатково</summary>
                  <div className="mt-3 space-y-3">
                    <div className="grid gap-2">
                      <Label>Адреса сторінки (/shop/…)</Label>
                      <Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="автоматично з назви" />
                    </div>
                    <div className="grid gap-2">
                      <Label>Посилання на шаблон Discord</Label>
                      <Input
                        value={discordTemplateUrl}
                        onChange={(e) => setDiscordTemplateUrl(e.target.value)}
                        placeholder="https://discord.new/xxxx"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(e) => setFeatured(e.target.checked)}
                        className="h-4 w-4"
                      />
                      <Star className={cn("h-4 w-4", featured ? "fill-[#FFDA78] text-[#FFDA78]" : "text-[#B9AEE8]")} />
                      Показувати на головній магазину
                    </label>
                    {featured && (
                      <div className="grid gap-1">
                        <Label className="text-xs">Порядок на головній</Label>
                        <Input
                          value={featuredOrder}
                          onChange={(e) => setFeaturedOrder(e.target.value)}
                          type="number"
                          placeholder="0"
                        />
                      </div>
                    )}
                  </div>
                </details>

                {error && <p className="text-sm text-[hsl(var(--destructive))]">{error}</p>}
                {success && <p className="text-sm text-[#8DDAC5]">{success}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={submit} disabled={!templateId.trim() || saving}>
                    {saving ? "Зберігаю…" : "Зберегти"}
                  </Button>
                  {isExisting && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        const row = storeRows.find((r) => r.templateId === templateId)
                        window.open(`/shop/${row?.slug ?? row?.id ?? ""}`, "_blank")
                      }}
                    >
                      <ExternalLink className="h-4 w-4" />
                      Як бачить покупець
                    </Button>
                  )}
                </div>
              </aside>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: number | string
  hint?: string
  tone?: "ok" | "warn"
}) {
  return (
    <div className="lvl-stat">
      <span className="lvl-stat-label">{label}</span>
      <span
        className={cn("lvl-stat-value", tone === "ok" && "text-[#8DDAC5]", tone === "warn" && "text-[#FFB58A]")}
      >
        {value}
      </span>
      {hint && <span className="lvl-stat-hint">{hint}</span>}
    </div>
  )
}
