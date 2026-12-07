import { describe, expect, it } from 'vitest'
import { documentStrings, LEGAL_DOCUMENTS, LEGAL_LINKS, type Inline, type LegalDocument } from '@/lib/legal-content'

const SLUGS = ['privacy', 'terms', 'content-policy'] as const
const ids = (doc: LegalDocument) => doc.sections.map((s) => s.id)

function links(doc: LegalDocument): { text: string; to: string }[] {
  const of = (i: Inline) => (typeof i === 'string' ? [] : i.filter((s) => typeof s !== 'string'))
  return [
    ...doc.summary.flatMap(of),
    ...doc.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'p' ? of(b.text) : b.items.flatMap(of)))),
  ]
}

function sectionText(doc: LegalDocument, id: string): string {
  const section = doc.sections.find((s) => s.id === id)
  if (!section) throw new Error(`no section ${id}`)
  return documentStrings({ ...doc, title: '', summary: [], sections: [section] }).join(' ')
}

/** The routed paths the legal module may link to (AC-011-1's three, checked against the app in LegalPage.test.tsx). */
// Legal routes, plus Your account, which the Privacy Policy and Terms link (CHG-033). All are in ROUTES (AC-011-4).
const LEGAL_PATHS = ['/legal/privacy', '/legal/terms', '/legal/content-policy', '/account']

describe('legal content', () => {
  it('AC-011-4: every document has a title, an ISO updated date, a summary and well-formed, unique section ids', () => {
    expect(Object.keys(LEGAL_DOCUMENTS).sort()).toEqual([...SLUGS].sort())
    for (const slug of SLUGS) {
      const doc = LEGAL_DOCUMENTS[slug]
      expect(doc.title).not.toBe('')
      expect(doc.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Date(`${doc.updated}T00:00:00Z`).toISOString().slice(0, 10)).toBe(doc.updated)
      expect(doc.sections.length).toBeGreaterThan(0)
      for (const s of doc.sections) {
        expect(s.id).toMatch(/^[a-z][a-z0-9-]*$/)
        expect(s.heading).not.toBe('')
        expect(s.blocks.length).toBeGreaterThan(0)
      }
      expect(new Set(ids(doc)).size).toBe(doc.sections.length)
    }
  })

  it('AC-011-4: every link is an internal path with no // and no :, to a legal route', () => {
    for (const slug of SLUGS) {
      for (const link of links(LEGAL_DOCUMENTS[slug])) {
        expect(link.to.startsWith('/')).toBe(true)
        expect(link.to).not.toContain('//')
        expect(link.to).not.toContain(':')
        expect(LEGAL_PATHS).toContain(link.to.split('#')[0])
        expect(link.text).not.toBe('')
      }
    }
  })

  it('AC-011-9: LEGAL_LINKS lists the three documents in footer order', () => {
    expect(LEGAL_LINKS.map((l) => [l.label, l.to])).toEqual([
      ['Privacy Policy', '/legal/privacy'],
      ['Terms of Use', '/legal/terms'],
      ['Content Policy', '/legal/content-policy'],
    ])
    for (const l of LEGAL_LINKS) expect(LEGAL_DOCUMENTS[l.slug].title).toBe(l.label)
  })

  it('AC-011-5: the Privacy Policy has its sections in order', () => {
    expect(LEGAL_DOCUMENTS.privacy.title).toBe('Privacy Policy')
    expect(ids(LEGAL_DOCUMENTS.privacy)).toEqual([
      'who-we-are',
      'what-we-store',
      'cookies',
      'who-can-see-it',
      'moderation',
      'retention',
      'other-companies',
      'your-choices',
      'changes',
      'contact',
    ])
  })

  it('AC-011-5: the Privacy Policy pins the cookie names and the 8-hour, 1-hour, 10-minute, 30-day and 400-day figures', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const cookies = sectionText(doc, 'cookies')
    expect(cookies).toContain('hhd_session')
    expect(cookies).toContain('hhd_login')
    expect(cookies).toContain('8 hours after you sign in')
    expect(cookies).toContain('after 1 hour without a request')
    expect(cookies).toContain('up to 10 minutes')
    expect(cookies).toMatch(/no cookie banner/)
    const retention = sectionText(doc, 'retention')
    expect(retention).toContain('Chats: 30 days after your last message')
    expect(retention).toContain('400 days')
    expect(retention).toContain('30 days after the decision')
    expect(retention).toContain('never the text itself')
    expect(sectionText(doc, 'what-we-store')).toContain('uses your email address as your name')
    expect(sectionText(doc, 'who-can-see-it')).toContain('they don’t see your name')
    // CHG-028 replaced the "no text you write is sent to another company" pin: the checks now use two companies.
    expect(sectionText(doc, 'other-companies')).not.toContain('no text you write is sent to another company')
    expect(sectionText(doc, 'your-choices')).toContain('within 30 days')
  })

  it('AC-011-5: no Privacy Policy string outside the contact section mentions contacting us', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const rest = documentStrings({ ...doc, sections: doc.sections.filter((s) => s.id !== 'contact') })
    for (const s of rest) expect(s).not.toMatch(/contact|ask us|get in touch/i)
  })

  it('AC-011-6: the Terms of Use has its sections in order', () => {
    expect(LEGAL_DOCUMENTS.terms.title).toBe('Terms of Use')
    expect(ids(LEGAL_DOCUMENTS.terms)).toEqual([
      'about',
      'accounts',
      'your-content',
      'moderation',
      'acceptable-use',
      'no-warranty',
      'changes',
    ])
    expect(sectionText(LEGAL_DOCUMENTS.terms, 'moderation')).not.toContain('no appeal process')
  })

  it('AC-011-7: the Content Policy has its sections in order, six rejected kinds, three held reasons and no appeals', () => {
    const doc = LEGAL_DOCUMENTS['content-policy']
    expect(doc.title).toBe('Content Policy')
    expect(ids(doc)).toEqual(['scope', 'real-people', 'not-allowed', 'held', 'public', 'appeals', 'changes'])
    const list = (id: string) => {
      const b = doc.sections.find((s) => s.id === id)?.blocks.find((x) => x.kind === 'ul')
      return b?.kind === 'ul' ? b.items : []
    }
    expect(list('not-allowed')).toHaveLength(6)
    expect(list('held')).toHaveLength(3)
    expect(sectionText(doc, 'appeals')).toContain('you can appeal once')
  })

  it('AC-011-7: the appeals section says rejected text is deleted 30 days after the decision', () => {
    const appeals = sectionText(LEGAL_DOCUMENTS['content-policy'], 'appeals')
    expect(appeals).toContain('for 30 days after the decision.')
  })

  it('AC-011-8: no string has !, <, >, three dots or a straight double quote, and each summary has 3 to 5 bullets', () => {
    for (const slug of SLUGS) {
      const doc = LEGAL_DOCUMENTS[slug]
      for (const s of documentStrings(doc)) {
        expect(s).not.toMatch(/[!<>"]|\.\.\./)
        expect(s).not.toContain('…')
      }
      for (const l of links(doc)) expect(l.to).not.toMatch(/[!<>"]/)
      expect(doc.summary.length).toBeGreaterThanOrEqual(3)
      expect(doc.summary.length).toBeLessThanOrEqual(5)
    }
  })
})

describe('CHG-027 appeals in the legal text', () => {
  it('AC-011-5: the Privacy Policy says how to download your data and delete your account (CHG-033)', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const choices = sectionText(doc, 'your-choices')
    expect(choices).not.toContain('can’t yet delete')
    expect(choices).toContain(', as a JSON file: your account details')
    expect(choices).toContain('. You sign in again first. Then:')
    expect(choices).toContain('within 30 days')
    expect(sectionText(doc, 'retention')).toContain('Your account type: until you delete your account.')
    expect(sectionText(doc, 'retention')).toContain('Records of downloads of your data: 1 hour.')
    expect(sectionText(doc, 'what-we-store')).toContain('When you download your data, we record when, for an hour')
    expect(links(doc)).toContainEqual({ text: 'Your account', to: '/account' })
  })

  it('AC-011-6: the Terms say you can delete your account and published content stays without your name (CHG-033)', () => {
    const doc = LEGAL_DOCUMENTS.terms
    expect(sectionText(doc, 'accounts')).toContain('You can delete your account at any time, from ')
    expect(sectionText(doc, 'your-content')).toContain('for as long as the site runs, including after you delete your account.')
  })

  it('AC-011-5: the Privacy Policy covers what an appeal stores, who sees it and how long it is kept', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    expect(sectionText(doc, 'what-we-store')).toContain('appeals, and chat messages')
    expect(sectionText(doc, 'retention')).toContain('Appeal reasons:')
    expect(sectionText(doc, 'retention')).toContain('isn’t deleted while the appeal is open')
  })
  it('AC-011-6: the Terms moderation section links the Content Policy for appeals', () => {
    expect(sectionText(LEGAL_DOCUMENTS.terms, 'moderation')).toContain('You can appeal a rejection, takedown, or edit once')
  })
  it('AC-011-7: the Content Policy appeals section describes appeals', () => {
    const appeals = sectionText(LEGAL_DOCUMENTS['content-policy'], 'appeals')
    expect(appeals).toContain('you can appeal once')
    expect(appeals).toContain('can’t be appealed')
    expect(LEGAL_DOCUMENTS['content-policy'].summary).toHaveLength(5)
  })
})

describe('CHG-028 the real classifier in the legal text', () => {
  it('AC-011-5: the Privacy Policy names both companies, what they receive, and that checked content is public', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const other = sectionText(doc, 'other-companies')
    expect(other).toContain('OpenAI, in the United States')
    expect(other).toContain('TypeSafe AI, in the United States')
    expect(other).toContain('We don’t send your name, email address, or account ID')
    expect(other).toContain('isn’t sent to TypeSafe')
    // CHG-029 replaced this sentence (AC-011-5, modified).
    expect(other).not.toContain('no chat text is sent to another company')
    expect(other).toContain('We don’t sell your information or share it for advertising')
    expect(doc.summary.join(' ')).toContain('pass our automatic check are public')
    expect(sectionText(doc, 'who-can-see-it')).toContain('once one passes the automatic check')
    expect(sectionText(doc, 'moderation')).toContain('named under Other companies')
  })
  it('AC-011-6: the Terms moderation section links the Privacy Policy for the outside services', () => {
    const terms = LEGAL_DOCUMENTS.terms
    expect(sectionText(terms, 'moderation')).toContain('using the outside services named in the')
    const section = terms.sections.find((s) => s.id === 'moderation')!
    expect(links({ ...terms, sections: [section] })).toContainEqual({ text: 'Privacy Policy', to: '/legal/privacy' })
  })
  it('AC-011-7: the Content Policy public section says checked content is public right away', () => {
    expect(sectionText(LEGAL_DOCUMENTS['content-policy'], 'public')).toContain('are public right away')
  })
})

describe('CHG-029 the real chat backend in the legal text', () => {
  it('AC-011-5: the Privacy Policy names OpenRouter, the hosts, and what chat sends', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const other = sectionText(doc, 'other-companies')
    expect(other).toContain('OpenRouter, in the United States')
    expect(other).toContain('keeping no prompts or replies')
    expect(other).toContain('We don’t send your name, email address, or account ID')
    expect(other).not.toContain('no chat text is sent to another company')
    expect(doc.summary.join(' ')).toContain('An AI model at another company writes')
  })

  it('AC-011-5 the Privacy Policy says what Knowledge Base matching sends', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    expect(sectionText(doc, 'what-we-store')).toContain(
      'While you write a ticket, we send its summary to our own server to find matching Knowledge Base articles. We don’t keep it, log it, or send it to anyone else.',
    )
    expect(doc.updated).toBe('2026-12-07')
  })

  it('AC-011-5 the Privacy Policy says who reads internal notes', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const text = sectionText(doc, 'who-can-see-it')
    expect(text).toContain('Agents can add internal notes to a ticket.')
    expect(text).toContain('The person who filed the ticket doesn’t see them, unless they’re a Moderator or Admin.')
    expect(text).toContain('Agents, Moderators and Admins do, and anyone who signs in can choose to be an Agent, unless an Admin has turned Agent off for their account.')
    expect(text).toContain('Notes are never public.')
    expect(text).toContain('They’re checked, kept and deleted like replies.')
    expect(doc.updated).toBe('2026-12-07')
  })

  it('AC-011-6: the Terms say chat replies are written by an AI model', () => {
    expect(sectionText(LEGAL_DOCUMENTS.terms, 'about')).toContain('written by an AI model')
  })
})

describe('CHG-032 the account type in the legal text', () => {
  it('CHG-032 the Privacy Policy covers the account type, its record and Agents', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    expect(sectionText(doc, 'what-we-store')).toContain('you choose whether you’re a User or an Agent')
    expect(sectionText(doc, 'what-we-store')).toContain('a record of each time you change it')
    expect(sectionText(doc, 'who-can-see-it')).toContain('Agents see it without your name')
    expect(sectionText(doc, 'who-can-see-it')).toContain('Anyone who signs in can choose to be an Agent, unless an Admin has turned Agent off for their account.')
    expect(sectionText(doc, 'who-can-see-it')).toContain('Only Moderators and Admins see your name on it.')
    expect(sectionText(doc, 'who-can-see-it')).not.toContain('Help desk staff (Agents, Moderators, and Admins) see it with your name.')
    expect(sectionText(doc, 'retention')).toContain('Your account type: until you delete your account. The record of each change: 90 days')
    expect(doc.updated).toBe('2026-12-07')
  })
})

describe('CHG-035 the seed generator in the legal text', () => {
  it('CHG-035 the Terms say some tickets are written by an AI model (AC-011-6)', () => {
    const about = sectionText(LEGAL_DOCUMENTS.terms, 'about')
    expect(about).toContain(
      'The agents’ chat replies, the suggested fixes on Submit a Ticket, and some of the tickets and replies you’ll see in the Ticket Queue are written by an AI model and checked before they’re shown.',
    )
    expect(about).toContain('They can be wrong, and they aren’t advice.')
    expect(LEGAL_DOCUMENTS.terms.updated).toBe('2026-12-06')
  })
})

describe('CHG-036 suggested fixes in the legal text', () => {
  it('CHG-036 the Privacy Policy says what suggested fixes send (AC-011-5)', () => {
    const all = documentStrings(LEGAL_DOCUMENTS.privacy).join('\n')
    expect(all).toContain('An AI model at another company writes the agents’ replies and the suggested fixes on Submit a Ticket.')
    expect(all).toContain('To suggest fixes while you write a ticket, we send its type and summary, before you submit it, to the same two companies')
    expect(all).toContain('We don’t send the description, the affected human, your name, email address, or account ID.')
    expect(all).toContain('We don’t keep the summary or the suggestions')
    const others = sectionText(LEGAL_DOCUMENTS.privacy, 'other-companies')
    expect(others.indexOf('To suggest fixes')).toBeLessThan(others.indexOf('We don’t sell your information'))
    expect(LEGAL_DOCUMENTS.privacy.updated).toBe('2026-12-07')
  })

  it('CHG-036 the Terms say suggested fixes are written by an AI model (AC-011-6)', () => {
    expect(sectionText(LEGAL_DOCUMENTS.terms, 'about')).toContain('the suggested fixes on Submit a Ticket')
  })
})

describe('CHG-041 turning a chat into a ticket in the legal text', () => {
  it('CHG-041 the Privacy Policy says a chat becomes a ticket only when you submit it (AC-011-5)', () => {
    const who = sectionText(LEGAL_DOCUMENTS.privacy, 'who-can-see-it')
    expect(who).toContain(
      'Chats: only you. Chats aren’t moderated, published, or shown to staff. If you choose Turn into a ticket, your own messages are copied into a new ticket form, and they become part of a ticket only if you submit it. Then they’re checked and shown like any other ticket.',
    )
    expect(LEGAL_DOCUMENTS.privacy.updated).toBe('2026-12-07')
  })
})

describe('Issue #111 the copied chat summary in the legal text', () => {
  it('AC-011-5 the Privacy Policy says the copied summary is sent for suggested fixes and KB matches while the form is open', () => {
    const who = sectionText(LEGAL_DOCUMENTS.privacy, 'who-can-see-it')
    expect(who).toContain(
      'Then they’re checked and shown like any other ticket. While that form is open, the copied summary is sent for suggested fixes and Knowledge Base matches, as it would be if you typed it.',
    )
    expect(LEGAL_DOCUMENTS.privacy.updated).toBe('2026-12-07')
  })
})

describe('CHG-045 This fixed it in the legal text', () => {
  it('AC-011-5 the Privacy Policy says This fixed it counts as a yes', () => {
    const cookies = sectionText(LEGAL_DOCUMENTS.privacy, 'cookies')
    expect(cookies).toContain(
      'If you press “This fixed it” on an article while submitting a ticket or in the chat, it counts as a yes to “Was this helpful?” for that article, and your browser remembers it in the same storage. Nothing from your unsent ticket or your chat is sent with it. We store only the count, not who voted.',
    )
  })
})

describe('CHG-047 Agent access in the legal text', () => {
  it('AC-011-5 the Privacy Policy says an Admin can turn off Agent and what’s kept', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const store = sectionText(doc, 'what-we-store')
    expect(store).toContain('An Admin can turn off Agent for an account.')
    expect(store).toContain('the reason the Admin gave, which Admin did it, and when')
    expect(store).toContain('for 90 days, even if you delete your account')
    expect(store).toContain('You aren’t shown the reason, and it isn’t in your download.')
    expect(sectionText(doc, 'who-can-see-it')).toContain('unless an Admin has turned Agent off for their account')
    expect(sectionText(doc, 'retention')).toContain('That an Admin turned off Agent for your account')
    expect(sectionText(doc, 'your-choices')).toContain('If an Admin turned off Agent for your account, that is deleted at once.')
  })
})

describe('CHG-050 state changes in the legal text', () => {
  it('AC-011-5 the policy mentions state changes and who sees them', () => {
    const text = JSON.stringify(LEGAL_DOCUMENTS)
    expect(text).toContain('We also store what you write and when, when you change a ticket’s state')
    expect(text).toContain(
      'When you change a ticket’s state, anyone who can read the ticket sees the change, marked Agent or Requester. Moderators and Admins also see your name.',
    )
  })
})

describe('Privacy Policy notifications (CHG-051)', () => {
  it('AC-011-5 the policy says what notifications are, who sees them and how long read marks are kept', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const section = (id: string) => JSON.stringify(doc.sections.find((s) => s.id === id))
    expect(section('what-we-store')).toContain(
      'When someone replies to your ticket, changes its state, or a Moderator decides on something you wrote, you see it under Notifications for 30 days.',
    )
    // CHG-058 put the assignee sentence between these two (AC-011-5 as modified).
    expect(section('what-we-store')).toContain('We don’t store notifications')
    expect(section('what-we-store')).toContain('we store which ones you’ve read, and when.')
    expect(section('who-can-see-it')).toContain('Notifications: only you. They say what happened and to which ticket, never who did it.')
    expect(section('retention')).toContain('Which notifications you’ve read: 30 days.')
    expect(section('your-choices')).toContain('chat usage records, ticket assignments, and which notifications you’ve read')
    expect(section('your-choices')).toContain('the record of which notifications you’ve read')
  })
})

describe('Privacy Policy theme choice (CHG-055)', () => {
  it('AC-011-5 the Privacy Policy says the theme choice stays in the browser', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const cookies = doc.sections.find((s) => s.id === 'cookies')
    const list = cookies?.blocks.find((b) => b.kind === 'ul')
    expect(list && 'items' in list ? list.items.at(-1) : undefined).toBe(
      'If you switch between the light and dark themes, your browser remembers your choice in its own storage, until you switch back to your device’s setting. It isn’t sent to us.',
    )
    expect(JSON.stringify(cookies)).toContain('These are needed for the site to work, so there’s no cookie banner.')
  })

  it('AC-011-5 the Privacy Policy says the / shortcut choice stays in the browser', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const cookies = doc.sections.find((s) => s.id === 'cookies')
    const list = cookies?.blocks.find((b) => b.kind === 'ul')
    const items = list && 'items' in list ? list.items : []
    expect(items.at(-2)).toBe(
      'If you turn off the / shortcut for search, your browser remembers that in its own storage, until you turn it back on. It isn’t sent to us.',
    )
    expect(items.at(-1)).toContain('light and dark themes')
    expect(doc.updated).toBe('2026-12-07')
  })

  it('AC-011-5 the policy mentions ticket assignments, who sees them, the download and deletion', () => {
    const privacy = LEGAL_DOCUMENTS.privacy
    const text = documentStrings(privacy).join(' ')
    expect(text).toContain('when you change a ticket’s state, and when you assign a ticket to yourself or unassign it')
    expect(text).toContain(
      'When you assign a ticket to yourself, anyone who can read the ticket sees that an Agent is assigned, and when. Moderators and Admins also see your name.',
    )
    expect(text).toContain('ticket assignments')
    expect(text).toContain('Tickets assigned to you are unassigned at once.')
  })
})

describe('Privacy Policy assignee notifications (CHG-058)', () => {
  it('AC-011-5 the policy says assignees are notified, take-overs name no one, and what\'s stored and erased', () => {
    const privacy = LEGAL_DOCUMENTS.privacy
    const section = (id: string) => JSON.stringify(privacy.sections.find((s) => s.id === id))
    expect(section('what-we-store')).toContain(
      'When someone replies to your ticket, changes its state, or a Moderator decides on something you wrote, you see it under Notifications for 30 days. If a ticket is assigned to you, you also see when the requester or another Agent replies to it or changes its state, and when another Agent takes it over from you.',
    )
    expect(section('what-we-store')).toContain(
      'and when you assign a ticket to yourself or unassign it (if you take one over, we also store which account held it before):',
    )
    expect(section('who-can-see-it')).toContain(
      'Moderators and Admins also see your name. If you take over a ticket from another Agent, they’re told that an Agent took it over, never who.',
    )
    expect(section('who-can-see-it')).toContain('Notifications: only you. They say what happened and to which ticket, never who did it.')
    expect(section('your-choices')).toContain(
      'Tickets assigned to you are unassigned at once. Records of tickets taken over from you no longer point to your account.',
    )
    expect(privacy.updated).toBe('2026-12-07')
  })
})

describe('Moderation edits in the legal text (CHG-061)', () => {
  it('AC-011-5 the Privacy Policy covers moderator edits', () => {
    const privacy = LEGAL_DOCUMENTS.privacy
    const moderation = sectionText(privacy, 'moderation')
    expect(moderation).toContain(
      'For each Moderator decision we keep the decision, the Moderator’s name, and an optional note. If a Moderator removes part of something you wrote before publishing it, we keep your original text, the reason, and which Moderator edited it.',
    )
    const who = sectionText(privacy, 'who-can-see-it')
    const edited =
      'Edited content: anyone who can read it sees that a Moderator edited it, and where text was removed. Only you, Moderators, and Admins see why, and your original text.'
    expect(who).toContain(edited)
    expect(who.indexOf('Content that hasn’t passed review')).toBeLessThan(who.indexOf(edited))
    const retention = sectionText(privacy, 'retention')
    const original =
      'Your original text, when a Moderator edited what you wrote: deleted 30 days after the edit. If you appeal, it isn’t deleted while the appeal is open, and if the edit stands, it’s deleted 30 days after the appeal is decided. If the content is taken down, it’s deleted 30 days after the take-down, or 30 days after an appeal puts it back.'
    expect(retention).toContain(original)
    expect(retention.indexOf('Rejected and taken-down tickets')).toBeLessThan(retention.indexOf(original))
    const choices = sectionText(privacy, 'your-choices')
    expect(choices).toContain('with the result of each moderation check and decision on your content, and your original text where a Moderator edited it.')
    expect(choices).toContain(
      'Rejected and taken-down content has its text deleted at once. Where a Moderator edited something you wrote, your original text is deleted at once too.',
    )
    expect(choices).toContain('If you were a Moderator, your decisions, edits, and notes stay, without your name.')
    expect(privacy.updated).toBe('2026-12-07')
  })

  it('AC-011-6 the Terms mention edits', () => {
    const moderation = sectionText(LEGAL_DOCUMENTS.terms, 'moderation')
    expect(moderation).toContain('We may hold, reject, edit, or take down any content')
    expect(moderation).toContain('You can appeal a rejection, takedown, or edit once')
    expect(LEGAL_DOCUMENTS.terms.updated).toBe('2026-12-06')
  })

  it('AC-011-7 the Content Policy explains edits and their appeal', () => {
    const policy = LEGAL_DOCUMENTS['content-policy']
    const held = sectionText(policy, 'held')
    const edit =
      'Instead of rejecting held content, a Moderator may remove the part that breaks this policy, or your personal details, and publish the rest. They only remove text: each removed part reads [removed], and the content is marked “Edited by a moderator”. You see why, and your original text, for 30 days.'
    expect(held).toContain(edit)
    expect(held.indexOf('Held content is visible only')).toBeLessThan(held.indexOf(edit))
    const appeals = sectionText(policy, 'appeals')
    expect(appeals).toContain('wasn’t approved or was taken down, or if a Moderator edited it, you can appeal once,')
    expect(appeals).toContain('If you appeal an edit, a Moderator who didn’t make it, or an Admin, either restores your original text or keeps the edit.')
    expect(policy.summary).toHaveLength(5)
    expect(policy.updated).toBe('2026-12-06')
  })
})

describe('CHG-073 This fixed it in the chat in the legal text', () => {
  it('AC-011-5 the Privacy Policy says This fixed it in the chat sends nothing from the chat', () => {
    const doc = LEGAL_DOCUMENTS.privacy
    const cookies = doc.sections.find((s) => s.id === 'cookies')!
    const items = cookies.blocks.flatMap((b) => (b.kind === 'ul' ? b.items : []))
    const i = items.indexOf(
      'If you press “This fixed it” on an article while submitting a ticket or in the chat, it counts as a yes to “Was this helpful?” for that article, and your browser remembers it in the same storage. Nothing from your unsent ticket or your chat is sent with it. We store only the count, not who voted.',
    )
    // Same place: after the "Was this helpful?" bullet, before the / shortcut and theme bullets.
    expect(i).toBeGreaterThan(-1)
    expect(items[i - 1]).toMatch(/^If you answer “Was this helpful\?”/)
    expect(items[i + 1]).toMatch(/^If you turn off the \/ shortcut/)
    expect(sectionText(doc, 'cookies')).not.toContain('while submitting a ticket, it counts')
    expect(doc.updated).toBe('2026-12-07')
  })
})
