import { useTranslation } from "react-i18next"
import { ExternalLink } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Block that leads from a panel page to its article in the help center (/docs),
 * styled like the dashboard "finish setup" strip. Opens in a new tab so unsaved
 * changes on the page are never lost.
 *   page — under the page subtitle
 *   tab  — at the end of the tab bar, points to the current tab's section
 */
export function HelpLink({ to, variant = "page", className }: { to: string; variant?: "page" | "tab"; className?: string }) {
  const { t } = useTranslation()
  const page = variant === "page"
  return (
    <a
      href={`/docs/${to}`}
      target="_blank"
      rel="noopener"
      title={t("helpLink.title")}
      className={cn("lc-help", page ? "mt-3 inline-flex" : "tab", className)}
    >
      <img src="/brand/icons/star-info.svg" alt="" />
      <span className="lc-help-text">
        <b>{page ? t("helpLink.page") : t("helpLink.tab")}</b>
        {page && <small>{t("helpLink.pageSub")}</small>}
      </span>
      <span className="lc-help-go">
        {t("helpLink.open")}
        <ExternalLink className="h-3.5 w-3.5" />
      </span>
    </a>
  )
}
