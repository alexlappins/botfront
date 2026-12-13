import { useEffect } from "react"

/**
 * Puts the brand theme (admin-brand.css) on <body> while an admin screen is
 * mounted — on <body> so Radix portals (dialogs, selects) inherit it too.
 */
export function useAdminBrand() {
  useEffect(() => {
    document.body.classList.add("lvl-admin")
    return () => document.body.classList.remove("lvl-admin")
  }, [])
}
