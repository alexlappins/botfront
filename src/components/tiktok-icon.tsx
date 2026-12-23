/** Plain note-with-tail glyph for menus; drawn by us, follows the text colour. */
export function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8.5" cy="16.5" r="4" />
      <path d="M12.5 16.5V3.5c.4 3 2.6 5.1 6 5.3" />
    </svg>
  )
}
