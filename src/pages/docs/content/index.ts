import type { DocsContent } from "./types"

/**
 * Content is loaded per language on demand, so the admin panel never ships the
 * docs text. Missing languages fall back to Ukrainian (the source language)
 * and the page shows a "not translated yet" note.
 */
const loaders: Record<string, () => Promise<{ default: DocsContent }>> = {
  uk: () => import("./uk"),
}

export const SOURCE_LANG = "uk"

export async function loadDocs(lang: string): Promise<DocsContent> {
  const load = loaders[lang] ?? loaders[SOURCE_LANG]
  return (await load()).default
}

export function hasDocsLang(lang: string): boolean {
  return lang in loaders
}
