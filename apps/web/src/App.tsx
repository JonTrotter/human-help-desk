import { BrowserRouter, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/components/app/AppShell'
import { HomePage } from '@/pages/HomePage'
import { KbArticlePage } from '@/pages/KbArticlePage'
import { KnowledgeBasePage } from '@/pages/KnowledgeBasePage'
import { NewTicketPage } from '@/pages/NewTicketPage'
import { SignInPage } from '@/pages/SignInPage'
import { StatusPage } from '@/pages/StatusPage'
import { TicketPage } from '@/pages/TicketPage'
import { TicketQueuePage } from '@/pages/TicketQueuePage'

/** The routed app inside the shell. The shell marks the nav item for the current path as current. */
export function AppRoutes() {
  const { pathname } = useLocation()
  const active = pathname === '/kb' || pathname.startsWith('/kb/') ? '/kb' : pathname
  return (
    <AppShell active={active}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/kb" element={<KnowledgeBasePage />} />
        <Route path="/kb/:number" element={<KbArticlePage />} />
        <Route path="/status" element={<StatusPage />} />
        <Route path="/tickets" element={<TicketQueuePage />} />
        <Route path="/tickets/new" element={<NewTicketPage />} />
        <Route path="/tickets/:number" element={<TicketPage />} />
        <Route path="/sign-in" element={<SignInPage />} />
      </Routes>
    </AppShell>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
