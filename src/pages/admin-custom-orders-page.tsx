import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ExternalLink, Loader2, Wand2 } from "lucide-react"
import { AdminHeader } from "@/components/admin-header"
import {
  adminCustomOrderReady,
  adminCustomOrders,
  adminUpdateCustomOrder,
  ApiError,
  getServerTemplates,
  type AdminCustomOrder,
  type CustomOrderStatus,
  type ServerTemplate,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"
import { statusTone } from "@/lib/custom-orders"

const LABEL: Record<CustomOrderStatus, string> = {
  awaiting_brief: "Чекає анкету",
  new: "Нове",
  in_progress: "В роботі",
  review: "На перевірці у клієнта",
  changes: "Правки",
  ready: "Готово до установки",
  installed: "Встановлено",
  cancelled: "Скасовано",
}
/** Statuses an admin may set by hand; ready/installed come from their own actions. */
const MANUAL: CustomOrderStatus[] = ["new", "in_progress", "review", "changes", "cancelled"]
const FEAT: Record<string, string> = {
  levels: "Рівні",
  welcome: "Привітання",
  rules: "Правила",
  reactionRoles: "Ролі за реакцією",
  announcements: "Анонси",
  twitch: "Twitch",
  goals: "Цілі сервера",
  tickets: "Тікети",
  emojis: "Емодзі й стікери",
  voice: "Голосові",
}
const GFX: Record<string, string> = { ours: "Наша графіка", mine: "Графіка клієнта", mixed: "Частково клієнта, доробляємо" }

/**
 * Admin queue for made-to-order servers (/admin/custom-orders). The admin
 * builds the template in the normal template editor, attaches it here, sends
 * it for review, and finally presses «Готово до установки», which issues the
 * client a private purchase they install like any shop order.
 */
export function AdminCustomOrdersPage() {
  const [rows, setRows] = useState<AdminCustomOrder[] | null>(null)
  const [templates, setTemplates] = useState<ServerTemplate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<"active" | "all">("active")

  useEffect(() => {
    adminCustomOrders()
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Не вдалося завантажити замовлення"))
    getServerTemplates().then(setTemplates).catch(() => null)
  }, [])

  const shown = useMemo(
    () => (rows ?? []).filter((r) => filter === "all" || !["installed", "cancelled"].includes(r.status)),
    [rows, filter],
  )

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <AdminHeader eyebrow="Клієнти" title="Сервери на замовлення" />
      <main className="lvl-fit mx-auto max-w-6xl space-y-4 px-4 py-6">
        <div className="lvl-tabs" role="group" aria-label="Фільтр">
          {(
            [
              ["active", "Активні"],
              ["all", "Усі"],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)} className={cn("lvl-tab", filter === v && "on")}>
              {l}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}
        {!rows && !error && <Loader2 className="mx-auto h-6 w-6 animate-spin text-white/40" />}
        {rows && shown.length === 0 && <p className="py-10 text-center text-sm text-white/45">Замовлень поки немає.</p>}

        <div className="grid gap-3">
          {shown.map((o) => (
            <div key={o.id} className="rounded-2xl border border-white/10 bg-white/[0.03]">
              <button type="button" onClick={() => setOpenId(openId === o.id ? null : o.id)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left">
                <Wand2 className="h-5 w-5 shrink-0 text-amber-300" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-white">{o.brief?.serverName || "— анкета не заповнена —"}</div>
                  <div className="text-xs text-white/45">
                    {o.userName ?? o.userId} · {new Date(o.createdAt).toLocaleString("uk")} · {formatCents(o.amount, o.currency)}
                    {o.brief?.kind === "existing" && " · переробка наявного"}
                  </div>
                </div>
                <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", statusTone(o.status))}>{LABEL[o.status]}</span>
              </button>
              {openId === o.id && <OrderPanel order={o} templates={templates} onSaved={(n) => setRows((rs) => (rs ?? []).map((r) => (r.id === n.id ? n : r)))} />}
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

function OrderPanel({ order, templates, onSaved }: { order: AdminCustomOrder; templates: ServerTemplate[]; onSaved: (o: AdminCustomOrder) => void }) {
  const [status, setStatus] = useState<CustomOrderStatus>(order.status)
  const [templateId, setTemplateId] = useState(order.templateId ?? "")
  const [msg, setMsg] = useState(order.messageToClient ?? "")
  const [adminNote, setAdminNote] = useState(order.adminNote ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [confirmReady, setConfirmReady] = useState(false)
  const locked = order.status === "ready" || order.status === "installed"
  const b = order.brief

  async function run(fn: () => Promise<AdminCustomOrder>, done: string) {
    setBusy(true)
    setError(null)
    setOk(null)
    try {
      const n = await fn()
      onSaved(n)
      setStatus(n.status)
      setOk(done)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Помилка")
    } finally {
      setBusy(false)
      setConfirmReady(false)
    }
  }

  const field = "w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-sm text-white focus:border-amber-300/60 focus:outline-none"

  return (
    <div className="grid gap-5 border-t border-white/10 px-4 py-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
      <div className="min-w-0 space-y-3 text-sm">
        {!b ? (
          <p className="text-white/50">Клієнт ще не заповнив анкету.</p>
        ) : (
          <dl className="grid gap-2.5">
            {(
              [
                ["Тип", b.kind === "existing" ? `Переробка: ${b.existingGuildName} (${b.existingGuildId})` : "Новий сервер"],
                ["Аудиторія", b.audience],
                ["Тема / стиль", b.theme],
                ["Опис", b.description],
                ["Функції", b.features.map((f) => FEAT[f] ?? f).join(", ")],
                ["Графіка", GFX[b.graphics] ?? b.graphics],
                ["Референси", b.references],
                ["Мова сервера", b.language],
                ["Контакт", b.contact],
                ["Правки клієнта", order.clientNote ?? ""],
                ["Преміум", order.premiumNote ?? (order.premiumGranted ? "видано" : "")],
              ] as [string, string][]
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-white/40">{k}</dt>
                  <dd className="whitespace-pre-wrap break-words text-white/85">{v}</dd>
                </div>
              ))}
          </dl>
        )}
        {b && b.files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {b.files.map((f) => (
              <a key={f} href={f} target="_blank" rel="noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg border border-white/10">
                <img src={f} alt="" className="h-full w-full object-cover" />
              </a>
            ))}
          </div>
        )}
        <p className="text-xs text-white/35">
          Правок використано: {order.revisionsUsed} з 1 · ID {order.id}
        </p>
      </div>

      <div className="min-w-0 space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`st-${order.id}`}>
            Статус
          </label>
          <select id={`st-${order.id}`} className={field} value={status} disabled={locked} onChange={(e) => setStatus(e.target.value as CustomOrderStatus)}>
            {locked && <option value={order.status}>{LABEL[order.status]}</option>}
            {MANUAL.map((s) => (
              <option key={s} value={s}>
                {LABEL[s]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-white/40">«На перевірці» — клієнт отримає повідомлення в Discord і зможе погодити або попросити правки.</p>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`tp-${order.id}`}>
            Шаблон
          </label>
          <div className="flex gap-2">
            <select id={`tp-${order.id}`} className={field} value={templateId} disabled={locked} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">— не вибрано —</option>
              {templates.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name}
                </option>
              ))}
            </select>
            {templateId && (
              <Link to={`/server-templates/${templateId}`} className="grid shrink-0 place-items-center rounded-lg border border-white/10 px-2.5 text-white/60 hover:text-white" title="Відкрити в редакторі">
                <ExternalLink className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`mc-${order.id}`}>
            Повідомлення клієнту (видно на сторінці замовлення)
          </label>
          <textarea id={`mc-${order.id}`} rows={3} className={field} value={msg} onChange={(e) => setMsg(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`an-${order.id}`}>
            Нотатка (тільки для нас)
          </label>
          <textarea id={`an-${order.id}`} rows={2} className={field} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
        </div>

        {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        {ok && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">{ok}</p>}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () =>
                  adminUpdateCustomOrder(order.id, {
                    ...(locked ? {} : { status, templateId: templateId || null }),
                    messageToClient: msg || null,
                    adminNote: adminNote || null,
                  }),
                "Збережено",
              )
            }
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Зберегти
          </button>
          {!locked && order.status === "in_progress" && order.templateId && (
            confirmReady ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => adminCustomOrderReady(order.id), "Клієнт отримав доступ до установки")}
                  className="rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-[#241F45] hover:bg-amber-200 disabled:opacity-60"
                >
                  Так, видати клієнту
                </button>
                <button type="button" onClick={() => setConfirmReady(false)} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/70">
                  Ні
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmReady(true)} className="rounded-lg border border-amber-300/50 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-300/10">
                Готово до установки
              </button>
            )
          )}
        </div>
        {!locked && order.status === "in_progress" && !order.templateId && (
          <p className="text-[11px] text-white/40">«Готово до установки» з'явиться, коли шаблон буде вибраний і збережений.</p>
        )}
        {confirmReady && <p className="text-[11px] text-amber-100/80">Шаблон заблокується, клієнт отримає покупку і зможе встановити сервер.</p>}
      </div>
    </div>
  )
}
