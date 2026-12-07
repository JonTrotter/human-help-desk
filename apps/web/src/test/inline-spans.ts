/**
 * jsdom has no user-agent stylesheet and no layout, so a span's computed display is "" and the accessible-name
 * algorithm treats every span as a block, putting a space before it. Browsers draw spans inline, and a flex item is
 * a block. This sheet mirrors both, for test files whose accessible names depend on it, such as the sidebar
 * identity's "Your account: <name>, <role>" (AC-003-70). The E2E suite checks the same names in a browser.
 */
export function drawSpansInline() {
  const style = document.createElement('style')
  style.textContent = 'span { display: inline; } .flex-col > * { display: block; }'
  document.head.append(style)
  return () => style.remove()
}
