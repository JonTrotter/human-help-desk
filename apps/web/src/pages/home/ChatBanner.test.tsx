import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ChatPanelContext } from '@/components/app/chat-panel-context'
import { ChatBanner } from '@/pages/home/ChatBanner'

describe('ChatBanner', () => {
  it('AC-010-18: shows the heading, the queue caption and a Start Chat button that opens the panel', async () => {
    const open = vi.fn()
    render(
      <ChatPanelContext.Provider value={{ open }}>
        <ChatBanner />
      </ChatPanelContext.Provider>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Chat with a human-support agent' })).toBeInTheDocument()
    expect(screen.getByText('Current wait: you are #4,812 in queue')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Start Chat' })
    expect(button).toHaveAttribute('aria-haspopup', 'dialog')
    await userEvent.click(button)
    expect(open).toHaveBeenCalledWith(button)
  })
})
