/**
 * This device's answer to "Was this helpful?" for an article (AC-001-28), shared by the article page and "This
 * fixed it" on Submit a Ticket (AC-001-73), so one device votes once per article wherever it votes. The server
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
