import type { CustomOrderStatus } from "@/lib/api"

/** Feature wishes the brief offers as chips (free text is also accepted by the API). */
export const CO_FEATURES = [
  "levels",
  "welcome",
  "rules",
  "reactionRoles",
  "announcements",
  "twitch",
  "goals",
  "tickets",
  "emojis",
  "voice",
] as const

export function statusTone(s: CustomOrderStatus) {
  if (s === "installed") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
  if (s === "cancelled") return "border-white/15 bg-white/5 text-white/50"
  if (s === "review" || s === "awaiting_brief" || s === "ready") return "border-amber-300/50 bg-amber-300/10 text-amber-100"
  return "border-violet-300/40 bg-violet-400/10 text-violet-100"
}
