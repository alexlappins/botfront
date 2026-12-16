/**
 * Page title for the classic admin pages. Navigation and sign-out moved to the
 * shared sidebar (components/admin-shell.tsx); this only names the screen.
 */
export function AdminHeader({ title, eyebrow, wide }: { title: string; eyebrow?: string; wide?: boolean }) {
  return (
    <header className={wide ? "lvl-admin-pagehead lvl-wide" : "lvl-admin-pagehead"}>
      {eyebrow && <span className="lvl-admin-eyebrow">{eyebrow}</span>}
      <h1>{title}</h1>
    </header>
  )
}
