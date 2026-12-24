import type { ReactNode } from "react"
import { Loader2 } from "lucide-react"

import type { Channel } from "@/lib/api"
import { BOT_AVATAR } from "@/lib/bot-avatar"
import { fieldCls } from "@/lib/platform-ui"
import { cn } from "@/lib/utils"
import { PremiumChip } from "@/components/premium"

/** Small form pieces shared by the platform pages (TikTok, YouTube, …). */

export function Section({ title, sub, chip, children }: { title: string; sub?: string; chip?: boolean; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <h2 className="flex flex-wrap items-center gap-x-2 text-base font-semibold text-white">
        {title}
        {chip && <PremiumChip />}
        {sub && <span className="text-xs font-normal text-white/40">{sub}</span>}
      </h2>
      {children}
    </section>
  )
}

export function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">{children}</div>
}

export function Seg<V extends string>({ value, options, onChange }: { value: V; options: { v: V; label: ReactNode }[]; onChange: (v: V) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)} className={cn("whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", value === o.v ? "bg-violet-500/80 text-white" : "text-white/60 hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint, disabled, chip }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean; chip?: boolean }) {
  return (
    <div className={cn("flex items-start gap-3 text-sm text-white/80", disabled && "opacity-50")}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-amber-300" : "bg-white/15")}
      >
        <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", checked && "translate-x-4")} />
      </button>
      <span>
        {label} {chip && <PremiumChip />}
        {hint && <span className="block text-xs text-white/40">{hint}</span>}
      </span>
    </div>
  )
}

export function ChannelPick({ value, onChange, list, none, label }: { value: string | null; onChange: (v: string | null) => void; list: Channel[]; none: string; label: string }) {
  return (
    <select aria-label={label} className={cn(fieldCls, "w-56")} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{none}</option>
      {list.map((c) => (
        <option key={c.id} value={c.id}>
          # {c.name}
        </option>
      ))}
    </select>
  )
}

/** A message as Discord shows it: the bot's name, a text, a card and buttons. */
export function DiscordPreview({ channel, text, img, alt, failed, buttons }: { channel: string; text: ReactNode; img: string | null; alt: string; failed: string | null; buttons: string[] }) {
  return (
    <div className="rounded-2xl p-4" style={{ background: "#313338", border: "1px solid #1e1f22", fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif" }}>
      <div className="mb-3 truncate pb-2.5 text-[13px] font-semibold" style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}>
        # {channel}
      </div>
      <div className="flex gap-3">
        <img src={BOT_AVATAR} alt="Level UP" className="h-10 w-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-1.5 text-[15px] font-semibold" style={{ color: "#f2f3f5" }}>
            Level UP
            <span className="rounded px-1 text-[10px] font-bold" style={{ background: "#5865f2", color: "#fff" }}>
              APP
            </span>
          </div>
          <div className="whitespace-pre-wrap break-words text-[14px]" style={{ color: "#dbdee1" }}>
            {text}
          </div>
          {failed ? (
            <p className="text-xs text-white/50">{failed}</p>
          ) : img ? (
            <img src={img} alt={alt} className="w-full rounded-lg" />
          ) : (
            <div className="grid aspect-[2/1] w-full place-items-center rounded-lg bg-black/20">
              <Loader2 className="h-5 w-5 animate-spin text-white/40" />
            </div>
          )}
          {buttons.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {buttons.map((b, i) => (
                <span key={i} className="max-w-full truncate rounded px-3 py-1.5 text-[13px] font-medium" style={{ background: "#4e5058", color: "#fff" }}>
                  {b}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
