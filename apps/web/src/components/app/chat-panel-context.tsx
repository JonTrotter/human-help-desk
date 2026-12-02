import { createContext, useContext } from 'react'

/** Opens the chat panel from anywhere under `AppShell` (AC-010-18). `opener` gets focus back on close. */
export type ChatPanelApi = { open: (opener?: HTMLElement | null) => void }

export const ChatPanelContext = createContext<ChatPanelApi>({ open: () => {} })

export function useChatPanel() {
  return useContext(ChatPanelContext)
}
