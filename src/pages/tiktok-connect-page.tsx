import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams, useSearchParams } from "react-router-dom"
import { Check, Loader2, X } from "lucide-react"

import { TikTokIcon } from "@/components/tiktok-icon"
import { getTikTokInvite, tiktokInviteStartUrl } from "@/lib/api"

/**
 * lvl-up.bot/connect/tiktok/:token — opened by a creator who was invited to
 * connect their own TikTok to somebody's Discord server. Says plainly which
 * server it is and what will be visible, before TikTok asks for permission.
 * /connect/tiktok/done?r=… is where TikTok sends them back.
 */
export function TikTokConnectPage() {
  const { token = "" } = useParams<{ token: string }>()
  const [params] = useSearchParams()
  const { t } = useTranslation()
  const done = token === "done"
  const [inv, setInv] = useState<{ server: string; icon: string | null } | null>(null)
  const [bad, setBad] = useState(false)

  useEffect(() => {
    if (done) return
    let alive = true
    getTikTokInvite(token)
      .then((d) => alive && setInv(d))
      .catch(() => alive && setBad(true))
    return () => {
      alive = false
    }
  }, [token, done])

  const r = params.get("r") ?? "error"
  const res = ["ok", "cancelled", "scopes", "limit", "expired"].includes(r) ? r : "error"
  return (
    <div className="grid min-h-screen place-items-center bg-[#1c1650] px-4 py-8 text-[#2a2550]">
      <div className="w-full max-w-md rounded-3xl bg-[#f7f4ff] p-7 text-center shadow-2xl">
        {done || bad ? (
          <>
            <span className={`mx-auto grid h-14 w-14 place-items-center rounded-full text-white ${done && res === "ok" ? "bg-emerald-500" : "bg-[#e0567a]"}`}>{done && res === "ok" ? <Check className="h-7 w-7" /> : <X className="h-7 w-7" />}</span>
            <p className="mt-4 text-lg font-bold">{t(`tiktok.join.${done ? res : "expired"}`)}</p>
          </>
        ) : !inv ? (
          <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-[#6b63a8]" />
        ) : (
          <>
            {inv.icon ? <img src={inv.icon} alt="" className="mx-auto h-16 w-16 rounded-2xl" /> : <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#b4a6ff] text-2xl font-bold text-white">{inv.server.slice(0, 1)}</span>}
            <h1 className="mt-4 text-xl font-bold">{t("tiktok.join.title", { server: inv.server })}</h1>
            <p className="mt-2 text-sm text-[#5a5488]">{t("tiktok.join.text")}</p>
            <ul className="mt-4 space-y-2 rounded-2xl bg-white/70 p-4 text-left text-sm">
              {["sees", "never", "stop"].map((k) => (
                <li key={k} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{t(`tiktok.join.${k}`)}</span>
                </li>
              ))}
            </ul>
            <a href={tiktokInviteStartUrl(token)} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#241f45] px-6 py-3 font-semibold text-white hover:bg-[#352d63]">
              <TikTokIcon className="h-5 w-5" />
              {t("tiktok.join.go")}
            </a>
            <p className="mt-4 text-xs text-[#6b63a8]">
              <a href="/privacy" className="underline">
                Privacy Policy
              </a>{" "}
              ·{" "}
              <a href="/terms" className="underline">
                Terms
              </a>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
