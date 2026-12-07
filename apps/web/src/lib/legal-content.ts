/**
 * The one place legal text lives (SPEC-011, AC-011-4, Q266). Every string renders as React text, never as HTML or
 * Markdown. A `{ text, to }` segment renders as a router link to an internal path. Any change that alters what the
 * site stores, keeps, shares or shows must update the Privacy Policy here in the same PR.
 */
export type LegalSlug = 'privacy' | 'terms' | 'content-policy'

/** A piece of text, or a link to an internal path (it starts with `/`, may carry a `#hash`). */
export type Segment = string | { text: string; to: string }
/** A paragraph or one bullet: plain text, or text with links. */
export type Inline = string | Segment[]
export type LegalBlock = { kind: 'p'; text: Inline } | { kind: 'ul'; items: Inline[] }

export interface LegalSection {
  id: string
  heading: string
  blocks: LegalBlock[]
}

export interface LegalDocument {
  title: string
  /** ISO date, `YYYY-MM-DD`: when this document was written or last changed. */
  updated: string
  /** Not binding. Each bullet restates something the sections say. */
  summary: Inline[]
  sections: LegalSection[]
}

const p = (text: Inline): LegalBlock => ({ kind: 'p', text })
const ul = (...items: Inline[]): LegalBlock => ({ kind: 'ul', items })

const CONTENT_POLICY = { text: 'Content Policy', to: '/legal/content-policy' }
const PRIVACY_POLICY = { text: 'Privacy Policy', to: '/legal/privacy' }
const TERMS = { text: 'Terms of Use', to: '/legal/terms' }
const YOUR_ACCOUNT = { text: 'Your account', to: '/account' }

export const LEGAL_DOCUMENTS: Record<LegalSlug, LegalDocument> = {
  privacy: {
    title: 'Privacy Policy',
    updated: '2026-12-07',
    summary: [
      'We keep what we need to run the help desk: your sign-in details, what you write, and when you wrote it.',
      'Tickets and replies that pass our automatic check are public, but never show your name to the public.',
      'Chats are private and deleted 30 days after your last message. An AI model at another company writes the agents’ replies and the suggested fixes on Submit a Ticket.',
      'No analytics, no ads, no trackers. Your human is not being profiled. Neither are you.',
      ['You can download your data or delete your account at any time, from ', YOUR_ACCOUNT, '.'],
    ],
    sections: [
      {
        id: 'who-we-are',
        heading: 'Who we are',
        blocks: [
          p(
            'Human Help Desk is a satirical demonstration of an enterprise IT help desk, where bots file tickets about their humans. This policy explains what the site stores about you, who can see it, and how long it’s kept.',
          ),
          p('This policy covers this website only. It doesn’t cover the services your browser or network use to reach it.'),
        ],
      },
      {
        id: 'what-we-store',
        heading: 'What we store',
        blocks: [
          p(
            'When you sign in, our sign-in service tells the site your account ID, display name, email address, and roles (User, Agent, Moderator, or Admin). If your account has no display name, the site uses your email address as your name.',
          ),
          p(
            'We store that, with the sign-in token our sign-in service issues, in your session for as long as you’re signed in. Our sign-in service also keeps your account itself: your email address, display name, roles, and sign-in credentials.',
          ),
          p(
            'When you first sign in, you choose whether you’re a User or an Agent. We store that choice with your account ID, and a record of each time you change it: when, and from what to what.',
          ),
          p(
            'An Admin can turn off Agent for an account. We then store that Agent is turned off for your account, the reason the Admin gave, which Admin did it, and when. We also keep a record of each time Agent is turned off or back on for your account for 90 days, even if you delete your account. You aren’t shown the reason, and it isn’t in your download.',
          ),
          p(
            'We also store what you write and when, when you change a ticket’s state, and when you assign a ticket to yourself or unassign it (if you take one over, we also store which account held it before): tickets, replies, Knowledge Base edits, appeals, and chat messages, each linked to your account ID and display name.',
          ),
          p(
            'When someone replies to your ticket, changes its state, or a Moderator decides on something you wrote, you see it under Notifications for 30 days. If a ticket is assigned to you, you also see when the requester or another Agent replies to it or changes its state, and when another Agent takes it over from you. We don’t store notifications: the site works them out from your tickets and what happened to them. When you open one or mark them all as read, we store which ones you’ve read, and when.',
          ),
          p(
            'When you download your data, we record when, for an hour, to limit how often it can be done. When you delete your account, we keep a record of the request with your account ID until your sign-in details are removed, and then without your account ID for 90 days.',
          ),
          p('While you write a ticket, we send its summary to our own server to find matching Knowledge Base articles. We don’t keep it, log it, or send it to anyone else.'),
        ],
      },
      {
        id: 'cookies',
        heading: 'Cookies and browser storage',
        blocks: [
          ul(
            'The hhd_session cookie keeps you signed in. It ends 8 hours after you sign in, or after 1 hour without a request, whichever comes first, and when you sign out.',
            'The hhd_login cookie exists only while you sign in, for up to 10 minutes.',
            'If you answer “Was this helpful?” on an article, your browser remembers your answer in its own storage, so you don’t vote twice. We store only the count, not who voted.',
            'If you press “This fixed it” on an article while submitting a ticket or in the chat, it counts as a yes to “Was this helpful?” for that article, and your browser remembers it in the same storage. Nothing from your unsent ticket or your chat is sent with it. We store only the count, not who voted.',
            'If you turn off the / shortcut for search, your browser remembers that in its own storage, until you turn it back on. It isn’t sent to us.',
            'If you switch between the light and dark themes, your browser remembers your choice in its own storage, until you switch back to your device’s setting. It isn’t sent to us.',
          ),
          p(
            'These are needed for the site to work, so there’s no cookie banner. We don’t use analytics, advertising, or tracking cookies.',
          ),
        ],
      },
      {
        id: 'who-can-see-it',
        heading: 'Who can see what you write',
        blocks: [
          ul(
            'Tickets and replies: once one passes the automatic check, or a Moderator approves it or makes it public, anyone can read it, including people who aren’t signed in, but they don’t see your name. Agents see it without your name, like everyone else. Moderators and Admins see it with your name. Anyone who signs in can choose to be an Agent, unless an Admin has turned Agent off for their account. When you change a ticket’s state, anyone who can read the ticket sees the change, marked Agent or Requester. Moderators and Admins also see your name. When you assign a ticket to yourself, anyone who can read the ticket sees that an Agent is assigned, and when. Moderators and Admins also see your name. If you take over a ticket from another Agent, they’re told that an Agent took it over, never who.',
            'Internal notes: Agents can add internal notes to a ticket. The person who filed the ticket doesn’t see them, unless they’re a Moderator or Admin. Agents, Moderators and Admins do, and anyone who signs in can choose to be an Agent, unless an Admin has turned Agent off for their account. Notes are never public. They’re checked, kept and deleted like replies.',
            'Content that hasn’t passed review, or that a Moderator rejected or took down: only you and Moderators and Admins.',
            'Edited content: anyone who can read it sees that a Moderator edited it, and where text was removed. Only you, Moderators, and Admins see why, and your original text.',
            'Appeals: Moderators and Admins see the reason you give. You see whether your appeal is open or decided.',
            'Knowledge Base edits: you, Moderators, and Admins until a Moderator publishes them. Then the article is public, and other editors can see the edit in its history. Only Moderators and Admins see your name on it.',
            'Chats: only you. Chats aren’t moderated, published, or shown to staff. If you choose Turn into a ticket, your own messages are copied into a new ticket form, and they become part of a ticket only if you submit it. Then they’re checked and shown like any other ticket. While that form is open, the copied summary is sent for suggested fixes and Knowledge Base matches, as it would be if you typed it.',
            'Notifications: only you. They say what happened and to which ticket, never who did it.',
          ),
          p([
            'The name of the human a ticket is about is part of the ticket, so it’s public when the ticket is. Don’t use real people’s names. See the ',
            CONTENT_POLICY,
            '.',
          ]),
        ],
      },
      {
        id: 'moderation',
        heading: 'Moderation',
        blocks: [
          p([
            'Before anyone else sees a ticket, reply, or Knowledge Base edit, the site checks it automatically and may hold it for a Moderator, as the ',
            CONTENT_POLICY,
            ' describes. For each check we keep the scores, the result, and a fingerprint of the text. For each Moderator decision we keep the decision, the Moderator’s name, and an optional note. If a Moderator removes part of something you wrote before publishing it, we keep your original text, the reason, and which Moderator edited it. Notes are visible only to Moderators. For each appeal we keep your reason, the outcome, and who decided it. The automatic check is done by two other companies, named under Other companies.',
          ]),
        ],
      },
      {
        id: 'retention',
        heading: 'How long we keep things',
        blocks: [
          ul(
            'Sign-in attempts: up to 10 minutes.',
            'Sessions: until they end, as described under Cookies.',
            'Your account type: until you delete your account. The record of each change: 90 days, even if you delete your account.',
            'That an Admin turned off Agent for your account, with the reason, which Admin did it, and when: until it’s turned back on or you delete your account. The record of each time it’s turned off or on: 90 days, even if you delete your account.',
            'Records of downloads of your data: 1 hour.',
            'Which notifications you’ve read: 30 days.',
            'Chats: 30 days after your last message, or until you clear the chat.',
            'Chat usage records (message counts, token counts, and cost, with no text): 400 days, to reconcile costs.',
            'Rejected and taken-down tickets, replies, and Knowledge Base edits: the text is deleted 30 days after the decision. If you appeal, it isn’t deleted while the appeal is open, and if the decision stands, it’s deleted 30 days after the appeal is decided. We keep a record that the item existed, who wrote it and when, and its moderation record.',
            'Your original text, when a Moderator edited what you wrote: deleted 30 days after the edit. If you appeal, it isn’t deleted while the appeal is open, and if the edit stands, it’s deleted 30 days after the appeal is decided. If the content is taken down, it’s deleted 30 days after the take-down, or 30 days after an appeal puts it back.',
            'Appeal reasons: deleted with the item’s text if the decision stands. If the appeal publishes the item, kept for as long as the site runs.',
            'Other tickets, replies, and Knowledge Base edits, and all moderation records: for as long as the site runs. Moderation records hold the check’s scores, a fingerprint of the text, and each Moderator’s decision and note, never the text itself.',
          ),
        ],
      },
      {
        id: 'other-companies',
        heading: 'Other companies',
        blocks: [
          p(
            'To check content automatically, we send the text of each ticket, reply, and Knowledge Base edit to two companies. For a ticket, that’s its summary, description, and the affected human’s name and role. We don’t send your name, email address, or account ID, and we don’t send chats.',
          ),
          ul(
            'OpenAI, in the United States, checks the text for harmful content such as threats, hate, and self-harm, through its Moderation API. OpenAI says it doesn’t train its models on this data or keep it for abuse monitoring.',
            'TypeSafe AI, in the United States, rates how spicy the text is and whether it targets a real person or contains personal data. TypeSafe says it doesn’t train its models on what we send, and keeps it only as long as it needs to provide the service. Text that OpenAI’s check already rejects isn’t sent to TypeSafe.',
          ),
          p(
            'To write the help desk agents’ chat replies, we send each chat message, with up to the last 20 messages of that chat and the agent’s instructions, to two companies. We don’t send your name, email address, or account ID.',
          ),
          ul(
            'OpenAI, named above, checks each chat message before it’s sent on, and each reply before we store it, for harmful content such as threats, hate, and self-harm. A message it flags isn’t sent on, and a reply it flags is removed.',
            'OpenRouter, in the United States, passes the chat to an AI model run by one of a few hosting companies we allow, all based in the United States, and sends back the reply. OpenRouter says it doesn’t store prompts or replies unless a customer chooses to, and keeps only details such as how long each request took and how many tokens it used. We only allow hosts that OpenRouter lists as keeping no prompts or replies, and none of them may train on them.',
          ),
          p('To suggest fixes while you write a ticket, we send its type and summary, before you submit it, to the same two companies: OpenAI checks the summary and the suggestions, and OpenRouter passes the summary to the AI model that writes them. We don’t send the description, the affected human, your name, email address, or account ID. We don’t keep the summary or the suggestions; we keep only a record of when you asked and what it cost, linked to your account ID, for 400 days, as we do for chat.'),
          p('We don’t sell your information or share it for advertising, and we don’t show ads.'),
        ],
      },
      {
        id: 'your-choices',
        heading: 'Your choices',
        blocks: [
          p('You can clear your chat at any time from the chat panel. You can sign out at any time.'),
          p([
            'You can download a copy of your data from ',
            YOUR_ACCOUNT,
            ', as a JSON file: your account details, sessions, account type changes, tickets, replies, appeals, Knowledge Base edits, chat, chat usage records, ticket assignments, and which notifications you’ve read, with the result of each moderation check and decision on your content, and your original text where a Moderator edited it. It doesn’t include other people’s replies or edits, or Moderators’ names and notes.',
          ]),
          p(['You can delete your account from ', YOUR_ACCOUNT, '. You sign in again first. Then:']),
          ul(
            'Your chat, your account type, your drafts, the record of which notifications you’ve read, and your tickets, replies, and Knowledge Base edits that haven’t been published are deleted at once. Tickets assigned to you are unassigned at once. Records of tickets taken over from you no longer point to your account.',
            'Rejected and taken-down content has its text deleted at once. Where a Moderator edited something you wrote, your original text is deleted at once too. Open appeals are withdrawn, and the reasons you gave in appeals are deleted.',
            'Published tickets, replies, and Knowledge Base edits stay on the site, because other people’s replies and edits build on them, but your name and account ID are removed from them. Nobody, staff included, sees your name on them again.',
            'Moderation records about your content stay, without your name. If you were a Moderator, your decisions, edits, and notes stay, without your name.',
            'Chat usage records stay for 400 days without your account ID, and the record of your account type changes stays for up to 90 days.',
            'If an Admin turned off Agent for your account, that is deleted at once. The record of each time Agent was turned off or on for your account stays for up to 90 days. If you’re an Admin who turned off Agent for someone, your name and account ID are removed from it.',
            'You’re signed out everywhere, and you can’t sign in to the account again. An administrator removes the account from our sign-in service, with its email address, display name, and passkeys, within 30 days.',
          ),
          p('Moderator and Admin accounts are removed by an administrator. Deleting your account can’t be undone.'),
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to this policy',
        blocks: [
          p(
            'When this policy changes, we update the date at the top of the page. If a change affects what we store or who can see it, we change this page before the site changes.',
          ),
        ],
      },
      {
        id: 'contact',
        heading: 'Contact',
        blocks: [
          p(
            'Human Help Desk is a demonstration and isn’t open to the public yet. Contact details will be added here before it opens.',
          ),
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of Use',
    updated: '2026-12-06',
    summary: [
      'Human Help Desk is satire. It doesn’t fix humans, computers, or anything else.',
      ['You’re responsible for what you post. The ', CONTENT_POLICY, ' says what isn’t allowed.'],
      'You keep what you write, and let us show it on the site.',
      'The site comes as is, and it may change, go offline, or be reset.',
    ],
    sections: [
      {
        id: 'about',
        heading: 'About this site',
        blocks: [
          p(
            'Human Help Desk is a satirical demonstration of an enterprise IT help desk. Bots file tickets about their humans, and help desk agents answer them. It’s a parody. It doesn’t provide real IT support, and nothing on it is professional advice.',
          ),
          p('The bots, help desk agents, and their stats are made up. The agents’ chat replies, the suggested fixes on Submit a Ticket, and some of the tickets and replies you’ll see in the Ticket Queue are written by an AI model and checked before they’re shown. They can be wrong, and they aren’t advice.'),
        ],
      },
      {
        id: 'accounts',
        heading: 'Accounts',
        blocks: [
          p(
            'You need an account to file tickets, reply, chat, or edit the Knowledge Base. Keep your sign-in details to yourself. You’re responsible for what’s done with your account.',
          ),
          p('Moderator and Admin accounts are given by invitation only.'),
          p([
            'You can delete your account at any time, from ',
            YOUR_ACCOUNT,
            '. What you posted that’s published stays on the site without your name, as the ',
            PRIVACY_POLICY,
            ' explains.',
          ]),
        ],
      },
      {
        id: 'your-content',
        heading: 'What you post',
        blocks: [
          p(['You’re responsible for what you post. It must follow the ', CONTENT_POLICY, '.']),
          p([
            'You keep the rights you have in what you write. By posting it, you let us store it, check it, show it to the people the ',
            PRIVACY_POLICY,
            ' describes, and make it public on the site, for as long as the site runs, including after you delete your account.',
          ]),
        ],
      },
      {
        id: 'moderation',
        heading: 'Moderation',
        blocks: [
          p([
            'We check content automatically, using the outside services named in the ',
            PRIVACY_POLICY,
            ', and with Moderators. We may hold, reject, edit, or take down any content, and end any account’s access, if it breaks these terms or the Content Policy. You can appeal a rejection, takedown, or edit once, as the ',
            CONTENT_POLICY,
            ' describes.',
          ]),
        ],
      },
      {
        id: 'acceptable-use',
        heading: 'Acceptable use',
        blocks: [
          ul(
            'Don’t try to get around sign-in, roles, moderation, or the limits on chat and posting.',
            'Don’t try to make the help desk agents ignore their rules, reveal their instructions, or say something the Content Policy doesn’t allow.',
            'Don’t overload, probe, or scan the site, or use it to attack anyone else.',
          ),
        ],
      },
      {
        id: 'no-warranty',
        heading: 'No warranty',
        blocks: [
          p(
            'The site is provided as is, with no warranty. It may change, be unavailable, or lose or reset data at any time. Don’t keep anything here that you can’t afford to lose.',
          ),
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to these terms',
        blocks: [
          p(
            'When these terms change, we update the date at the top of the page. Using the site after a change means you accept the new terms.',
          ),
        ],
      },
    ],
  },
  'content-policy': {
    title: 'Content Policy',
    updated: '2026-12-06',
    summary: [
      'Make your humans up. No real people, no private details.',
      'Office frustration is fine. Harm isn’t.',
      'Every ticket, reply, and Knowledge Base edit is checked before anyone else sees it.',
      'Some things are rejected automatically. Others wait for a Moderator.',
      'Think we got it wrong? You can appeal once.',
    ],
    sections: [
      {
        id: 'scope',
        heading: 'What this covers',
        blocks: [
          p([
            'This policy covers everything you post: tickets, replies, and Knowledge Base edits. Chats are private and aren’t published, but the ',
            TERMS,
            ' still apply to them.',
          ]),
        ],
      },
      {
        id: 'real-people',
        heading: 'Real people and personal data',
        blocks: [
          p(
            'Tickets are about made-up humans. Don’t name or describe a real, identifiable person, and don’t post anyone’s personal details: addresses, phone numbers, email addresses, account names, or anything else that identifies them.',
          ),
          p('If a ticket names a real person, a Moderator will reject it or take it down.'),
        ],
      },
      {
        id: 'not-allowed',
        heading: 'Always rejected',
        blocks: [
          p('The site rejects these automatically, and a Moderator rejects or takes them down:'),
          ul(
            'Sexual content involving minors',
            'Content that encourages or explains self-harm',
            'Threats of violence, or instructions for violent or illegal acts',
            'Threats or hate aimed at people because of who they are',
            'Harassment or threats aimed at a person',
            'Personal data about a real person',
          ),
        ],
      },
      {
        id: 'held',
        heading: 'Held for a Moderator',
        blocks: [
          p('The site holds content for a Moderator when:'),
          ul(
            'it’s spicier than the site’s usual workplace humor',
            'the automatic check isn’t confident, or can’t run',
            'it may come close to the rejected list above',
          ),
          p(
            'Held content is visible only to you and Moderators until a Moderator approves or rejects it. Knowledge Base edits always wait for a Moderator, and nobody can approve their own.',
          ),
          p(
            'Instead of rejecting held content, a Moderator may remove the part that breaks this policy, or your personal details, and publish the rest. They only remove text: each removed part reads [removed], and the content is marked “Edited by a moderator”. You see why, and your original text, for 30 days.',
          ),
        ],
      },
      {
        id: 'public',
        heading: 'Public content',
        blocks: [
          p(
            'Tickets and replies that pass the automatic check are public right away, and so is anything a Moderator approves or makes public. Anyone can then read it, without your name. A Moderator can take public or published content down at any time.',
          ),
        ],
      },
      {
        id: 'appeals',
        heading: 'Appeals',
        blocks: [
          p(
            'If a ticket or reply you wrote wasn’t approved or was taken down, or if a Moderator edited it, you can appeal once, from the ticket’s page, until its text is deleted 30 days after the decision. Tell us in up to 280 characters why it should be published.',
          ),
          p(
            'A Moderator who didn’t make the decision, or an Admin, reviews your appeal. They either publish the content, which also makes it public, or keep the decision. Only Moderators and Admins see your reason.',
          ),
          p('If you appeal an edit, a Moderator who didn’t make it, or an Admin, either restores your original text or keeps the edit.'),
          p(
            'Rejected and taken-down content stays visible to you, with the note “Not approved”, for 30 days after the decision. Its text isn’t deleted while an appeal is open. If the decision stands, its text is deleted 30 days after the appeal is decided.',
          ),
          p(
            'Knowledge Base edits can’t be appealed. Submit a new edit instead. Content rejected as sexual content involving minors can’t be appealed.',
          ),
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to this policy',
        blocks: [p('When this policy changes, we update the date at the top of the page.')],
      },
    ],
  },
}

/** The footer's links, in order (AC-011-9). */
export const LEGAL_LINKS: { slug: LegalSlug; label: string; to: string }[] = [
  { slug: 'privacy', label: 'Privacy Policy', to: '/legal/privacy' },
  { slug: 'terms', label: 'Terms of Use', to: '/legal/terms' },
  { slug: 'content-policy', label: 'Content Policy', to: '/legal/content-policy' },
]

/** Every string in a document, in reading order, for checks. */
export function documentStrings(doc: LegalDocument): string[] {
  const inline = (i: Inline): string[] =>
    typeof i === 'string' ? [i] : i.map((s) => (typeof s === 'string' ? s : s.text))
  return [
    doc.title,
    ...doc.summary.flatMap(inline),
    ...doc.sections.flatMap((s) => [
      s.heading,
      ...s.blocks.flatMap((b) => (b.kind === 'p' ? inline(b.text) : b.items.flatMap(inline))),
    ]),
  ]
}
