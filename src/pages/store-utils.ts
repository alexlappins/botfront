import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { ApiError, createStoreCheckout, type StoreTemplateProduct } from "@/lib/api"
import { formatCents } from "@/lib/price"

/** Key the backend checkout accepts: slug or store-product id (never the empty templateId). */
export function productKey(p: StoreTemplateProduct): string {
  return p.slug || p.id || p.templateId || ""
}

/** "Fully Set Up Coffee Bunny Discord Server (…)" → "Coffee Bunny". Falls back to the full name. */
export function shortName(name: string): string {
  const s = name
    .replace(/^\s*fully\s+set\s*up\s+/i, "")
    .replace(/\s*discord\s+server\b.*$/i, "")
    .trim()
  return s.length >= 2 ? s : name
}

export function money(cents: number, currency: string): string {
  return formatCents(cents, currency)
}

/** −40% style badge; null when there is no real discount. */
export function discountPct(p: StoreTemplateProduct): number | null {
  if (!p.oldPrice || p.oldPrice <= p.price || p.price <= 0) return null
  const pct = Math.round((1 - p.price / p.oldPrice) * 100)
  return pct > 0 ? pct : null
}

export function coverOf(p: StoreTemplateProduct): string | null {
  return p.coverImageUrl || p.screenshots?.[0] || p.iconUrl || null
}

export function descOf(p: StoreTemplateProduct): string | null {
  return p.shortDescription || p.description || null
}

/** Buy → Stripe. Returns the busy key and an error message for the caller to show. */
export function useCheckout() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function buy(p: StoreTemplateProduct, promoCode?: string) {
    const key = productKey(p)
    if (!key || busyKey) return
    setBusyKey(key)
    setError(null)
    try {
      const { url } = await createStoreCheckout(key, promoCode)
      if (!url) throw new Error(t("store.v2.errCheckout"))
      window.location.href = url
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        navigate("/login", { replace: true })
        return
      }
      setError(e instanceof Error && e.message ? e.message : t("store.v2.errCheckout"))
      setBusyKey(null)
    }
  }

  return { buy, busyKey, error, clearError: () => setError(null) }
}

