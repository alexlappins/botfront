import { useEffect } from "react"
import { useTranslation } from "react-i18next"

/**
 * Site origin for canonical / OG URLs. Set VITE_SITE_URL in .env; otherwise the
 * browser origin is used, which is correct in production behind the same host.
 */
export function siteUrl(): string {
  const env = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/$/, "")
  if (env && !env.includes("%")) return env
  return typeof window !== "undefined" ? window.location.origin : ""
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement("meta")
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute("content", content)
}

function upsertLink(rel: string, href: string, extra: Record<string, string> = {}): void {
  const selector = `link[rel="${rel}"]${extra.hreflang ? `[hreflang="${extra.hreflang}"]` : ""}`
  let el = document.head.querySelector<HTMLLinkElement>(selector)
  if (!el) {
    el = document.createElement("link")
    el.setAttribute("rel", rel)
    Object.entries(extra).forEach(([k, v]) => el!.setAttribute(k, v))
    document.head.appendChild(el)
  }
  el.setAttribute("href", href)
}

export interface SeoInput {
  title: string
  description: string
  /** Path starting with "/" — joined with the site origin for canonical/OG. */
  path: string
  image?: string
  /** Structured data blocks; replaced on every route change. */
  jsonLd?: Record<string, unknown>[]
  noindex?: boolean
}

/**
 * Per-route SEO for a client-rendered app. The static tags in index.html cover
 * the first paint and crawlers that don't run JS; this keeps them truthful
 * once the router takes over (title, description, canonical, OG/Twitter,
 * <html lang>, JSON-LD).
 */
export function useSeo(input: SeoInput): void {
  const { i18n } = useTranslation()
  const lang = i18n.language?.slice(0, 2) || "en"

  useEffect(() => {
    const origin = siteUrl()
    const url = `${origin}${input.path}`
    const image = input.image ?? `${origin}/og.png`

    document.title = input.title
    document.documentElement.lang = lang
    upsertMeta("name", "description", input.description)
    upsertMeta("name", "robots", input.noindex ? "noindex,nofollow" : "index,follow")
    upsertMeta("property", "og:type", "website")
    upsertMeta("property", "og:site_name", "Level Up")
    upsertMeta("property", "og:title", input.title)
    upsertMeta("property", "og:description", input.description)
    upsertMeta("property", "og:url", url)
    upsertMeta("property", "og:image", image)
    upsertMeta("property", "og:locale", lang)
    upsertMeta("name", "twitter:card", "summary_large_image")
    upsertMeta("name", "twitter:title", input.title)
    upsertMeta("name", "twitter:description", input.description)
    upsertMeta("name", "twitter:image", image)
    upsertLink("canonical", url)

    // Structured data: one <script> per block, tagged so we can replace them.
    document.head.querySelectorAll('script[data-seo="jsonld"]').forEach((n) => n.remove())
    for (const block of input.jsonLd ?? []) {
      const s = document.createElement("script")
      s.type = "application/ld+json"
      s.dataset.seo = "jsonld"
      s.textContent = JSON.stringify(block)
      document.head.appendChild(s)
    }
  }, [input.title, input.description, input.path, input.image, input.noindex, lang, JSON.stringify(input.jsonLd ?? [])])
}
