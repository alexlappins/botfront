import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"
import { Loader2 } from "lucide-react"

import { ApiError, getPublicTranscript, LOGIN_URL, type PublicTranscript } from "@/lib/api"

/** lvl-up.bot/t/:token — a closed ticket's conversation. Only the member and the server team can open it. */
export function TranscriptPage() {
  const { token = "" } = useParams<{ token: string }>()
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<PublicTranscript | null>(null)
  const [err, setErr] = useState<"login" | "forbidden" | "missing" | null>(null)

  useEffect(() => {
    let alive = true
    getPublicTranscript(token)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setErr(e instanceof ApiError && e.status === 401 ? "login" : e instanceof ApiError && e.status === 403 ? "forbidden" : "missing"))
    return () => {
      alive = false
    }
  }, [token])

  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) : "—")

  return (
    <div className="min-h-screen bg-[#1c1650] px-4 py-8 text-[#2a2550]">
      <div className="mx-auto max-w-3xl">
        {!data && !err && (
          <div className="grid place-items-center py-24">
            <Loader2 className="h-6 w-6 animate-spin text-white/50" />
          </div>
        )}
        {err && (
          <div className="rounded-3xl bg-[#f7f4ff] p-8 text-center">
            <p className="text-lg font-semibold">{t(`transcript.err.${err}`)}</p>
            {err === "login" && (
              <a href={`${LOGIN_URL}?returnTo=${encodeURIComponent(`/t/${token}`)}`} className="mt-4 inline-block rounded-xl bg-[#5865f2] px-5 py-2.5 font-semibold text-white">
                {t("transcript.login")}
              </a>
            )}
          </div>
        )}
        {data && (
          <div className="overflow-hidden rounded-3xl bg-[#f7f4ff] shadow-2xl">
            <header className="flex items-center gap-3 border-b border-[#ddd6ff] bg-white/60 px-6 py-5">
              {data.server.icon ? <img src={data.server.icon} alt="" className="h-12 w-12 rounded-2xl" /> : <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#b4a6ff] font-bold text-white">{data.server.name.slice(0, 1)}</span>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold uppercase tracking-wider text-[#6b63a8]">{data.server.name}</p>
                <h1 className="truncate text-xl font-bold">
                  {t("transcript.ticket", { n: data.ticket.number })} · {data.ticket.category}
                </h1>
              </div>
              {data.ticket.rating ? <span className="rounded-lg bg-amber-200 px-2 py-1 text-sm font-bold text-amber-900">{"★".repeat(data.ticket.rating)}</span> : null}
            </header>
            <dl className="grid grid-cols-2 gap-3 border-b border-[#ddd6ff] px-6 py-4 text-sm sm:grid-cols-4">
              {[
                [t("transcript.member"), `@${data.ticket.userTag}`],
                [t("transcript.handled"), data.ticket.claimedTag ?? "—"],
                [t("transcript.opened"), fmt(data.ticket.createdAt)],
                [t("transcript.closed"), fmt(data.ticket.closedAt)],
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#8a84b8]">{k}</dt>
                  <dd className="truncate">{v}</dd>
                </div>
              ))}
            </dl>
            {data.ticket.closeReason && <p className="border-b border-[#ddd6ff] px-6 py-3 text-sm text-[#6b63a8]">{t("transcript.reason", { r: data.ticket.closeReason })}</p>}
            <ol className="space-y-4 px-6 py-5">
              {data.messages.map((m, i) => (
                <li key={i} className="flex gap-3">
                  {m.authorAvatar ? <img src={m.authorAvatar} alt="" className="h-9 w-9 shrink-0 rounded-full" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#b4a6ff] text-xs font-bold text-white">{m.authorName.slice(0, 2)}</span>}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      <b>{m.authorName}</b>
                      {m.isBot && <span className="ml-1.5 rounded bg-[#5865f2] px-1 text-[10px] font-bold text-white">APP</span>}
                      {m.isStaff && <span className="ml-1.5 rounded bg-[#e8a63e] px-1 text-[10px] font-bold uppercase text-white">{t("transcript.team")}</span>}
                      <time className="ml-2 text-xs text-[#8a84b8]">{fmt(m.createdAt)}</time>
                    </p>
                    {m.content && <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>}
                    {m.embeds.map((e, j) => (
                      <div key={j} className="mt-1.5 max-w-xl rounded-lg border-l-4 border-[#b4a6ff] bg-white px-3 py-2 text-sm">
                        {e.title && <b className="block">{e.title}</b>}
                        {e.description && <p className="whitespace-pre-wrap">{e.description}</p>}
                        {e.fields?.map((fl, k) => (
                          <p key={k} className="mt-1">
                            <b className="block text-xs">{fl.name}</b>
                            {fl.value}
                          </p>
                        ))}
                      </div>
                    ))}
                    {m.attachments.map((a, j) =>
                      a.contentType?.startsWith("image/") ? (
                        <img key={j} src={a.url} alt={a.name} className="mt-1.5 max-h-80 max-w-full rounded-lg" />
                      ) : (
                        <a key={j} href={a.url} target="_blank" rel="noreferrer" className="mt-1.5 block text-sm text-[#4b3fc0] underline">
                          📎 {a.name}
                        </a>
                      ),
                    )}
                  </div>
                </li>
              ))}
              {data.messages.length === 0 && <li className="text-sm text-[#6b63a8]">{t("transcript.empty")}</li>}
            </ol>
            <footer className="border-t border-[#ddd6ff] px-6 py-3 text-xs text-[#8a84b8]">{t("transcript.footer")}</footer>
          </div>
        )}
      </div>
    </div>
  )
}
