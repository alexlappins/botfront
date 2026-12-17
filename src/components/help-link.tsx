import { useTranslation } from "react-i18next"
import { ExternalLink } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Link from a panel page to its article in the knowledge base (/docs).
 * Opens in a new tab so unsaved changes on the page are never lost.
 *   page — under the page subtitle: "How it works ↗"
 *   tab  — at the end of the tab bar: "Help for this tab ↗"
 */
export function HelpLink({ to, variant = "page", className }: { to: string; variant?: "page" | "tab"; className?: string }) {
  const { t } = useTranslation()
  const label = variant === "page" ? t("helpLink.page") : t("helpLink.tab")
  return (
    <a
      href={`/docs/${to}`}
      target="_blank"
      rel="noopener"
      title={t("helpLink.title")}
      className={cn(
        "group inline-flex items-center gap-1.5 rounded-full font-medium text-[#FFD66E] transition-colors hover:text-[#FFE7A3]",
        variant === "page" ? "mt-2 text-sm" : "mb-1 px-2 py-1 text-xs",
        className,
      )}
    >
      <img src="/brand/icons/star-info.svg" alt="" className={variant === "page" ? "h-5 w-5" : "h-4 w-4"} />
      <span className="underline decoration-[#FFD66E]/40 underline-offset-4 group-hover:decoration-[#FFD66E]">{label}</span>
      <ExternalLink className="h-3.5 w-3.5 opacity-70" />
    </a>
  )
}
