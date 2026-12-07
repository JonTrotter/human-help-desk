/**
 * The sidebar identity's accessible name, "Your account: <name>, <role>" (AC-003-70), as a pattern for unit tests.
 * jsdom has no user-agent stylesheet, so a span's computed display is "" and the accessible-name algorithm puts a
 * space before each span; that adds one before the hidden ", ". Browsers draw spans inline, and the E2E suite
 * (AC-003-72) checks the exact name there.
 */
export function identityName(name: string, role: string): RegExp {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^Your account: ${escape(name)} ?, ${escape(role)}$`);
}
