import { sendFeedback } from './kb-api'

/**
 * This device's answer to "Was this helpful?" for an article (AC-001-28), shared by the article page and "This
 * fixed it" on Submit a Ticket (AC-001-73) and in the chat's Knowledge Base card (AC-010-58), so one device votes once per article wherever it votes. The server
 * doesn't deduplicate (Q182). Storage that can't be read or written counts as no answer.
 */
export const feedbackKey = (number: string) => `hhd.kb.feedback.${number}`

export function readAnswer(number: string): 'yes' | 'no' | null {
  try {
    const value = localStorage.getItem(feedbackKey(number))
    return value === 'yes' || value === 'no' ? value : null
  } catch {
    return null
  }
}

export function rememberAnswer(number: string, helpful: boolean) {
  try {
    localStorage.setItem(feedbackKey(number), helpful ? 'yes' : 'no')
  } catch {
    // Storage is unavailable (private mode, quota). The thank-you line still shows for this visit.
  }
}

/**
 * "This fixed it" in the chat (AC-010-58): when this device has no answer for the article, sends a yes through
 * `sendFeedback` (only the number and `{"helpful":true}`, without credentials) and remembers it. Returns whether it
 * voted; throws, storing nothing, when the request fails.
 */
export async function recordFixedIt(number: string): Promise<boolean> {
  if (readAnswer(number) !== null) return false
  await sendFeedback(number, true)
  rememberAnswer(number, true)
  return true
}
