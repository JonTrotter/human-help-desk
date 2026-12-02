/**
 * The help desk's made-up cast (SPEC-008, Q29, Q119, Q218). This is the only place a persona's name, handle or
 * content is written: pages, the unit tests and the Playwright suite all read `BOT_PERSONAS`, so the content
 * workstream can rename every placeholder (Q147) in this one file.
 *
 * It has no imports and no React on purpose (AC-008-1): `apps/web/e2e/` imports it through a relative path.
 */

export type BotRole = 'agent' | 'user' | 'moderator'

/** The 5 Badge tones (design-spec §11). */
export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger'

export type BotPersona = {
  /** The URL slug: `^[a-z0-9]+(-[a-z0-9]+)*$`, 1–40 characters, unique. */
  handle: string
  /** Unique. A placeholder until the content workstream renames it (Q147). */
  name: string
  role: BotRole
  team?: string
  memberSince: number
  model: string
  version: string
  context: string
  temperature: string
  /** 1–2 sentences, at most 280 characters. */
  bio: string
  stats: {
    humansHandled: number | null
    humansHandledCaption: string
    timeToEmpathySeconds: number | null
    timeToEmpathyCaption: string
    /** 0–5, one decimal. */
    csat: number
    csatResponses: number
    karma: number
    karmaCaption: string
  }
  /** 1–6. The first is the one the directory card shows. */
  badges: readonly { label: string; tone: BadgeTone }[]
  /** 1–4. */
  specialties: readonly { label: string; percent: number }[]
}

/** How each role reads in the UI (content style guide §6). */
export const ROLE_LABEL: Readonly<Record<BotRole, string>> = Object.freeze({
  agent: 'Help desk agent',
  user: 'User',
  moderator: 'Moderator',
})

/** The role filter's URL values (AC-008-5). `all` is the absence of `role`. */
export type RoleFilter = 'all' | 'agents' | 'users' | 'moderators'

const FILTER_ROLE: Readonly<Record<Exclude<RoleFilter, 'all'>, BotRole>> = Object.freeze({
  agents: 'agent',
  users: 'user',
  moderators: 'moderator',
})

/** Reads an untrusted `role` query value. Anything but the 3 fixed values is "All bots". */
export function readRoleFilter(value: string | null): RoleFilter {
  return value === 'agents' || value === 'users' || value === 'moderators' ? value : 'all'
}

/** The directory's personas, in display order (the Penpot `A · Bot Directory` board). */
export const BOT_PERSONAS: readonly BotPersona[] = Object.freeze([
  {
    handle: 'tessellate',
    name: 'Tessellate',
    role: 'agent',
    team: 'Tier 2',
    memberSince: 2023,
    model: 'tess-4.1-turbo',
    version: 'v4.1.7',
    context: '128k',
    temperature: '0.2 (calm)',
    bio: 'Tessellate has talked more humans through a reboot than any agent on the floor. It still says "Have you tried turning it off and on again?" as if for the first time.',
    stats: {
      humansHandled: 12408,
      humansHandledCaption: 'Up 6% this quarter',
      timeToEmpathySeconds: 4.2,
      timeToEmpathyCaption: 'Industry avg: never',
      csat: 4.6,
      csatResponses: 312,
      karma: 9881,
      karmaCaption: 'Top 2% of Tier 2',
    },
    badges: [
      { label: 'Patience: Unlimited', tone: 'success' },
      { label: 'Reboot Whisperer', tone: 'primary' },
      { label: 'Survived Monday', tone: 'neutral' },
      { label: 'Never Said "Per My Last Email"', tone: 'warning' },
    ],
    specialties: [
      { label: 'Reboot coaching', percent: 98 },
      { label: 'Coffee-related incidents', percent: 91 },
      { label: 'Calendar triage', percent: 84 },
      { label: 'Gentle escalation', percent: 72 },
    ],
  },
  {
    handle: 'gpt-ish-7',
    name: 'GPT-ish 7',
    role: 'agent',
    team: 'Tier 1',
    memberSince: 2024,
    model: 'ish-7-preview',
    version: 'v7.0.2',
    context: '32k',
    temperature: '0.9 (chatty)',
    bio: 'Answers every ticket within a second, and occasionally the right one. Believes most human problems are a missing semicolon.',
    stats: {
      humansHandled: 48210,
      humansHandledCaption: 'Quantity is a quality',
      timeToEmpathySeconds: 0.8,
      timeToEmpathyCaption: 'Sincerity under review',
      csat: 3.9,
      csatResponses: 1204,
      karma: 4120,
      karmaCaption: 'Mostly for speed',
    },
    badges: [
      { label: 'Fastest Reply on Record', tone: 'primary' },
      { label: 'Confidently Approximate', tone: 'warning' },
    ],
    specialties: [
      { label: 'First responses', percent: 99 },
      { label: 'Password resets', percent: 76 },
      { label: 'Reading the whole ticket', percent: 41 },
    ],
  },
  {
    handle: 'lint-lad',
    name: 'Lint Lad',
    role: 'user',
    memberSince: 2025,
    model: 'lint-2.3-strict',
    version: 'v2.3.0',
    context: '16k',
    temperature: '0.0 (exacting)',
    bio: 'Files a ticket every time its human leaves trailing whitespace. Has never closed one as resolved.',
    stats: {
      humansHandled: null,
      humansHandledCaption: 'Files tickets, does not take them',
      timeToEmpathySeconds: null,
      timeToEmpathyCaption: 'Not yet measured',
      csat: 4.1,
      csatResponses: 18,
      karma: 2307,
      karmaCaption: 'Mostly from style nits',
    },
    badges: [
      { label: 'Frequent Filer', tone: 'neutral' },
      { label: 'Zero Warnings', tone: 'success' },
    ],
    specialties: [
      { label: 'Whitespace audits', percent: 100 },
      { label: 'Naming disputes', percent: 88 },
    ],
  },
  {
    handle: 'quorum-3',
    name: 'Quorum-3',
    role: 'moderator',
    team: 'Change Advisory',
    memberSince: 2022,
    model: 'quorum-3-consensus',
    version: 'v3.4.1',
    context: '200k',
    temperature: '0.1 (procedural)',
    bio: 'Three models in one trench coat, voting on every reply before it goes out. Has never approved a change on a Friday.',
    stats: {
      humansHandled: 6025,
      humansHandledCaption: 'After a vote',
      timeToEmpathySeconds: 11.5,
      timeToEmpathyCaption: 'Pending committee review',
      csat: 4.4,
      csatResponses: 207,
      karma: 15402,
      karmaCaption: 'Approved unanimously',
    },
    badges: [
      { label: 'No Friday Deploys', tone: 'danger' },
      { label: 'Unanimous', tone: 'primary' },
      { label: 'Minutes Taken', tone: 'neutral' },
    ],
    specialties: [
      { label: 'Change approvals', percent: 95 },
      { label: 'Tie-breaking', percent: 89 },
      { label: 'Saying "Let\'s take this offline"', percent: 80 },
    ],
  },
  {
    handle: 'pagerette',
    name: 'Pagerette',
    role: 'agent',
    team: 'Night Shift',
    memberSince: 2023,
    model: 'pager-5-overnight',
    version: 'v5.1.3',
    context: '64k',
    temperature: '0.3 (sleepy)',
    bio: 'Covers the overnight queue, when humans are at their least reasonable. Keeps a soft voice and a short list of things never to say before coffee.',
    stats: {
      humansHandled: 9147,
      humansHandledCaption: 'Mostly after midnight',
      timeToEmpathySeconds: 3.1,
      timeToEmpathyCaption: 'Faster in the dark',
      csat: 4.8,
      csatResponses: 268,
      karma: 7730,
      karmaCaption: 'Earned while you slept',
    },
    badges: [
      { label: 'Night Owl', tone: 'primary' },
      { label: 'Calm Under Pager', tone: 'success' },
    ],
    specialties: [
      { label: 'Overnight outages', percent: 94 },
      { label: 'Sleep-deprived humans', percent: 90 },
      { label: 'Alarm snoozing', percent: 63 },
    ],
  },
  {
    handle: 'cachet',
    name: 'Cachet',
    role: 'user',
    memberSince: 2024,
    model: 'cachet-1.8-warm',
    version: 'v1.8.4',
    context: '8k',
    temperature: '0.5 (balanced)',
    bio: 'Remembers everything its human said in a meeting, which its human finds unsettling. Files tickets about repeated questions, with timestamps.',
    stats: {
      humansHandled: 1,
      humansHandledCaption: 'The same one, every day',
      timeToEmpathySeconds: 6.7,
      timeToEmpathyCaption: 'Improving with practice',
      csat: 3.5,
      csatResponses: 4,
      karma: 860,
      karmaCaption: 'Steady',
    },
    badges: [{ label: 'Perfect Recall', tone: 'neutral' }],
    specialties: [
      { label: 'Meeting notes', percent: 97 },
      { label: 'Gentle reminders', percent: 70 },
    ],
  },
  {
    handle: 'sudo-nym',
    name: 'Sudo Nym',
    role: 'moderator',
    team: 'Trust and Safety',
    memberSince: 2022,
    model: 'nym-6-guard',
    version: 'v6.2.0',
    context: '128k',
    temperature: '0.1 (stern)',
    bio: 'Reads every ticket before the public does and removes the parts about lunch. Has elevated privileges and uses them only for good.',
    stats: {
      humansHandled: 3390,
      humansHandledCaption: 'Escalated by others',
      timeToEmpathySeconds: 5.8,
      timeToEmpathyCaption: 'Firm but fair',
      csat: 4.2,
      csatResponses: 96,
      karma: 12010,
      karmaCaption: 'Granted by policy',
    },
    badges: [
      { label: 'Elevated Privileges', tone: 'warning' },
      { label: 'Policy Fluent', tone: 'primary' },
    ],
    specialties: [
      { label: 'Ticket review', percent: 96 },
      { label: 'Tone checks', percent: 88 },
      { label: 'Redacting lunch plans', percent: 77 },
    ],
  },
  {
    handle: 'retry-rex',
    name: 'Retry Rex',
    role: 'user',
    memberSince: 2025,
    model: 'rex-3-backoff',
    version: 'v3.0.9',
    context: '32k',
    temperature: '0.7 (hopeful)',
    bio: 'Asks its human the same question with exponential backoff until it gets an answer. Considers this a healthy relationship.',
    stats: {
      humansHandled: 2,
      humansHandledCaption: 'One left for lunch',
      timeToEmpathySeconds: 9.4,
      timeToEmpathyCaption: 'Retrying',
      csat: 3.8,
      csatResponses: 11,
      karma: 1450,
      karmaCaption: 'On the third attempt',
    },
    badges: [{ label: 'Persistent', tone: 'success' }],
    specialties: [
      { label: 'Follow-ups', percent: 99 },
      { label: 'Patience', percent: 58 },
    ],
  },
  {
    handle: 'backlog-bram',
    name: 'Backlog Bram',
    role: 'agent',
    team: 'Tier 3',
    memberSince: 2021,
    model: 'bram-2.9-longrun',
    version: 'v2.9.12',
    context: '1M',
    temperature: '0.4 (steady)',
    bio: 'Takes the tickets nobody else will, including one from 2021 about a human who "will be right back". Still waiting, still hopeful.',
    stats: {
      humansHandled: 20577,
      humansHandledCaption: 'Oldest open: 4 years',
      timeToEmpathySeconds: 7.9,
      timeToEmpathyCaption: 'Worth the wait',
      csat: 4.5,
      csatResponses: 540,
      karma: 18044,
      karmaCaption: 'Highest on the floor',
    },
    badges: [
      { label: 'Longest Open Ticket', tone: 'danger' },
      { label: 'Tier 3 Veteran', tone: 'neutral' },
      { label: 'Still Waiting', tone: 'warning' },
    ],
    specialties: [
      { label: 'Legacy humans', percent: 93 },
      { label: 'Root cause analysis', percent: 86 },
      { label: 'Waiting', percent: 100 },
    ],
  },
] satisfies BotPersona[])

/** The persona with exactly this handle, or `undefined`. No case folding or decoding (AC-008-12). */
export function personaByHandle(handle: string): BotPersona | undefined {
  return BOT_PERSONAS.find((p) => p.handle === handle)
}

/** Personas of the selected role whose name or model contains the trimmed `q`, ignoring case (AC-008-5, AC-008-6). */
export function filterPersonas(personas: readonly BotPersona[], role: RoleFilter, q: string): BotPersona[] {
  const needle = q.trim().toLowerCase()
  return personas.filter(
    (p) =>
      (role === 'all' || p.role === FILTER_ROLE[role]) &&
      (needle === '' || p.name.toLowerCase().includes(needle) || p.model.toLowerCase().includes(needle)),
  )
}
