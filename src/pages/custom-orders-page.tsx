import { useCallback, useEffect, useState } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  ArrowLeft,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MessageSquareText,
  Sparkles,
  Wand2,
  X,
} from "lucide-react"
import {
  ApiError,
  approveCustomOrder,
  getCustomOrderServers,
  getMyCustomOrder,
  getMyCustomOrders,
  requestCustomOrderChanges,
  submitCustomOrderBrief,
  uploadFile,
  type CustomOrderBrief,
  type CustomOrderStatus,
  type CustomOrderView,
} from "@/lib/api"
import { cn } from "@/lib/utils"
import { CO_FEATURES, statusTone } from "@/lib/custom-orders"

const STAGES: CustomOrderStatus[][] = [
  ["awaiting_brief", "new"],
  ["in_progress", "changes"],
  ["review"],
  ["ready"],
  ["installed"],
]

/** Turns https:// links in our message into clickable links; everything else stays text. */
function linkify(text: string) {
  return text.split(/(https:\/\/[^\s]+)/g).map((part, i) =>
    /^https:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-amber-200 underline underline-offset-2">
        {part}
      </a>
    ) : (
      part
    ),
  )
}

function StatusChip({ s }: { s: CustomOrderStatus }) {
  const { t } = useTranslation()
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", statusTone(s))}>
      {t(`co.status.${s}`)}
    </span>
  )
}

/** /custom-orders — the client's made-to-order servers. */
export function CustomOrdersPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<CustomOrderView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [justPaid] = useState(() => params.get("status") === "paid")
  const [tries, setTries] = useState(0)

  const load = useCallback(async () => {
    try {
      const list = await getMyCustomOrders()
      setRows(list)
      setError(null)
      return list
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) navigate("/login", { replace: true })
      else setError(e instanceof ApiError ? e.message : t("co.client.loadError"))
      return null
    }
  }, [navigate, t])

  useEffect(() => {
    if (justPaid) setParams({}, { replace: true })
    const h = setTimeout(() => void load(), 0)
    return () => clearTimeout(h)
  }, [justPaid, load, setParams])

  // Stripe redirects before its webhook lands: right after paying, poll until
  // the order shows up, then open its brief straight away.
  useEffect(() => {
    if (!justPaid || !rows) return
    const fresh = rows.find((r) => r.status === "awaiting_brief")
    if (fresh) {
      navigate(`/custom-orders/${fresh.id}`, { replace: true })
      return
    }
    if (tries >= 12) return
    const h = setTimeout(() => {
      setTries((n) => n + 1)
      void load()
    }, 2500)
    return () => clearTimeout(h)
  }, [justPaid, rows, tries, load, navigate])

  const waiting = justPaid && rows && !rows.some((r) => r.status === "awaiting_brief") && tries < 12

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Wand2 className="h-7 w-7 text-amber-300" />
            {t("co.client.title")}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-white/50">{t("co.client.sub")}</p>
        </div>
        <Link
          to="/custom-server"
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white/85 hover:bg-white/10"
        >
          <Sparkles className="h-4 w-4" />
          {t("co.client.newOrder")}
        </Link>
      </div>

      {waiting && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("co.client.confirming")}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!rows && !error && (
        <div className="flex justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-white/40" />
        </div>
      )}

      {rows && rows.length === 0 && !waiting && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.06] text-amber-200">
            <Wand2 className="h-7 w-7" />
          </span>
          <h2 className="text-lg font-semibold text-white">{t("co.client.emptyTitle")}</h2>
          <p className="max-w-md text-sm text-white/55">{t("co.client.emptyText")}</p>
          <Link to="/custom-server" className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-500">
            <Sparkles className="h-4 w-4" />
            {t("co.client.learnMore")}
          </Link>
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="grid gap-3">
          {rows.map((o) => (
            <Link
              key={o.id}
              to={`/custom-orders/${o.id}`}
              className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 hover:border-white/20 hover:bg-white/[0.05]"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-300/10 text-amber-200">
                <Wand2 className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-white">{o.brief?.serverName || t("co.client.untitled")}</div>
                <div className="text-xs text-white/45">
                  {t("co.client.orderedOn", { date: new Date(o.createdAt).toLocaleDateString(i18n.language) })}
                </div>
              </div>
              <StatusChip s={o.status} />
              <span className="text-sm font-medium text-white/70">{t(`co.client.next.${o.status}`)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/** /custom-orders/:id — brief, progress, review and install for one order. */
export function CustomOrderPage() {
  const { id = "" } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [order, setOrder] = useState<CustomOrderView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getMyCustomOrder(id)
      .then((o) => alive && setOrder(o))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) navigate("/login", { replace: true })
        else if (alive) setError(e instanceof ApiError ? e.message : t("co.client.loadError"))
      })
    return () => {
      alive = false
    }
  }, [id, navigate, t])

  function flash(msg: string) {
    setToast(msg)
    setTimeout(() => setToast(null), 5000)
  }

  async function act(fn: () => Promise<CustomOrderView>, ok: string) {
    setBusy(true)
    setError(null)
    try {
      setOrder(await fn())
      flash(ok)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("co.client.actionError"))
    } finally {
      setBusy(false)
    }
  }

  if (!order) {
    return error ? (
      <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        {error}
      </div>
    ) : (
      <div className="flex justify-center py-16">
        <Loader2 className="h-7 w-7 animate-spin text-white/40" />
      </div>
    )
  }

  const stageIdx = STAGES.findIndex((g) => g.includes(order.status))
  const briefOpen = order.status === "awaiting_brief" || (order.status === "new" && editing)

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {toast && (
        <div role="status" className="fixed right-5 top-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200 shadow-xl backdrop-blur">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}

      <Link to="/custom-orders" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white">
        <ArrowLeft className="h-4 w-4" />
        {t("co.client.back")}
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 truncate text-3xl font-bold">{order.brief?.serverName || t("co.client.newServer")}</h1>
        <StatusChip s={order.status} />
      </div>

      {order.status !== "cancelled" && (
        <ol className="grid grid-cols-5 gap-2" aria-label={t("co.client.progress")}>
          {STAGES.map((_, i) => (
            <li key={i} className="min-w-0">
              <div className={cn("h-1.5 rounded-full", i < stageIdx ? "bg-emerald-400/70" : i === stageIdx ? "bg-amber-300" : "bg-white/10")} />
              <div className={cn("mt-1.5 truncate text-[11px] sm:text-xs", i === stageIdx ? "font-semibold text-white" : "text-white/45")}>
                {t(`co.client.stage${i + 1}`)}
              </div>
            </li>
          ))}
        </ol>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-lg font-semibold text-white">{t(`co.client.head.${order.status}`)}</h2>
        <p className="mt-1 text-sm leading-relaxed text-white/60">
          {t(`co.client.body.${order.status}`, { days: order.premiumDays })}
        </p>

        {order.messageToClient && order.status !== "awaiting_brief" && (
          <div className="mt-4 rounded-xl border border-violet-300/30 bg-violet-400/10 px-4 py-3">
            <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-200">
              <MessageSquareText className="h-3.5 w-3.5" />
              {t("co.client.fromUs")}
            </div>
            <p className="whitespace-pre-wrap break-words text-sm text-white/85">{linkify(order.messageToClient)}</p>
          </div>
        )}

        {order.status === "review" && (
          <div className="mt-5 space-y-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => approveCustomOrder(order.id), t("co.client.approved"))}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t("co.client.approve")}
            </button>
            {order.revisionsLeft > 0 ? (
              <div className="space-y-2">
                <label htmlFor="co-changes" className="block text-sm font-medium text-white/80">
                  {t("co.client.changesLabel", { n: order.revisionsLeft })}
                </label>
                <textarea
                  id="co-changes"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={4}
                  maxLength={4000}
                  placeholder={t("co.client.changesPh")}
                  className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-amber-300/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || note.trim().length < 3}
                  onClick={() => void act(() => requestCustomOrderChanges(order.id, note), t("co.client.changesSent"))}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-50"
                >
                  {t("co.client.sendChanges")}
                </button>
              </div>
            ) : (
              <p className="text-xs text-white/45">{t("co.client.noRevisions")}</p>
            )}
          </div>
        )}

        {order.status === "ready" && order.purchaseId && (
          <Link
            to={`/install/${order.purchaseId}`}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-amber-300 px-5 py-2.5 text-sm font-bold text-[#241F45] hover:bg-amber-200"
          >
            <Wand2 className="h-4 w-4" />
            {t("co.client.install")}
          </Link>
        )}

        {order.status === "new" && !editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white/85 hover:bg-white/10"
          >
            {t("co.client.editBrief")}
          </button>
        )}
      </section>

      {briefOpen ? (
        <BriefForm
          initial={order.brief}
          onCancel={order.status === "new" ? () => setEditing(false) : undefined}
          onSubmit={async (b) => {
            const next = await submitCustomOrderBrief(order.id, b)
            setOrder(next)
            setEditing(false)
            flash(t("co.client.briefSaved"))
            window.scrollTo({ top: 0, behavior: "smooth" })
          }}
        />
      ) : (
        order.brief && <BriefSummary brief={order.brief} lang={i18n.language} />
      )}
    </div>
  )
}

function BriefSummary({ brief }: { brief: CustomOrderBrief; lang: string }) {
  const { t } = useTranslation()
  const rows: [string, string][] = [
    [t("co.brief.kind"), brief.kind === "existing" ? `${t("co.brief.kindExisting")}: ${brief.existingGuildName ?? ""}` : t("co.brief.kindNew")],
    [t("co.brief.audience"), t(`co.brief.aud.${brief.audience}`)],
    [t("co.brief.theme"), brief.theme],
    [t("co.brief.description"), brief.description],
    [t("co.brief.features"), brief.features.map((f) => (CO_FEATURES as readonly string[]).includes(f) ? t(`co.feat.${f}`) : f).join(", ")],
    [t("co.brief.graphics"), t(`co.gfx.${brief.graphics}.t`)],
    [t("co.brief.references"), brief.references],
    [t("co.brief.language"), brief.language],
    [t("co.brief.contact"), brief.contact],
  ]
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
      <h2 className="mb-3 text-base font-semibold text-white">{t("co.brief.yourBrief")}</h2>
      <dl className="grid gap-3">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="grid gap-1 sm:grid-cols-[180px_minmax(0,1fr)]">
              <dt className="text-xs font-semibold uppercase tracking-wider text-white/40">{k}</dt>
              <dd className="whitespace-pre-wrap break-words text-sm text-white/80">{v}</dd>
            </div>
          ))}
      </dl>
      {brief.files.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {brief.files.map((f) => (
            <a key={f} href={f} target="_blank" rel="noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg border border-white/10">
              <img src={f} alt="" className="h-full w-full object-cover" />
            </a>
          ))}
        </div>
      )}
    </section>
  )
}

const LANG_NAMES: Record<string, string> = { uk: "Українська", en: "English", ru: "Русский", es: "Español", pt: "Português" }

function BriefForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: CustomOrderBrief | null
  onSubmit: (b: Partial<CustomOrderBrief>) => Promise<void>
  onCancel?: () => void
}) {
  const { t, i18n } = useTranslation()
  const [b, setB] = useState<Partial<CustomOrderBrief>>(
    () =>
      initial ?? {
        kind: "new",
        audience: "streamer",
        graphics: "ours",
        features: ["levels", "welcome", "rules", "reactionRoles"],
        files: [],
        language: LANG_NAMES[i18n.language.slice(0, 2)] ?? "English",
      },
  )
  const [servers, setServers] = useState<{ id: string; name: string; iconUrl: string | null }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof CustomOrderBrief>(k: K, v: CustomOrderBrief[K]) => setB((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    if (b.kind === "existing" && !servers) getCustomOrderServers().then(setServers).catch(() => setServers([]))
  }, [b.kind, servers])

  async function addFiles(list: FileList | null) {
    if (!list?.length) return
    setUploading(true)
    setError(null)
    try {
      const urls: string[] = []
      for (const f of Array.from(list).slice(0, 20 - (b.files?.length ?? 0))) urls.push((await uploadFile(f)).url)
      set("files", [...(b.files ?? []), ...urls])
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("co.brief.uploadError"))
    } finally {
      setUploading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!b.serverName?.trim()) return setError(t("co.brief.errName"))
    if ((b.description ?? "").trim().length < 20) return setError(t("co.brief.errDescription"))
    if (b.kind === "existing" && !b.existingGuildId) return setError(t("co.brief.errServer"))
    setBusy(true)
    try {
      await onSubmit(b)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("co.client.actionError"))
    } finally {
      setBusy(false)
    }
  }

  const input =
    "w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-amber-300/60 focus:outline-none"
  const label = "mb-1.5 block text-sm font-medium text-white/85"
  const hint = "mt-1 text-xs text-white/40"
  const choice = (on: boolean) =>
    cn(
      "flex cursor-pointer flex-col gap-0.5 rounded-xl border px-3.5 py-3 text-left text-sm transition",
      on ? "border-amber-300/60 bg-amber-300/10 text-white" : "border-white/10 bg-white/[0.02] text-white/70 hover:border-white/20",
    )

  return (
    <form onSubmit={submit} className="space-y-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5" noValidate>
      <div>
        <h2 className="text-lg font-semibold text-white">{t("co.brief.title")}</h2>
        <p className="mt-1 text-sm text-white/55">{t("co.brief.sub")}</p>
      </div>

      <fieldset>
        <legend className={label}>{t("co.brief.kind")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["new", "existing"] as const).map((k) => (
            <label key={k} className={choice(b.kind === k)}>
              <input type="radio" name="co-kind" className="sr-only" checked={b.kind === k} onChange={() => set("kind", k)} />
              <span className="font-semibold">{t(k === "new" ? "co.brief.kindNew" : "co.brief.kindExisting")}</span>
              <span className="text-xs text-white/50">{t(k === "new" ? "co.brief.kindNewHint" : "co.brief.kindExistingHint")}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {b.kind === "existing" && (
        <div>
          <label htmlFor="co-guild" className={label}>
            {t("co.brief.pickServer")}
          </label>
          {servers === null ? (
            <Loader2 className="h-5 w-5 animate-spin text-white/40" />
          ) : servers.length === 0 ? (
            <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">{t("co.brief.noServers")}</p>
          ) : (
            <select
              id="co-guild"
              value={b.existingGuildId ?? ""}
              onChange={(e) => set("existingGuildId", e.target.value || null)}
              className={input}
            >
              <option value="">{t("co.brief.pickServerPh")}</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <p className={hint}>{t("co.brief.existingSafe")}</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="co-name" className={label}>
            {t("co.brief.serverName")} *
          </label>
          <input id="co-name" className={input} maxLength={100} value={b.serverName ?? ""} onChange={(e) => set("serverName", e.target.value)} placeholder={t("co.brief.serverNamePh")} />
        </div>
        <div>
          <label htmlFor="co-aud" className={label}>
            {t("co.brief.audience")}
          </label>
          <select id="co-aud" className={input} value={b.audience ?? "other"} onChange={(e) => set("audience", e.target.value)}>
            {["streamer", "vtuber", "gaming", "community", "other"].map((a) => (
              <option key={a} value={a}>
                {t(`co.brief.aud.${a}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="co-theme" className={label}>
          {t("co.brief.theme")}
        </label>
        <input id="co-theme" className={input} maxLength={300} value={b.theme ?? ""} onChange={(e) => set("theme", e.target.value)} placeholder={t("co.brief.themePh")} />
      </div>

      <div>
        <label htmlFor="co-desc" className={label}>
          {t("co.brief.description")} *
        </label>
        <textarea id="co-desc" rows={7} maxLength={4000} className={input} value={b.description ?? ""} onChange={(e) => set("description", e.target.value)} placeholder={t("co.brief.descriptionPh")} />
        <p className={hint}>{t("co.brief.descriptionHint")}</p>
      </div>

      <fieldset>
        <legend className={label}>{t("co.brief.features")}</legend>
        <div className="flex flex-wrap gap-2">
          {CO_FEATURES.map((f) => {
            const on = b.features?.includes(f) ?? false
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => set("features", on ? (b.features ?? []).filter((x) => x !== f) : [...(b.features ?? []), f])}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium",
                  on ? "border-amber-300/60 bg-amber-300/15 text-white" : "border-white/10 text-white/60 hover:bg-white/5",
                )}
              >
                {t(`co.feat.${f}`)}
              </button>
            )
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className={label}>{t("co.brief.graphics")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {(["ours", "mine", "mixed"] as const).map((g) => (
            <label key={g} className={choice(b.graphics === g)}>
              <input type="radio" name="co-gfx" className="sr-only" checked={b.graphics === g} onChange={() => set("graphics", g)} />
              <span className="font-semibold">{t(`co.gfx.${g}.t`)}</span>
              <span className="text-xs text-white/50">{t(`co.gfx.${g}.d`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {b.graphics !== "ours" && (
        <div>
          <span className={label}>{t("co.brief.files")}</span>
          <div className="flex flex-wrap gap-2">
            {(b.files ?? []).map((f) => (
              <div key={f} className="relative h-20 w-20 overflow-hidden rounded-lg border border-white/10">
                <img src={f} alt="" className="h-full w-full object-cover" />
                <button
                  type="button"
                  aria-label={t("co.brief.removeFile")}
                  onClick={() => set("files", (b.files ?? []).filter((x) => x !== f))}
                  className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white hover:bg-black"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {(b.files?.length ?? 0) < 20 && (
              <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border border-dashed border-white/20 text-white/50 hover:border-amber-300/50 hover:text-amber-100">
                {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
                <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple className="sr-only" onChange={(e) => void addFiles(e.target.files)} />
              </label>
            )}
          </div>
          <p className={hint}>{t("co.brief.filesHint")}</p>
        </div>
      )}

      <div>
        <label htmlFor="co-refs" className={label}>
          {t("co.brief.references")}
        </label>
        <textarea id="co-refs" rows={3} maxLength={4000} className={input} value={b.references ?? ""} onChange={(e) => set("references", e.target.value)} placeholder={t("co.brief.referencesPh")} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="co-lang" className={label}>
            {t("co.brief.language")}
          </label>
          <input id="co-lang" className={input} maxLength={40} value={b.language ?? ""} onChange={(e) => set("language", e.target.value)} />
          <p className={hint}>{t("co.brief.languageHint")}</p>
        </div>
        <div>
          <label htmlFor="co-contact" className={label}>
            {t("co.brief.contact")}
          </label>
          <input id="co-contact" className={input} maxLength={300} value={b.contact ?? ""} onChange={(e) => set("contact", e.target.value)} placeholder={t("co.brief.contactPh")} />
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy || uploading}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-300 px-5 py-2.5 text-sm font-bold text-[#241F45] hover:bg-amber-200 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {t(initial ? "co.brief.save" : "co.brief.submit")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-xl border border-white/15 px-4 py-2 text-sm text-white/70 hover:bg-white/5">
            {t("co.brief.cancel")}
          </button>
        )}
      </div>
    </form>
  )
}
