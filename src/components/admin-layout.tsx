import { useEffect, useState, type ComponentType, type ReactNode } from "react"
import { Link, NavLink, Outlet, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  Bot,
  Cake,
  CalendarRange,
  ChartNoAxesColumn,
  ChevronDown,
  Crown,
  HandHeart,
  Target,
  Loader2,
  LogOut,
  Menu,
  MessageSquareText,
  ShoppingBag,
  ScrollText,
  Shield,
  ShieldCheck,
  Gavel,
  Ticket,
  Gift,
  SquareSlash,
  Radio,
  LayoutDashboard,
  Server,
  Smile,
  Sparkles,
  Store,
  TrendingUp,
  Twitch,
  Youtube,
  MonitorPlay,
  X, BookOpen,
  Wand2,
} from "lucide-react"
import { LOGOUT_URL, getBotPermissions, type BotPermissionsInfo, createPremiumPortal, getGuildNotices, type DeliveryIssue } from "@/lib/api"
import { ActiveGuildProvider, useActiveGuild } from "@/contexts/active-guild-context"
import { PremiumProvider, usePremium } from "@/contexts/premium-context"
import { ModuleStatusProvider, useModuleStatus, type ModuleKey } from "@/contexts/module-status-context"
import { PremiumBadge, PremiumModalProvider } from "@/components/premium"
import { useAuth } from "@/contexts/auth-context"
import { LanguageSwitcher } from "@/components/language-switcher"
import { TikTokIcon } from "@/components/tiktok-icon"
import { useAdminBrand } from "@/lib/use-admin-brand"
import { cn } from "@/lib/utils"

type NavItem = {
  to: string
  /** i18n leaf under `nav.*` — resolved at render time so language switching
   *  doesn't need a re-import. Icons stay static. */
  labelKey: string
  icon: ComponentType<{ className?: string }>
  end?: boolean
  /** Premium-only module: shows a crown while the active server is on Free. */
  premium?: boolean
}

/** Sidebar groups: dashboard first, modules by purpose, the shop last. */
const NAV_GROUPS: { labelKey: string | null; items: NavItem[] }[] = [
  { labelKey: null, items: [{ to: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard }] },
  {
    labelKey: "nav.groupCommunity",
    items: [
      { to: "/welcome", labelKey: "nav.welcome", icon: HandHeart },
      { to: "/reaction-roles", labelKey: "nav.reactionRoles", icon: Smile },
      { to: "/server-messages", labelKey: "nav.serverMessages", icon: MessageSquareText },
      { to: "/tickets", labelKey: "nav.tickets", icon: Ticket },
      { to: "/giveaways", labelKey: "nav.giveaways", icon: Gift },
      { to: "/polls", labelKey: "nav.polls", icon: ChartNoAxesColumn },
      { to: "/birthdays", labelKey: "nav.birthdays", icon: Cake },
      { to: "/custom-commands", labelKey: "nav.customCommands", icon: SquareSlash },
    ],
  },
  {
    labelKey: "nav.groupActivity",
    items: [
      { to: "/leveling", labelKey: "nav.leveling", icon: TrendingUp },
      { to: "/recap", labelKey: "nav.recap", icon: CalendarRange },
      { to: "/goals", labelKey: "nav.goals", icon: Target, premium: true },
    ],
  },
  {
    labelKey: "nav.groupStream",
    items: [
      { to: "/twitch", labelKey: "nav.twitch", icon: Twitch },
      { to: "/tiktok", labelKey: "nav.tiktok", icon: TikTokIcon },
      { to: "/youtube", labelKey: "nav.youtube", icon: Youtube },
      { to: "/kick", labelKey: "nav.kick", icon: MonitorPlay },
      { to: "/stream-shield", labelKey: "nav.streamShield", icon: Radio, premium: true },
    ],
  },
  {
    labelKey: "nav.groupGuard",
    items: [
      { to: "/moderation", labelKey: "nav.moderation", icon: Gavel },
      { to: "/security", labelKey: "nav.security", icon: ShieldCheck },
      { to: "/server-logs", labelKey: "nav.serverLogs", icon: ScrollText },
    ],
  },
  { labelKey: "nav.groupBot", items: [{ to: "/personalization", labelKey: "nav.personalization", icon: Bot, premium: true }] },
]
const NAV_SHOP: NavItem[] = [
  { to: "/store", labelKey: "nav.store", icon: Store },
  { to: "/my-purchases", labelKey: "nav.purchases", icon: ShoppingBag },
  { to: "/custom-orders", labelKey: "nav.customOrders", icon: Wand2 },
]

export function AdminLayout({ children }: { children?: ReactNode }) {
  return (
    <ActiveGuildProvider>
      <PremiumProvider>
        <PremiumModalProvider>
          <ModuleStatusProvider>
            <AdminLayoutInner>{children}</AdminLayoutInner>
          </ModuleStatusProvider>
        </PremiumModalProvider>
      </PremiumProvider>
    </ActiveGuildProvider>
  )
}

function AdminLayoutInner({ children }: { children?: ReactNode }) {
  // Layout strategy:
  // - `.lc-shell` is a full-height column that never scrolls as a whole:
  //   brand header on top, then the sidebar block and the page side by side.
  // - Desktop (lg+): the sidebar is its own rounded block, 258px wide.
  // - Mobile: the sidebar becomes an off-canvas drawer toggled from the header
  //   burger; a backdrop closes it, as does tapping any nav link.
  // - The page scrolls inside `<main>`; every page except the dashboard sits
  //   in a block of its own (`.lc-stage`).
  const [navOpen, setNavOpen] = useState(false)
  const { pathname } = useLocation()
  useAdminBrand()
  useEffect(() => {
    document.body.classList.add("lvl-cust")
    return () => document.body.classList.remove("lvl-cust")
  }, [])
  return (
    <div className="lc-shell">
      <TopBar onMenu={() => setNavOpen(true)} />
      <div className="lc-body">
        {navOpen && <button type="button" aria-label="Close menu" onClick={() => setNavOpen(false)} className="lc-scrim" />}
        <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
        <main className={cn("lc-main", pathname !== "/dashboard" && "lc-stage")}>
          <PaymentBanner />
          <BotPermsBanner />
          <DeliveryBanner />
          {pathname !== "/pricing" && <GiftBanner />}
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  )
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Server selector on top, grouped modules in the middle (the block scrolls
  // if the window is short), shop links and the premium block at the bottom.
  const { t } = useTranslation()
  const { premium } = usePremium()
  const { status } = useModuleStatus()
  const { user } = useAuth()
  const link = (item: NavItem) => {
    const locked = item.premium && !premium
    const state = status[item.to.slice(1) as ModuleKey]
    return (
    <NavLink key={item.to} to={item.to} end={item.end} onClick={onClose} className={({ isActive }) => cn("lc-link", isActive && "on")}>
      <item.icon />
      <span>{t(item.labelKey)}</span>
      {locked ? (
        <span className="lc-crown" title={t("premium.badgePremium")} aria-label={t("premium.badgePremium")}>
          <Crown />
        </span>
      ) : (
        state !== undefined && (
          <span
            className={cn("lc-dot", state && "on")}
            title={t(state ? "common.switchOn" : "common.switchOff")}
            aria-label={t(state ? "common.switchOn" : "common.switchOff")}
          />
        )
      )}
    </NavLink>
    )
  }
  return (
    <aside className={cn("lc-side", open && "open")}>
      <div className="flex items-center justify-between lg:hidden">
        <p className="lc-eyebrow">{t("nav.myServers")}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ServerSelector />
      <nav className="flex flex-col gap-2">
        {NAV_GROUPS.map((g, i) => (
          <div key={i} className="lc-group">
            {g.labelKey && <p className="lc-eyebrow">{t(g.labelKey)}</p>}
            {g.items.map(link)}
          </div>
        ))}
        <div className="lc-group lc-div">
          <p className="lc-eyebrow">{t("nav.groupShop")}</p>
          {NAV_SHOP.map(link)}
        </div>
        <div className="lc-group lc-div">
          <a href="/docs" target="_blank" rel="noopener" className="lc-link" onClick={onClose}>
            <BookOpen />
            <span>{t("nav.help")}</span>
          </a>
        </div>
        {/* Bot admins only: the way back to the bot's admin panel. */}
        {user?.role === "admin" && (
          <div className="lc-group lc-div">
            <Link to="/server-templates" className="lc-link lc-back" onClick={onClose}>
              <Shield />
              <span>{t("nav.backToAdmin")}</span>
            </Link>
          </div>
        )}
      </nav>
      <SidebarPremiumBlock />
    </aside>
  )
}

/** Bottom sidebar CTA: upgrade link for free guilds, plan status for premium ones. */
function SidebarPremiumBlock() {
  const { t } = useTranslation()
  const { premium } = usePremium()
  return (
    <div className="lc-upsell">
      <p>Level UP Premium</p>
      <Link to="/pricing" className="lc-btn">
        <Sparkles />
        {premium ? t("premium.badgePremium") : t("premium.sidebarCta")}
      </Link>
    </div>
  )
}

/**
 * Build a Discord CDN icon URL for a guild from its hash.
 * Returns null if the guild has no custom icon (caller falls back to the default avatar tile).
 */
function discordGuildIconUrl(guildId: string, iconHash: string | null): string | null {
  if (!iconHash) return null
  const ext = iconHash.startsWith("a_") ? "gif" : "png"
  return `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.${ext}?size=64`
}

/** Avatar tile for a guild — real Discord icon if available, otherwise initials on gradient. */
function GuildAvatar({
  guild,
  size,
}: {
  guild: { id: string; name: string; icon: string | null } | null | undefined
  size: number
}) {
  const url = guild ? discordGuildIconUrl(guild.id, guild.icon) : null
  const initial = guild?.name?.[0]?.toUpperCase() ?? "?"
  const fontSize = Math.max(10, Math.round(size / 2.6))
  if (url) {
    return (
      <img
        src={url}
        alt={guild?.name ?? ""}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <div
      className="rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 grid place-items-center text-white font-semibold shrink-0"
      style={{ width: size, height: size, fontSize }}
    >
      {initial}
    </div>
  )
}

function ServerSelector() {
  const { t } = useTranslation()
  const { guilds, activeGuild, activeGuildId, setActiveGuildId, loading } = useActiveGuild()
  const [open, setOpen] = useState(false)

  if (loading && guilds.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3">
        <Loader2 className="h-4 w-4 animate-spin text-white/40" />
        <span className="text-sm text-white/50">{t("guildSelector.loading")}</span>
      </div>
    )
  }

  if (guilds.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 py-3 text-xs text-white/50 leading-tight">
        {t("guildSelector.noServers")}
        <br />
        {t("guildSelector.noServersHint")}
      </div>
    )
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left hover:bg-white/[0.06] transition-colors"
      >
        {activeGuild ? (
          <GuildAvatar guild={activeGuild} size={36} />
        ) : (
          <div className="w-9 h-9 rounded-full bg-white/[0.06] grid place-items-center text-white/50">
            <Server className="h-4 w-4" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">
            {activeGuild?.name ?? t("guildSelector.noneSelected")}
          </p>
          <p className="text-[11px] text-emerald-400 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            {t("guildSelector.active")}
          </p>
        </div>
        <ChevronDown className={cn("h-4 w-4 text-white/40 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close"
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute z-50 left-0 right-0 mt-2 rounded-xl border border-white/10 bg-[#15151f] shadow-2xl py-1 max-h-72 overflow-y-auto">
            {guilds.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  setActiveGuildId(g.id)
                  setOpen(false)
                }}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/5",
                  g.id === activeGuildId && "bg-white/[0.04]",
                )}
              >
                <GuildAvatar guild={g} size={28} />
                <span className="text-sm text-white/85 truncate">{g.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * "The bot is missing permissions" — servers that added the bot from the Discord App Directory
 * before 22.12.2026 got a smaller permission set. One click re-authorizes the bot on this server only;
 * the bot stays and Discord just updates its role. Rechecks when the owner comes back to the tab.
 */
function BotPermsBanner() {
  const { t } = useTranslation()
  const { activeGuildId } = useActiveGuild()
  const [state, setState] = useState<{ guildId: string; info: BotPermissionsInfo } | null>(null)
  useEffect(() => {
    if (!activeGuildId) return
    let alive = true
    const load = () =>
      getBotPermissions(activeGuildId)
        .then((r) => {
          if (alive) setState({ guildId: activeGuildId, info: r })
        })
        .catch(() => null)
    void load()
    const onFocus = () => void load()
    window.addEventListener("focus", onFocus)
    return () => {
      alive = false
      window.removeEventListener("focus", onFocus)
    }
  }, [activeGuildId])
  // Ignore a result that belongs to the previously selected server.
  const info = state && state.guildId === activeGuildId ? state.info : null
  if (!info?.onServer || !info.missing.length) return null
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-rose-300/30 bg-rose-400/[0.07] px-4 py-2.5 text-sm text-rose-100/90">
      <span className="min-w-0 flex-1">{t("botPerms.banner")}</span>
      <a
        href={info.reauthUrl}
        target="_blank"
        rel="noreferrer"
        className="rounded-lg bg-rose-300/90 px-3 py-1 text-xs font-semibold text-black hover:bg-rose-200"
      >
        {t("botPerms.fix")}
      </a>
    </div>
  )
}

/** The renewal charge failed: say it here, before Premium stops. */
function PaymentBanner() {
  const { t } = useTranslation()
  const { paymentFailed, until } = usePremium()
  const { activeGuildId } = useActiveGuild()
  const [busy, setBusy] = useState(false)
  if (!paymentFailed || !activeGuildId) return null
  const fix = () => {
    setBusy(true)
    createPremiumPortal(activeGuildId)
      .then(({ url }) => {
        window.location.href = url
      })
      .catch(() => setBusy(false))
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-rose-300/30 bg-rose-400/[0.07] px-4 py-2.5 text-sm text-rose-100/90">
      <span className="min-w-0 flex-1">{t("premium.payFailed", { date: until ? new Date(until).toLocaleDateString() : "" })}</span>
      <button type="button" disabled={busy} onClick={fix} className="rounded-lg bg-rose-300/90 px-3 py-1 text-xs font-semibold text-black hover:bg-rose-200 disabled:opacity-60">
        {t("premium.payFix")}
      </button>
    </div>
  )
}

/** Messages that did not arrive because a channel does not let the bot write. */
function DeliveryBanner() {
  const { t } = useTranslation()
  const { activeGuildId } = useActiveGuild()
  const [state, setState] = useState<{ guildId: string; issues: DeliveryIssue[] } | null>(null)
  useEffect(() => {
    if (!activeGuildId) return
    let alive = true
    getGuildNotices(activeGuildId)
      .then((r) => alive && setState({ guildId: activeGuildId, issues: r.issues ?? [] }))
      .catch(() => null)
    return () => {
      alive = false
    }
  }, [activeGuildId])
  const issues = state && state.guildId === activeGuildId ? state.issues : []
  if (!issues.length) return null
  return (
    <div className="mb-4 rounded-xl border border-amber-300/30 bg-amber-300/[0.07] px-4 py-2.5 text-sm text-amber-100/90">
      <p className="font-semibold">{t("delivery.title")}</p>
      <ul className="mt-1 space-y-0.5">
        {issues.slice(0, 5).map((i) => (
          <li key={i.kind + i.channelName}>
            <Link to={i.path} className="underline decoration-amber-200/40 underline-offset-2 hover:decoration-amber-200">
              {t(`delivery.kind.${i.kind}`)}
            </Link>{" "}
            → #{i.channelName}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-amber-100/70">{t("delivery.fix")}</p>
    </div>
  )
}

/** "Premium gift: N days left" — the reminder that needs no DM (Free/Premium plan, 22.12.2026). */
function GiftBanner() {
  const { t } = useTranslation()
  const { trial, trialDaysLeft } = usePremium()
  if (!trial || !trialDaysLeft) return null
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] px-4 py-2.5 text-sm text-amber-100/90">
      <span className="min-w-0 flex-1">{t("premium.giftBanner", { count: trialDaysLeft })}</span>
      <Link to="/pricing" className="rounded-lg bg-amber-300/90 px-3 py-1 text-xs font-semibold text-black hover:bg-amber-200">
        {t("premium.giftKeep")}
      </Link>
    </div>
  )
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { user } = useAuth()
  const { t } = useTranslation()
  const { premium } = usePremium()
  // Header keeps only the brand, the plan, the language and the account —
  // everything else lives in the sidebar.
  return (
    <header className="lc-hdr">
      {/* Mobile burger — opens the sidebar drawer. */}
      <button type="button" onClick={onMenu} aria-label="Open menu" className="lc-burger">
        <Menu className="h-5 w-5" />
      </button>
      <Link to="/dashboard" className="lc-logo" aria-label="Level UP">
        <img src="/brand/star-up.svg" alt="" />
        <span>
          Level <b>UP</b>
        </span>
      </Link>
      {/* Plan of the active server (TZ §1.3): status chip on Premium, upgrade button on Free. */}
      {premium ? (
        <PremiumBadge />
      ) : (
        <Link to="/pricing" className="lc-btn">
          <Crown />
          <span>{t("premium.badgePremium")}</span>
        </Link>
      )}
      <LanguageSwitcher />
      {user?.role === "admin" && (
        <Link to="/server-templates" className="lc-adm" title={t("nav.adminPanel")}>
          <Shield className="h-4 w-4" />
          <span>{t("nav.adminPanel")}</span>
        </Link>
      )}
      <div className="lc-user">
        <span className="lc-ava">{user?.username?.[0]?.toUpperCase() ?? "U"}</span>
        <span className="lc-name">{user?.username ?? "User"}</span>
        <a href={LOGOUT_URL} title="Sign out" aria-label="Sign out" className="lc-out">
          <LogOut className="h-4 w-4" />
        </a>
      </div>
    </header>
  )
}
