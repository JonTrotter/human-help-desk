import type { ReactNode } from 'react'
import { Link } from 'react-router'

/**
 * A whole-word article number: `KB` in capitals and exactly 7 ASCII digits, with no letter, digit or underscore
 * directly before or after it (AC-001-85, Q700). Without the `u` flag `\d` is ASCII-only, so full-width digits and
 * other scripts never match. No nested quantifiers, so splitting is linear in the text.
 */
const ARTICLE_NUMBER = /(?<![A-Za-z0-9_])(KB\d{7})(?![A-Za-z0-9_])/

/**
 * Splits plain article text into React text and in-app links to cited articles (AC-001-85, CHG-082). Only the 9
 * matched characters become a link, to `/kb/` plus those characters; every other character stays text, and
 * `self` (the loaded article's own number) stays text too. Nothing else in the text is parsed (Q183).
 */
export function linkArticleNumbers(text: string, self: string): ReactNode[] {
  const parts: ReactNode[] = []
  let pending = ''
  // `split` with one capture group puts each match at an odd index.
  text.split(ARTICLE_NUMBER).forEach((part, i) => {
    if (i % 2 === 0 || part === self) {
      pending += part
      return
    }
    if (pending) parts.push(pending)
    pending = ''
    parts.push(
      <Link key={i} to={`/kb/${part}`} className="text-primary underline">
        {part}
      </Link>,
    )
  })
  if (pending || parts.length === 0) parts.push(pending)
  return parts
}
