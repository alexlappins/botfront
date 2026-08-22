import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"

export type SelectOption = {
  value: string
  label: string
  /** Second line — id, tag, hint. */
  hint?: string | null
  avatarUrl?: string | null
}

/**
 * Combobox with a built-in search field.
 *
 * Deliberately not a native <select>: the lists here are people and templates,
 * where the searchable label ("tag") and the stored value (a Discord snowflake)
 * are different things, and a native select can only match on visible text.
 */
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Select…",
  searchPlaceholder = "Type to search",
  emptyText = "Nothing found",
  loading,
  onSearch,
}: {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  loading?: boolean
  /** Called on typing when the list is fetched server-side. */
  onSearch?: (query: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const boxRef = useRef<HTMLDivElement>(null)

  // Close on outside click — a dropdown that traps focus is worse than none.
  useEffect(() => {
    if (!open) return
    function onDocClick(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDocClick)
    return () => document.removeEventListener("mousedown", onDocClick)
  }, [open])

  useEffect(() => {
    if (!onSearch) return
    const t = setTimeout(() => onSearch(query), 250)
    return () => clearTimeout(t)
  }, [query, onSearch])

  const filtered = useMemo(() => {
    if (onSearch || !query.trim()) return options
    const q = query.trim().toLowerCase()
    return options.filter((o) => `${o.label} ${o.hint ?? ""} ${o.value}`.toLowerCase().includes(q))
  }, [options, query, onSearch])

  const selected = options.find((o) => o.value === value)

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 rounded-md border border-[hsl(var(--input))] bg-transparent px-3 py-2 text-left text-sm"
      >
        {selected?.avatarUrl && (
          <img src={selected.avatarUrl} alt="" className="h-5 w-5 shrink-0 rounded-full" />
        )}
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-[hsl(var(--muted-foreground))]")}>
          {selected ? selected.label : placeholder}
        </span>
        {selected && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onChange("")
            }}
            className="shrink-0 text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
        <ChevronDown className="h-4 w-4 shrink-0 text-[hsl(var(--muted-foreground))]" />
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] shadow-xl">
          <div className="relative border-b border-[hsl(var(--border))]">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent py-2 pl-9 pr-3 text-sm outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {loading ? (
              <p className="px-3 py-3 text-sm text-[hsl(var(--muted-foreground))]">Loading…</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-3 text-sm text-[hsl(var(--muted-foreground))]">{emptyText}</p>
            ) : (
              filtered.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => {
                    onChange(o.value)
                    setOpen(false)
                    setQuery("")
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[hsl(var(--muted))]",
                    o.value === value && "bg-[hsl(var(--muted))]",
                  )}
                >
                  {o.avatarUrl ? (
                    <img src={o.avatarUrl} alt="" className="h-6 w-6 shrink-0 rounded-full" />
                  ) : (
                    <span className="h-6 w-6 shrink-0 rounded-full bg-white/10" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && (
                      <span className="block truncate font-mono text-[10px] text-[hsl(var(--muted-foreground))]">
                        {o.hint}
                      </span>
                    )}
                  </span>
                  {o.value === value && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
