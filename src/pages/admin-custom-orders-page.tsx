import { useEffect, useMemo, useState } from "react"
import { Loader2, Wand2 } from "lucide-react"
import { AdminHeader } from "@/components/admin-header"
import {
  adminCustomOrders,
  adminDeliverCustomOrder,
  adminUpdateCustomOrder,
  ApiError,
  type AdminCustomOrder,
  type CustomOrderStatus,
} from "@/lib/api"
import { formatCents } from "@/lib/price"
import { cn } from "@/lib/utils"
import { statusTone } from "@/lib/custom-orders"

const LABEL: Record<CustomOrderStatus, string> = {
  awaiting_brief: "Чекає анкету",
  new: "Нове",
  in_progress: "В роботі",
  review: "Клієнт дивиться сервер",
  changes: "Правки",
  ready: "Готово до установки",
  installed: "Здано",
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
 * Admin queue for made-to-order servers (/admin/custom-orders). The work
 * itself happens on Discord: Mike builds the server, invites the client,
 * takes one round of changes and transfers ownership. «Здано» then checks
 * that the client owns the server and the bot is on it, and gifts Premium.
 */
export function AdminCustomOrdersPage() {
  const [rows, setRows] = useState<AdminCustomOrder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<"active" | "all">("active")

  useEffect(() => {
    adminCustomOrders()
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Не вдалося завантажити замовлення"))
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
                    {o.contactDmOk === false && <span className="text-amber-300"> · бот не зміг написати клієнту</span>}
                  </div>
                </div>
                <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", statusTone(o.status))}>{LABEL[o.status]}</span>
              </button>
              {openId === o.id && <OrderPanel order={o} onSaved={(n) => setRows((rs) => (rs ?? []).map((r) => (r.id === n.id ? n : r)))} />}
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

function OrderPanel({ order, onSaved }: { order: AdminCustomOrder; onSaved: (o: AdminCustomOrder) => void }) {
  const [status, setStatus] = useState<CustomOrderStatus>(order.status)
  const [msg, setMsg] = useState(order.messageToClient ?? "")
  const [adminNote, setAdminNote] = useState(order.adminNote ?? "")
  const [guildId, setGuildId] = useState(order.guildId ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [confirmDeliver, setConfirmDeliver] = useState(false)
  const done = order.status === "installed"
  const b = order.brief

  async function run(fn: () => Promise<AdminCustomOrder>, doneMsg: string) {
    setBusy(true)
    setError(null)
    setOk(null)
    try {
      const n = await fn()
      onSaved(n)
      setStatus(n.status)
      setOk(doneMsg)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Помилка")
    } finally {
      setBusy(false)
      setConfirmDeliver(false)
    }
  }

  const field = "w-full rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-sm text-white focus:border-amber-300/60 focus:outline-none"

  return (
    <div className="grid gap-5 border-t border-white/10 px-4 py-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
      <div className="min-w-0 space-y-3 text-sm">
        <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-white/80">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Клієнт у Discord</div>
          <div>
            {order.userName ?? "—"} · ID <span className="select-all font-mono">{order.userId}</span>
          </div>
          <div className={order.contactDmOk === false ? "text-amber-300" : "text-white/50"}>
            {order.contactDmOk === true && "Бот написав клієнту, що ти з ним зв'яжешся."}
            {order.contactDmOk === false && "Бот не зміг написати клієнту (немає спільного сервера або закриті особисті). Додай його в друзі й напиши першим."}
            {order.contactDmOk == null && "Анкети ще немає — бот напише клієнту після неї."}
          </div>
        </div>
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
        <p className="text-xs text-white/35">ID замовлення {order.id}</p>
      </div>

      <div className="min-w-0 space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`st-${order.id}`}>
            Статус (клієнт бачить його на сайті)
          </label>
          <select id={`st-${order.id}`} className={field} value={status} disabled={done} onChange={(e) => setStatus(e.target.value as CustomOrderStatus)}>
            {done && <option value={order.status}>{LABEL[order.status]}</option>}
            {MANUAL.map((s) => (
              <option key={s} value={s}>
                {LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`mc-${order.id}`}>
            Повідомлення клієнту на сайті (необов'язково)
          </label>
          <textarea id={`mc-${order.id}`} rows={2} className={field} value={msg} onChange={(e) => setMsg(e.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-white/60" htmlFor={`an-${order.id}`}>
            Нотатка (тільки для нас)
          </label>
          <textarea id={`an-${order.id}`} rows={2} className={field} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(
              () =>
                adminUpdateCustomOrder(order.id, {
                  ...(done ? {} : { status }),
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

        {!done && order.status !== "cancelled" && (
          <div className="space-y-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.06] p-3">
            <div className="text-sm font-semibold text-amber-100">Здати замовлення</div>
            <p className="text-[11px] leading-relaxed text-white/55">
              Коли права власника передані клієнту: встав ID сервера (ПКМ по серверу → «Копіювати ID»). Перевіримо, що бот на сервері і власник —
              цей клієнт, увімкнемо Premium на 90 днів і закриємо замовлення.
            </p>
            <input
              className={field + " font-mono"}
              inputMode="numeric"
              placeholder="ID сервера"
              value={guildId}
              onChange={(e) => setGuildId(e.target.value.replace(/\D/g, ""))}
            />
            {confirmDeliver ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => adminDeliverCustomOrder(order.id, guildId), "Здано: Premium увімкнено, клієнт отримав повідомлення")}
                  className="rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-[#241F45] hover:bg-amber-200 disabled:opacity-60"
                >
                  Так, здати
                </button>
                <button type="button" onClick={() => setConfirmDeliver(false)} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white/70">
                  Ні
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={guildId.length < 17}
                onClick={() => setConfirmDeliver(true)}
                className="rounded-lg border border-amber-300/50 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-300/10 disabled:opacity-40"
              >
                Здано
              </button>
            )}
          </div>
        )}
        {done && order.guildId && <p className="text-xs text-white/50">Сервер: <span className="font-mono">{order.guildId}</span></p>}

        {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        {ok && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">{ok}</p>}
      </div>
    </div>
  )
}
