// Knowledge base content model. Text fields accept a tiny inline markup:
//   **bold**   `/command`   [label](/docs/slug#section)   [[Panel item]] (UI chip)
export type Inline = string

export type Chip = { n: string; c: string; gone?: boolean }

export type Block =
  | { t: "p"; x: Inline }
  | { t: "h"; x: string }
  | { t: "ul" | "ol"; items: Inline[] }
  | { t: "steps"; items: { b: string; x: Inline }[] }
  | { t: "call"; k: "tip" | "warn" | "prem"; b: string; x: Inline }
  | { t: "table"; head: string[]; rows: Inline[][]; icons?: (string | null)[] }
  | { t: "cards"; items: { b: string; x: Inline; chips?: Chip[] }[] }
  | { t: "cmds"; items: { c: string; x: Inline; who: string }[] }
  | { t: "faq"; items: { q: string; a: Inline[] }[] }
  | { t: "vars"; items: { k: string; x: string }[] }
  | { t: "levels"; rows: [number, number][]; note: Inline }
  | { t: "where"; path: string[]; to: string }

export type Section = { id: string; title: string; blocks: Block[] }

export type Plan = "free" | "premium" | "mixed"

export type Article = {
  slug: string
  title: string
  lead: Inline
  plan: Plan
  /** Where the feature lives in the owner panel (shown as the dashed "where" box). */
  panel?: { path: string[]; to: string }
  sections: Section[]
  /** Show the "Add to Discord" button in the article header. */
  cta?: "invite"
  /** Extra words people may search for (synonyms, Discord terms). */
  keywords?: string[]
}

export type Category = {
  id: string
  icon: string
  title: string
  desc: string
  slugs: string[]
}

export type DocsContent = {
  lang: string
  categories: Category[]
  articles: Record<string, Article>
}
