import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom"
import { lazy, Suspense, type ReactElement } from "react"
import { AuthProvider } from "@/contexts/auth-context"
import { useAuth } from "@/contexts/auth-context"
import { LandingPage } from "@/pages/landing-page"
import { PublicShopPage } from "@/pages/public-shop-page"
import { PublicProductPage } from "@/pages/public-product-page"
import { PurchaseInstallPage } from "@/pages/purchase-install-page"
const DocsHomePage = lazy(() => import("@/pages/docs/docs-home-page"))
const DocsArticlePage = lazy(() => import("@/pages/docs/docs-article-page"))
const docsFallback = <div style={{ minHeight: "100vh", background: "#1C1846" }} />
import { PrivacyPage, RefundPage, TermsPage } from "@/pages/legal-pages"
import { LoginPage } from "@/pages/login-page"
import { GuildPage } from "@/pages/guild-page"
import { GuildLayout } from "@/components/guild-layout"
import { GuildOverviewPage } from "@/pages/guild/overview-page"
import { GuildTemplatesPage } from "@/pages/guild/templates-page"
import { GuildLogsPage } from "@/pages/guild/logs-page"
import { GuildInstallTemplatePage } from "@/pages/guild/install-template-page"
import { GuildServerMessagesPage } from "@/pages/guild/server-messages-page"
import { GuildAutoRolesPage } from "@/pages/guild/auto-roles-page"
import { WelcomePage } from "@/pages/guild/welcome-page"
import { GoalsPage } from "@/pages/guild/goals-page"
import { LevelingPage } from "@/pages/guild/leveling-page"
import { TwitchPage } from "@/pages/guild/twitch-page"
import { TikTokPage } from "@/pages/guild/tiktok-page"
import { RecapPage } from "@/pages/guild/recap-page"
import { PollsPage } from "@/pages/guild/polls-page"
import { BirthdaysPage } from "@/pages/guild/birthdays-page"
import { KickPage } from "@/pages/guild/kick-page"
import { YouTubePage } from "@/pages/guild/youtube-page"
import { TikTokConnectPage } from "@/pages/tiktok-connect-page"
import { ServerTemplatesListPage } from "@/pages/server-templates-list-page"
import { ServerTemplateEditorPage } from "@/pages/server-template-editor-page"
import { StorePage } from "@/pages/store-page"
import { StoreProductPage } from "@/pages/store-product-page"
import { MyPurchasesPage } from "@/pages/my-purchases-page"
import { InstallWizardPage } from "@/pages/install-wizard-page"
import { AdminStorePage } from "@/pages/admin-store-page"
import { AdminTemplateAccessPage } from "@/pages/admin-template-access-page"
import { AdminSubscriptionsPage } from "@/pages/admin-subscriptions-page"
import { AdminSalesPage } from "@/pages/admin-sales-page"
import { DevLayout } from "@/pages/dev/dev-layout"
import { DevAuditPage } from "@/pages/dev/dev-audit-page"
import { DevTeamPage } from "@/pages/dev/dev-team-page"
import { DevPlaceholder } from "@/pages/dev/dev-placeholder"
import { DevDashboardPage } from "@/pages/dev/dev-dashboard-page"
import { DevServersPage } from "@/pages/dev/dev-servers-page"
import { DevSubscriptionsPage } from "@/pages/dev/dev-subscriptions-page"
import { DevTemplatesPage } from "@/pages/dev/dev-templates-page"
import { DevShopPage } from "@/pages/dev/dev-shop-page"
import { DevSourcesPage } from "@/pages/dev/dev-sources-page"
import { DevLogsPage } from "@/pages/dev/dev-logs-page"
import { DevTemplateEditorPage } from "@/pages/dev/dev-template-editor"
import { AdminLayout } from "@/components/admin-layout"
import { PublicShell } from "@/components/public-shell"
import { AdminShell } from "@/components/admin-shell"
import { ServerLogsPage } from "@/pages/server-logs-page"
import { PersonalizationPage } from "@/pages/guild/personalization-page"
import { SecurityPage } from "@/pages/guild/security-page"
import { ModerationPage } from "@/pages/guild/moderation-page"
import { StreamShieldPage } from "@/pages/guild/stream-shield-page"
import { TicketsPage } from "@/pages/guild/tickets-page"
import { GiveawaysPage } from "@/pages/guild/giveaways-page"
import { CustomCommandsPage } from "@/pages/guild/custom-commands-page"
import { TranscriptPage } from "@/pages/transcript-page"
import { DashboardOverviewPage } from "@/pages/guild/dashboard-overview-page"
import { PremiumSuccessPage, PricingPage } from "@/pages/pricing-page"
import { CustomServerPage } from "@/pages/custom-server-page"
import { CustomOrderPage, CustomOrdersPage } from "@/pages/custom-orders-page"
import { AdminCustomOrdersPage } from "@/pages/admin-custom-orders-page"

/** Classic admin page: admin-only + the shared brand sidebar. */
function AdminRoute({ children }: { children: ReactElement }) {
  return (
    <RequireRole role="admin">
      <AdminShell>{children}</AdminShell>
    </RequireRole>
  )
}

/**
 * Role guard. On mismatch we send the user to `/` (the landing), where the
 * "Open dashboard" CTA in the public nav routes them back to their real home.
 * That's deliberate: it works for guests, customers, admins all the same.
 */
function RequireRole({ role, children }: { role: ("admin" | "customer")[] | "admin" | "customer"; children: ReactElement }) {
  const { user, loading } = useAuth()
  const { pathname, search } = useLocation()
  if (loading) return null
  // Keep the page they came for (links from the bot's messages, install pages).
  if (!user) return <Navigate to={`/login?returnTo=${encodeURIComponent(pathname + search)}`} replace />
  const allowed = Array.isArray(role) ? role : [role]
  if (!user.role || !allowed.includes(user.role)) return <Navigate to="/" replace />
  return children
}

/** /pricing is public: guests read the plans first, signed-in owners get it inside the panel. */
function PricingRoute() {
  const { user, loading } = useAuth()
  if (loading) return null
  if (user)
    return (
      <RequireRole role={["customer", "admin"]}>
        <AdminLayout>
          <PricingPage />
        </AdminLayout>
      </RequireRole>
    )
  return (
    <PublicShell>
      <div className="public-wrap" style={{ paddingTop: 72, paddingBottom: 72 }}>
        <PricingPage guest />
      </div>
    </PublicShell>
  )
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public surface — no login required. Lives outside the AdminLayout
              so guests don't trigger /api/auth/me, the active-guild context,
              or any other dashboard-shaped infrastructure. */}
          <Route path="/" element={<LandingPage />} />
          {/* Shop (TZ-1): real catalog + product pages, no login required. */}
          <Route path="/shop" element={<PublicShopPage />} />
          <Route path="/shop/:id" element={<PublicProductPage />} />
          {/* Legal documents (TZ §11). */}
          <Route path="/docs" element={<Suspense fallback={docsFallback}><DocsHomePage /></Suspense>} />
          <Route path="/docs/:slug" element={<Suspense fallback={docsFallback}><DocsArticlePage /></Suspense>} />
          <Route path="/t/:token" element={<TranscriptPage />} />
          <Route path="/connect/tiktok/:token" element={<TikTokConnectPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/refund" element={<RefundPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/custom-server" element={<CustomServerPage />} />
          <Route path="/pricing" element={<PricingRoute />} />

          <Route
            path="/server-templates"
            element={
              <AdminRoute>
                <ServerTemplatesListPage />
              </AdminRoute>
            }
          />
          <Route
            path="/server-templates/:id"
            element={
              <AdminRoute>
                <ServerTemplateEditorPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/store"
            element={
              <AdminRoute>
                <AdminStorePage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/template-access"
            element={
              <AdminRoute>
                <AdminTemplateAccessPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/custom-orders"
            element={
              <AdminRoute>
                <AdminCustomOrdersPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/sales"
            element={
              <AdminRoute>
                <AdminSalesPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/subscriptions"
            element={
              <AdminRoute>
                <AdminSubscriptionsPage />
              </AdminRoute>
            }
          />

          {/* Developer panel (ТЗ «Новая админ-панель»). Access is enforced
              server-side on every /api/dev request: DB whitelist + role + 2FA.
              The route guard here only avoids rendering the shell for guests. */}
          <Route path="/dev" element={<DevLayout />}>
            <Route index element={<DevDashboardPage />} />
            <Route path="templates" element={<DevTemplatesPage />} />
            <Route path="templates/:id" element={<DevTemplateEditorPage />} />
            <Route path="shop" element={<DevShopPage />} />
            <Route path="servers" element={<DevServersPage />} />
            <Route path="subscriptions" element={<DevSubscriptionsPage />} />
            <Route path="team" element={<DevTeamPage />} />
            <Route path="logs" element={<DevLogsPage />} />
            <Route
              path="flags"
              element={
                <DevPlaceholder
                  title="Перемикачі функцій"
                  stage="stage 7"
                  summary="Поступове ввімкнення функцій, аварійне вимкнення модуля, режим обслуговування, оголошення."
                />
              }
            />
            <Route path="analytics" element={<DevSourcesPage />} />
            <Route path="audit" element={<DevAuditPage />} />
          </Route>

          {/* Customer pages — shared AdminLayout (sidebar + active server).
              Admins are server owners too, so they get the owner panel as well
              (the API already allows it); they switch back via the header link. */}
          <Route
            element={
              <RequireRole role={["customer", "admin"]}>
                <AdminLayout />
              </RequireRole>
            }
          >
            <Route path="/store" element={<StorePage />} />
            <Route path="/store/:id" element={<StoreProductPage />} />
            <Route path="/dashboard" element={<DashboardOverviewPage />} />
            <Route path="/my-purchases" element={<MyPurchasesPage />} />
            <Route path="/custom-orders" element={<CustomOrdersPage />} />
            <Route path="/custom-orders/:id" element={<CustomOrderPage />} />
            {/* Stripe success_url lands here (TZ-1 §4.4). */}
            <Route path="/purchases" element={<MyPurchasesPage />} />
            <Route path="/server-messages" element={<GuildServerMessagesPage />} />
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/leveling" element={<LevelingPage />} />
            <Route path="/twitch" element={<TwitchPage />} />
            <Route path="/tiktok" element={<TikTokPage />} />
            <Route path="/youtube" element={<YouTubePage />} />
            <Route path="/recap" element={<RecapPage />} />
            <Route path="/polls" element={<PollsPage />} />
            <Route path="/birthdays" element={<BirthdaysPage />} />
            <Route path="/kick" element={<KickPage />} />
            <Route path="/reaction-roles" element={<GuildAutoRolesPage />} />
            <Route path="/server-logs" element={<ServerLogsPage />} />
            <Route path="/moderation" element={<ModerationPage />} />
            <Route path="/stream-shield" element={<StreamShieldPage />} />
            <Route path="/tickets" element={<TicketsPage />} />
            <Route path="/giveaways" element={<GiveawaysPage />} />
            <Route path="/custom-commands" element={<CustomCommandsPage />} />
            <Route path="/security" element={<SecurityPage />} />
            <Route path="/personalization" element={<PersonalizationPage />} />
            <Route path="/premium/success" element={<PremiumSuccessPage />} />
          </Route>

          {/* Purchased-server install flow (TZ-2): /install/[purchase_id]. */}
          <Route
            path="/install/:purchaseId"
            element={
              <RequireRole role={["customer", "admin"]}>
                <PurchaseInstallPage />
              </RequireRole>
            }
          />
          {/* Standalone TEMPLATE install wizard (no admin shell). Admins run it
              to set templates up on test servers (TZ §14). */}
          <Route
            path="/install-template/:templateId"
            element={
              <RequireRole role={["customer", "admin"]}>
                <InstallWizardPage />
              </RequireRole>
            }
          />

          {/* Legacy /guild/:guildId pages — kept for now, will be migrated in next iteration */}
          <Route
            path="/guild/:guildId"
            element={
              <RequireRole role="customer">
                <GuildPage />
              </RequireRole>
            }
          >
            <Route element={<GuildLayout />}>
              <Route index element={<GuildOverviewPage />} />
              <Route path="templates" element={<GuildTemplatesPage />} />
              <Route path="logs" element={<GuildLogsPage />} />
              <Route path="install-template" element={<GuildInstallTemplatePage />} />
              <Route path="server-messages" element={<GuildServerMessagesPage />} />
              <Route path="auto-roles" element={<GuildAutoRolesPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
