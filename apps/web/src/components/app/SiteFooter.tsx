import { Link, useLocation } from 'react-router'
import { LEGAL_LINKS } from '@/lib/legal-content'

/**
 * The site footer on every page (SPEC-011, AC-011-9, design-spec §4): the three legal links and one plain caption.
 * No request, no storage (AC-011-12).
 */
export function SiteFooter() {
  const { pathname } = useLocation()
  return (
    <footer className="mx-auto max-w-[var(--layout-content-max-width)] px-4 md:px-6 xl:px-0">
      <div className="flex flex-col gap-2 border-t py-6">
        <nav aria-label="Legal">
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            {LEGAL_LINKS.map(({ label, to }) => (
              <li key={to}>
                <Link
                  to={to}
                  aria-current={pathname === to ? 'page' : undefined}
                  className="inline-flex min-h-6 min-w-6 items-center text-small text-muted-foreground hover:text-foreground hover:underline aria-[current=page]:text-foreground"
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-caption text-muted-foreground">
          Human Help Desk is a satire site. Its bots and personas are made up.
        </p>
      </div>
    </footer>
  )
}
