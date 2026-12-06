import { personaByHandle } from '@/lib/bot-personas'
import { canonicalRev } from '@/lib/kb-editor-api'

/** The site's name: the whole title on Home, and the suffix everywhere else (AC-002-33). */
export const SITE_NAME = 'Human Help Desk'

/** The page name while the "Something went wrong" page shows (AC-002-34). */
export const ERROR_PAGE_NAME = 'Something Went Wrong'

/** The page name for any path no route matches (AC-002-8, AC-002-33). */
export const NOT_FOUND_PAGE_NAME = 'Page Not Found'

/** The same patterns the article and ticket pages check (AC-001-36); `page-title.test.ts` checks they agree. */
export const KB_NUMBER = /^KB\d{7}$/
export const TICKET_NUMBER = /^(INC|REQ|PRB|CHG)\d{7}$/

/** The browser tab's title for a page name: "<page> · Human Help Desk", or the site name alone on Home. */
export function documentTitle(pageName: string): string {
  return pageName === 'Home' ? SITE_NAME : `${pageName} · ${SITE_NAME}`
}

type Params = Readonly<Record<string, string | undefined>>

/** Fixed text only: a route whose page name doesn't depend on the URL. */
export const fixedTitle = (name: string) => () => name

/** `/kb/:number`, or a sub-page of it: the number only when well-formed (AC-002-34). */
export function articleTitle(build: (number: string) => string) {
  return ({ number = '' }: Params) => (KB_NUMBER.test(number) ? build(number) : 'Article Not Found')
}

/** `/kb/:number/revisions/:rev`: the number is checked first, then the revision (AC-002-34). */
export function revisionTitle({ number = '', rev = '' }: Params): string {
  if (!KB_NUMBER.test(number)) return 'Article Not Found'
  const canonical = canonicalRev(rev)
  return canonical === null ? 'Revision Not Found' : `Revision ${canonical} of ${number}`
}

/** `/tickets/:number` (AC-002-34). */
export function ticketTitle({ number = '' }: Params): string {
  return TICKET_NUMBER.test(number) ? `Ticket ${number}` : 'Ticket Not Found'
}

/** `/bots/:handle`: the persona's name from the static list, never the handle itself (AC-002-34). */
export function botTitle({ handle = '' }: Params): string {
  return personaByHandle(handle)?.name ?? 'Bot Not Found'
}
