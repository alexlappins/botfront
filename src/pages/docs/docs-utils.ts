import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { hasDocsLang, loadDocs, SOURCE_LANG } from "./content"
import type { Article, Block, Category, DocsContent } from "./content/types"

export const starSrc = (name: string) => `/brand/icons/star-${name}.svg`

export const BOT_INVITE =
  (import.meta.env.VITE_BOT_INVITE_URL as string | undefined) ?? "https://discord.com/oauth2/authorize"
export const SUPPORT_URL = "https://discord.gg/c55pxXKAtp"

/** Loads the docs content for the UI language (falls back to the source language). */
export function useDocs(): { content: DocsContent | null; translated: boolean } {
  const { i18n } = useTranslation()
  const lang = (i18n.resolvedLanguage ?? i18n.language ?? SOURCE_LANG).slice(0, 2)
  const [state, setState] = useState<{ lang: string; content: DocsContent } | null>(null)
  useEffect(() => {
    let alive = true
    void loadDocs(lang).then((c) => {
      if (alive) setState({ lang, content: c })
    })
    return () => {
      alive = false
    }
  }, [lang])
  return { content: state?.content ?? null, translated: hasDocsLang(lang) }
}

/** Strip the inline markup to plain text (search, reading time, meta description). */
export function plain(x: string): string {
  return x
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
}

export function blockText(b: Block): string {
  switch (b.t) {
    case "p":
    case "h":
      return b.x
    case "ul":
    case "ol":
      return b.items.join(" ")
    case "steps":
      return b.items.map((i) => `${i.b} ${i.x}`).join(" ")
    case "call":
      return `${b.b} ${b.x}`
    case "table":
      return [b.head.join(" "), ...b.rows.map((r) => r.join(" "))].join(" ")
    case "cards":
      return b.items.map((i) => `${i.b} ${i.x}`).join(" ")
    case "cmds":
      return b.items.map((i) => `${i.c} ${i.x}`).join(" ")
    case "faq":
      return b.items.map((i) => `${i.q} ${i.a.join(" ")}`).join(" ")
    case "vars":
      return b.items.map((i) => `${i.k} ${i.x}`).join(" ")
    case "levels":
      return b.note
    case "where":
      return b.path.join(" ")
  }
}

export function readingMinutes(a: Article): number {
  const words = [a.title, a.lead, ...a.sections.flatMap((s) => [s.title, ...s.blocks.map(blockText)])]
    .map(plain)
    .join(" ")
    .split(/\s+/).length
  return Math.max(1, Math.round(words / 170))
}

export function categoryOf(c: DocsContent, slug: string): Category | undefined {
  return c.categories.find((k) => k.slugs.includes(slug))
}

/** Reading order: categories in order, articles in order. */
export function orderedSlugs(c: DocsContent): string[] {
  return c.categories.flatMap((k) => k.slugs).filter((s) => c.articles[s])
}

// ── search ──────────────────────────────────────────────

export type Hit = { slug: string; section?: string; title: string; context: string; icon: string; score: number; snippet?: string }

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'ʼ`]/g, "")
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}/+]+/gu, " ")
    .trim()

/** Crude stemming so «роль» also finds «ролі», «ролей». */
export const stem = (w: string) =>
  w.length >= 8 ? w.slice(0, Math.max(4, w.length - 5)) : w.length >= 6 ? w.slice(0, -2) : w.length >= 4 ? w.slice(0, -1) : w

/** Small words that only narrow the results down to nothing. */
export const STOP = new Set(["не", "і", "й", "в", "у", "з", "на", "як", "що", "за", "до", "а", "чи", "не", "и", "как", "что", "the", "a", "an", "to", "of", "is", "how", "do", "i", "my", "el", "la", "de", "como", "o", "e", "no", "não", "not", "why", "does", "doesnt", "dont", "por", "que", "qué", "почему", "чому"])

/** Does `text` (normalized) contain a word starting with `w`? */
const hasWord = (text: string, w: string) => (" " + text).includes(" " + w)

type Entry = { slug: string; section?: string; title: string; context: string; icon: string; head: string; body: string; raw: string }

export function buildIndex(c: DocsContent): Entry[] {
  const out: Entry[] = []
  for (const cat of c.categories) {
    for (const slug of cat.slugs) {
      const a = c.articles[slug]
      if (!a) continue
      out.push({ slug, title: a.title, context: cat.title, icon: cat.icon, head: norm(`${a.title} ${(a.keywords ?? []).join(" ")}`), body: norm(plain(a.lead)), raw: plain(a.lead) })
      for (const s of a.sections) {
        const raw = plain(s.blocks.map(blockText).join(" "))
        out.push({ slug, section: s.id, title: s.title, context: a.title, icon: cat.icon, head: norm(s.title), body: norm(raw), raw })
      }
    }
  }
  return out
}

export function search(index: Entry[], query: string, limit = 9): Hit[] {
  const q = norm(query)
  if (!q) return []
  const all = q.split(" ").filter(Boolean)
  const words = all.filter((w) => !STOP.has(w)).length ? all.filter((w) => !STOP.has(w)) : all
  const hits: Hit[] = []
  for (const e of index) {
    let score = 0
    let ok = true
    for (const w of words) {
      const st = stem(w)
      if (hasWord(e.head, w)) score += e.section ? 6 : 12
      else if (hasWord(e.head, st)) score += e.section ? 4 : 8
      else if (hasWord(e.body, st)) score += 1
      else {
        ok = false
        break
      }
    }
    if (!ok) continue
    let snippet: string | undefined
    const st0 = stem(words[0])
    if (!hasWord(e.head, st0)) {
      const m = new RegExp(`(?<![\\p{L}\\p{N}])${st0.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "iu").exec(e.raw)
      if (m) {
        const from = Math.max(0, m.index - 30)
        snippet = (from > 0 ? "…" : "") + e.raw.slice(from, from + 110).trim() + "…"
      }
    }
    hits.push({ slug: e.slug, section: e.section, title: e.title, context: e.context, icon: e.icon, score, snippet })
  }
  hits.sort((a, b) => b.score - a.score)
  // one result per article section; keep an article's own entry above its sections
  const seen = new Set<string>()
  return hits.filter((h) => {
    const k = `${h.slug}#${h.section ?? ""}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).slice(0, limit)
}
