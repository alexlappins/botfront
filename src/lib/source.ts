import { API_BASE } from "@/lib/api"

/**
 * Where a visitor came from: ?src= / ?utm_source= in the link, else the site
 * that linked here. Kept in memory for this visit only: no cookies, no ids.
 */
const source = (() => {
  try {
    const q = new URLSearchParams(window.location.search)
    const named = q.get("src") || q.get("utm_source")
    if (named) return named.slice(0, 40)
    if (!document.referrer) return ""
    const from = new URL(document.referrer).hostname.replace(/^www\./, "")
    return from === window.location.hostname.replace(/^www\./, "") ? null : from
  } catch {
    return ""
  }
})()

function hit(kind: "visit" | "click") {
  try {
    const body = JSON.stringify({ k: kind, s: source || (kind === "click" ? "site" : ""), p: window.location.pathname })
    void fetch(`${API_BASE}/public/hit`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, credentials: "omit" }).catch(() => null)
  } catch {
    // counting must never get in the way
  }
}

/** One arrival on a public page. Reloads and clicks inside the site have our own referrer and don't count. */
export function countVisit(): void {
  if (source === null || /^\/(dev|admin|t|connect|install|guild)\b/.test(window.location.pathname)) return
  // Coming back from the Discord sign-in is not a new visitor.
  if (/(^|\.)discord\.com$/.test(source) && window.location.pathname !== "/") return
  hit("visit")
}

/** For the "Add to Discord" buttons. */
export function countAddClick(): void {
  hit("click")
}

const BASE = (import.meta.env.VITE_BOT_INVITE_URL as string | undefined) ?? "https://discord.com/oauth2/authorize"
const BACK = import.meta.env.VITE_INSTALL_REDIRECT_URL as string | undefined

/** The invite. With a registered redirect Discord brings the owner back to the dashboard and names the source. */
export const BOT_INVITE_HREF = (() => {
  if (!BACK || !BASE.includes("client_id=")) return BASE
  const u = new URL(BASE)
  u.searchParams.set("response_type", "code")
  u.searchParams.set("redirect_uri", BACK)
  u.searchParams.set("state", (source || "site").toLowerCase())
  return u.toString()
})()
