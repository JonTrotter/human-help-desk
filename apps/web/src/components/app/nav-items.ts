import { Activity, BookOpen, Bot, House, ListChecks, PlusSquare, ShieldCheck, UserCog, type LucideIcon } from 'lucide-react'

export type NavItem = { label: string; href: string; icon: LucideIcon }

/**
 * The nav lists only pages that have a route, in design-spec §4 order (AC-002-9). §4 keeps the full target list:
 * Built by Bots comes back after Bot Directory when its page ships (CHG-011). The search palette's "Pages" group
 * uses the same list (AC-002-23).
 */
export const NAV: readonly NavItem[] = [
  { label: 'Home', href: '/', icon: House },
  { label: 'Knowledge Base', href: '/kb', icon: BookOpen },
  { label: 'Submit a Ticket', href: '/tickets/new', icon: PlusSquare },
  { label: 'Ticket Queue', href: '/tickets', icon: ListChecks },
  { label: 'Status', href: '/status', icon: Activity },
  { label: 'Bot Directory', href: '/bots', icon: Bot },
]

/** Moderators and Admins also see Moderation right after Ticket Queue (AC-009-14). The API still decides (AC-009-11). */
export const MODERATION_ITEM: NavItem = { label: 'Moderation', href: '/moderation', icon: ShieldCheck }

/** Admins also see Agent access right after Moderation (AC-003-60). The API still decides (AC-003-57). */
export const AGENT_ACCESS_ITEM: NavItem = { label: 'Agent access', href: '/admin/agents', icon: UserCog }

export function navFor(roles: readonly string[] | undefined): readonly NavItem[] {
  // Moderators and Admins: Admins decide appeals (AC-009-51).
  if (!roles?.some((r) => r === 'moderator' || r === 'admin')) return NAV
  const at = NAV.findIndex((item) => item.href === '/tickets') + 1
  const staff = roles.includes('admin') ? [MODERATION_ITEM, AGENT_ACCESS_ITEM] : [MODERATION_ITEM]
  return [...NAV.slice(0, at), ...staff, ...NAV.slice(at)]
}
