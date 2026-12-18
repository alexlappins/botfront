import { useState, type ReactNode } from "react"
import { Link, useLocation } from "react-router-dom"
import {
  Activity,
  BarChart3,
  CreditCard,
  FileClock,
  Flag,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  Lock,
  LogOut,
  Menu,
  Server,
  ShoppingBag,
  Users,
  X,
  Wand2,
} from "lucide-react"
import { useAuth } from "@/contexts/auth-context"
import { LOGOUT_URL } from "@/lib/api"
import { useAdminBrand } from "@/lib/use-admin-brand"
import { cn } from "@/lib/utils"

type NavItem = {
  to: string
  label: string
  icon: typeof LayoutDashboard
  /** Exact match only — "/dev" must not light up on every child route. */
  end?: boolean
  /** Lives behind the 2FA gate of the developer panel. */
  locked?: boolean
  /** Extra path prefixes that belong to this item. */
  also?: string[]
}

/**
 * One navigation for the whole admin area. Catalogue / subscriptions / sales
 * are the long-standing admin pages; the rest lives in the developer panel
 * (/dev, behind 2FA) — a small lock marks those.
 */
const GROUPS: { title: string | null; items: NavItem[] }[] = [
  {
    title: null,
    items: [{ to: "/dev", label: "Огляд", icon: LayoutDashboard, end: true, locked: true }],
  },
  {
    title: "Каталог",
    items: [
      { to: "/server-templates", label: "Шаблони серверів", icon: LayoutTemplate },
      { to: "/admin/store", label: "Магазин", icon: ShoppingBag },
      { to: "/admin/template-access", label: "Доступи", icon: KeyRound },
      { to: "/admin/custom-orders", label: "На замовлення", icon: Wand2 },
    ],
  },
  {
    title: "Клієнти",
    items: [
      { to: "/dev/servers", label: "Сервери", icon: Server, locked: true },
      { to: "/admin/subscriptions", label: "Підписки", icon: CreditCard },
    ],
  },
  {
    title: "Дані й система",
    items: [
      { to: "/admin/sales", label: "Продажі", icon: BarChart3 },
      { to: "/dev/logs", label: "Логи й помилки", icon: FileClock, locked: true },
      { to: "/dev/flags", label: "Перемикачі функцій", icon: Flag, locked: true },
      { to: "/dev/audit", label: "Журнал дій", icon: Activity, locked: true },
      { to: "/dev/team", label: "Команда", icon: Users, locked: true },
    ],
  },
]

export function AdminSidebar({
  open,
  onClose,
  devUser,
  onLock,
}: {
  open: boolean
  onClose: () => void
  /** Set inside the developer panel: shows the dev role and the lock button. */
  devUser?: { name: string; role: string }
  onLock?: () => void
}) {
  const { pathname } = useLocation()
  const { user } = useAuth()
  const name = devUser?.name ?? user?.username ?? "Admin"

  return (
    <aside className={cn("lvl-admin-side", open && "open")} aria-label="Розділи адмінки">
      <Link to="/server-templates" className="lvl-admin-brand" onClick={onClose}>
        <img src="/brand/star-up.svg" alt="" />
        <span>
          <span className="lvl-admin-brand-name">
            Level <b>UP</b>
          </span>
          <br />
          <span className="lvl-admin-eyebrow">Адмінка</span>
        </span>
      </Link>

      {GROUPS.map((g, gi) => (
        <div className="lvl-admin-group" key={gi}>
          {g.title && <span className="lvl-admin-eyebrow">{g.title}</span>}
          {g.items.map((item) => {
            const active = item.end
              ? pathname === item.to
              : pathname === item.to || pathname.startsWith(`${item.to}/`)
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={cn("lvl-admin-link", active && "on")}
                aria-current={active ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{item.label}</span>
                {item.locked && !devUser && (
                  <Lock className="lvl-admin-lock" aria-label="потрібен код 2FA" />
                )}
              </Link>
            )
          })}
        </div>
      ))}

      <div className="lvl-admin-user">
        <div className="flex items-center gap-2.5">
          <span className="lvl-admin-avatar">{name.slice(0, 1).toUpperCase()}</span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-[#FFF6E6]">{name}</span>
            <span className="block truncate text-xs text-[#B9AEE8]">
              {devUser ? `${devUser.role} · 2FA` : "адміністратор"}
            </span>
          </span>
        </div>
        {onLock && (
          <button type="button" className="lvl-admin-ghost" onClick={onLock}>
            <Lock className="h-4 w-4" aria-hidden="true" />
            Заблокувати панель
          </button>
        )}
        <Link to="/dashboard" className="lvl-admin-ghost" onClick={onClose}>
          <Server className="h-4 w-4" aria-hidden="true" />
          Панель власника
        </Link>
        <a href={LOGOUT_URL} className="lvl-admin-ghost">
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Вийти
        </a>
      </div>
    </aside>
  )
}

/** Mobile top bar with the burger; hidden on desktop by CSS. */
export function AdminTopbar({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="lvl-admin-topbar">
      <Link to="/server-templates" className="lvl-admin-brand">
        <img src="/brand/star-up.svg" alt="" />
        <span className="lvl-admin-brand-name">
          Level <b>UP</b>
        </span>
      </Link>
      <button
        type="button"
        onClick={onToggle}
        aria-label={open ? "Закрити меню" : "Відкрити меню"}
        className="grid h-11 w-11 place-items-center rounded-xl border border-white/20 text-[#FFF6E6]"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
    </div>
  )
}

/** Shell for the classic admin pages (templates, store, access, …). */
export function AdminShell({ children }: { children: ReactNode }) {
  useAdminBrand()
  const [open, setOpen] = useState(false)
  return (
    <div className="lvl-admin-shell">
      <AdminTopbar open={open} onToggle={() => setOpen((v) => !v)} />
      <AdminSidebar open={open} onClose={() => setOpen(false)} />
      <div className="lvl-admin-content">{children}</div>
    </div>
  )
}
