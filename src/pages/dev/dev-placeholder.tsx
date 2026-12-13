import { Link } from "react-router-dom"
import { Construction } from "lucide-react"

/**
 * Navigation for the whole panel exists from stage 1 so the structure is
 * visible and links are stable; each screen is replaced by the real thing in
 * its stage. Until then the existing admin pages keep working untouched.
 */
export function DevPlaceholder({
  title,
  stage,
  summary,
  existingAt,
}: {
  title: string
  stage: string
  summary: string
  existingAt?: { to: string; label: string }
}) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="dev-title text-lg font-semibold text-white">{title}</h1>
        <p className="mt-0.5 text-xs text-white/45">{summary}</p>
      </div>
      <div className="dev-card flex items-start gap-3 p-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-300">
          <Construction className="h-4 w-4" />
        </span>
        <div className="min-w-0 text-sm">
          <p className="text-white/80">Planned for {stage}.</p>
          {existingAt && (
            <p className="mt-1 text-white/45">
              The current version is still available at{" "}
              <Link to={existingAt.to} className="text-[#FFDA78] hover:underline">
                {existingAt.label}
              </Link>{" "}
              and keeps working until it is migrated here.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
