import { useCallback, useEffect, useState } from "react"
import { Link, Outlet } from "react-router-dom"
import { Loader2, Lock } from "lucide-react"
import { ApiError, devLock, devMe, type DevMe } from "@/lib/api"
import { AdminSidebar, AdminTopbar } from "@/components/admin-shell"
import { useAdminBrand } from "@/lib/use-admin-brand"
import { DevTwoFactorGate } from "@/pages/dev/dev-2fa-gate"

/**
 * Shell for the developer panel. Everything behind it assumes an authorised,
 * 2FA-verified session — but that is enforced server-side on every request;
 * this component only decides what to render.
 */
export function DevLayout() {
  const [me, setMe] = useState<DevMe | null>(null)
  const [gate, setGate] = useState<"setup" | "code" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [navOpen, setNavOpen] = useState(false)
  useAdminBrand()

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
    <div className="dev-root lvl-admin-shell">
      <DevStyles />
      <AdminTopbar open={navOpen} onToggle={() => setNavOpen((v) => !v)} />
      <AdminSidebar
        open={navOpen}
        onClose={() => setNavOpen(false)}
        devUser={{ name: me.displayName ?? me.discordId, role: me.role }}
        onLock={() => void devLock().then(() => void load())}
      />
      <main className="lvl-admin-content px-4 py-6 sm:px-8">
        <Outlet context={me} />
      </main>
    </div>
  )
}

/**
 * Developer-panel typography on top of the brand theme (admin-brand.css):
 * Fredoka headings, Poppins body, JetBrains Mono for ids and numbers.
 */
export function DevStyles() {
  return (
    <style>{`
      .dev-root {
        color: #FFF6E6;
        font-family: 'Poppins', 'Montserrat', ui-sans-serif, system-ui, sans-serif;
      }
      .dev-title, .dev-root h1, .dev-root h2, .dev-root h3 {
        font-family: 'Fredoka', 'Nunito', ui-sans-serif, system-ui, sans-serif;
        letter-spacing: 0;
      }
      /* Page titles match the classic admin pages (admin-brand.css .lvl-admin-pagehead). */
      .dev-root main h1.dev-title { font-size: clamp(28px, 3.2vw, 40px); font-weight: 700; line-height: 1.1; color: #FFF6E6; }
      .dev-mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace; }
      .dev-card {
        border: 1px solid rgba(255,255,255,.12);
        background: linear-gradient(160deg, rgba(255,255,255,.09), rgba(255,255,255,.025));
        border-radius: 22px;
      }
      .dev-card:hover { border-color: rgba(255,218,120,.45); }
      /* The panel was drawn for a near-black background; its faintest
         white tints fall under AA contrast on brand purple. */
      .dev-root [class*="text-white/25"], .dev-root [class*="text-white/30"],
      .dev-root [class*="text-white/35"], .dev-root [class*="text-white/40"],
      .dev-root [class*="text-white/45"] { color: #B9AEE8; }
      .dev-root [class*="text-white/50"], .dev-root [class*="text-white/55"],
      .dev-root [class*="text-white/60"] { color: #D3C9F7; }
      /* Drawers / modals re-use .dev-root for type; they need their own surface. */
      .dev-root .dev-root { background: #231D5C; }
      @media (prefers-reduced-motion: reduce) {
        .dev-root * { transition: none !important; animation: none !important; }
      }
    `}</style>
  )
}
