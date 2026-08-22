import { useCallback, useEffect, useState } from "react"
import { Link, Outlet, useLocation } from "react-router-dom"
import {
  Activity,
  BarChart3,
  ChevronLeft,
  CreditCard,
  FileClock,
  Flag,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Server,
  ShoppingBag,
  Users,
  Wrench,
} from "lucide-react"
import { ApiError, devLock, devMe, type DevMe } from "@/lib/api"
import { cn } from "@/lib/utils"
import { DevTwoFactorGate } from "@/pages/dev/dev-2fa-gate"

type NavItem = {
  to: string
  label: string
  icon: typeof LayoutDashboard
  /** Exact match only — otherwise "/dev" would light up on every child route. */
  end?: boolean
}

/** Stage-1 navigation. Later stages fill the placeholder screens in place. */
const NAV: NavItem[] = [
  { to: "/dev", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/dev/templates", label: "Templates", icon: Wrench },
  { to: "/dev/shop", label: "Shop", icon: ShoppingBag },
  { to: "/dev/servers", label: "Servers", icon: Server },
  { to: "/dev/subscriptions", label: "Subscriptions", icon: CreditCard },
  { to: "/dev/team", label: "Team", icon: Users },
  { to: "/dev/logs", label: "Logs", icon: FileClock },
  { to: "/dev/flags", label: "Feature flags", icon: Flag },
  { to: "/dev/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/dev/audit", label: "Audit log", icon: Activity },
]

/**
 * Shell for the developer panel. Everything behind it assumes an authorised,
 * 2FA-verified session — but that is enforced server-side on every request;
 * this component only decides what to render.
 */
export function DevLayout() {
  const location = useLocation()
  const [me, setMe] = useState<DevMe | null>(null)
  const [gate, setGate] = useState<"setup" | "code" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("dev.nav.collapsed") === "1",
  )

  const load = useCallback(async () => {
    try {
      const data = await devMe()
      setMe(data)
      setGate(!data.totpEnabled ? "setup" : !data.totpVerified ? "code" : null)
      setError(null)
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Access denied"
      // The API answers with these two markers instead of a generic 403 so the
      // UI can tell "enrol an authenticator" from "type your code".
      if (msg.includes("2fa_setup_required")) setGate("setup")
      else if (msg.includes("2fa_required")) setGate("code")
      else setError(msg)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function toggleNav() {
    setCollapsed((v) => {
      localStorage.setItem("dev.nav.collapsed", v ? "0" : "1")
      return !v
    })
  }

  if (error) {
    return (
      <div className="dev-root grid min-h-screen place-items-center p-6">
        <DevStyles />
        <div className="max-w-sm rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
          <Lock className="mx-auto h-6 w-6 text-red-300" />
          <p className="mt-3 text-sm text-red-200">{error}</p>
          <Link to="/" className="mt-4 inline-block text-xs text-white/50 hover:text-white">
            ← Back to the dashboard
          </Link>
        </div>
      </div>
    )
  }

  if (gate) {
    return (
      <div className="dev-root min-h-screen">
        <DevStyles />
        <DevTwoFactorGate mode={gate} onDone={() => void load()} />
      </div>
    )
  }

  if (!me) {
    return (
      <div className="dev-root grid min-h-screen place-items-center">
        <DevStyles />
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      </div>
    )
  }

  return (
    <div className="dev-root flex min-h-screen">
      <DevStyles />
      <aside
        className={cn(
          "sticky top-0 flex h-screen shrink-0 flex-col border-r border-white/5 bg-[#0e0e18] transition-[width]",
          collapsed ? "w-[68px]" : "w-[232px]",
        )}
      >
        <div className="flex items-center gap-2 px-4 py-4">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#7c83f7]/20 text-[#7c83f7]">
            <Wrench className="h-4 w-4" />
          </span>
          {!collapsed && <span className="dev-title text-sm font-semibold text-white">Dev panel</span>}
          <button
            type="button"
            onClick={toggleNav}
            className="ml-auto grid h-7 w-7 place-items-center rounded-lg text-white/35 hover:bg-white/5 hover:text-white"
            aria-label="Toggle navigation"
          >
            <ChevronLeft className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")} />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 px-2">
          {NAV.map((item) => {
            const active = item.end
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to)
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-[#7c83f7]/15 text-white"
                    : "text-white/50 hover:bg-white/5 hover:text-white/90",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            )
          })}
        </nav>

        <div className="border-t border-white/5 p-3">
          {!collapsed && (
            <div className="mb-2">
              <p className="truncate text-xs text-white/70">{me.displayName ?? me.discordId}</p>
              <p className="dev-mono text-[10px] uppercase tracking-wider text-[#7c83f7]">{me.role}</p>
            </div>
          )}
          <button
            type="button"
            onClick={() => void devLock().then(() => void load())}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-xs text-white/45 hover:bg-white/5 hover:text-white"
            title="Lock the panel (requires the 2FA code again)"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && "Lock panel"}
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6">
        <Outlet context={me} />
      </main>
    </div>
  )
}

/**
 * Design tokens shared with the user dashboard: navy background, periwinkle
 * accent, Space Grotesk for headings, Inter for body, JetBrains Mono for ids
 * and numbers. Fonts fall back to system stacks when not installed.
 */
export function DevStyles() {
  return (
    <style>{`
      .dev-root {
        background: #0b0b14;
        color: #e7e7f0;
        font-family: Inter, ui-sans-serif, system-ui, sans-serif;
      }
      .dev-title, .dev-root h1, .dev-root h2, .dev-root h3 {
        font-family: "Space Grotesk", Inter, ui-sans-serif, system-ui, sans-serif;
        letter-spacing: -0.01em;
      }
      .dev-mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace; }
      .dev-card {
        border: 1px solid rgba(255,255,255,.08);
        background: rgba(255,255,255,.03);
        border-radius: 16px;
      }
      .dev-card:hover { border-color: rgba(124,131,247,.28); }
      @media (prefers-reduced-motion: reduce) {
        .dev-root * { transition: none !important; animation: none !important; }
      }
    `}</style>
  )
}
