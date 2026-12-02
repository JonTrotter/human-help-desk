import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { useChatPanel } from '@/components/app/chat-panel-context'

/** Home's chat banner, last on the page at every width (AC-010-18, Q243). It renders for every visitor. */
export function ChatBanner() {
  const headingId = useId()
  const panel = useChatPanel()
  return (
    <section aria-labelledby={headingId} data-testid="chat-banner" className="mt-10 rounded-lg bg-accent p-4">
      <h2 id={headingId} className="text-label">
        Chat with a human-support agent
      </h2>
      <p className="mt-1 text-small text-muted-foreground">Current wait: you are #4,812 in queue</p>
      <Button variant="secondary" aria-haspopup="dialog" className="mt-3 w-full sm:w-auto" onClick={(e) => panel.open(e.currentTarget)}>
        Start Chat
      </Button>
    </section>
  )
}
