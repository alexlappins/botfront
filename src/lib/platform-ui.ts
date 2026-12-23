/** Class names and number format shared by the platform pages (TikTok, YouTube, …). */
export const fieldCls = "min-w-0 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50"
export const btnGhost = "inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
export const btnGold = "inline-flex items-center gap-2 rounded-xl bg-amber-300 px-4 py-2 text-sm font-semibold text-[#241f45] hover:bg-amber-200 disabled:opacity-40"

/** 12 840 → 12.8K, the same rounding the bot uses (always down). */
export function compact(n: number): string {
  const cut = (d: number, s: string) => {
    const x = Math.floor((n / d) * 10) / 10
    return `${x >= 100 ? Math.floor(x) : x}${s}`
  }
  return n >= 1e6 ? cut(1e6, "M") : n >= 1e3 ? cut(1e3, "K") : String(n)
}
