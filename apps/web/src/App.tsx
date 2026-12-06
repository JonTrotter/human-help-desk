import type { ReactNode } from 'react'
import { BrowserRouter, matchRoutes, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/components/app/AppShell'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { BotDirectoryPage } from '@/pages/BotDirectoryPage'
import { BotProfilePage } from '@/pages/BotProfilePage'
import { HomePage } from '@/pages/HomePage'
import { KbArticlePage } from '@/pages/KbArticlePage'
import { KbComparePage } from '@/pages/KbComparePage'
import { KbEditorPage } from '@/pages/KbEditorPage'
import { KbRevisionPage } from '@/pages/KbRevisionPage'
import { LegalPage } from '@/pages/LegalPage'
import { KnowledgeBasePage } from '@/pages/KnowledgeBasePage'
import { NewTicketPage } from '@/pages/NewTicketPage'
import { ModerationPage } from '@/pages/ModerationPage'
import { AdminAgentsPage } from '@/pages/AdminAgentsPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ServerErrorPage } from '@/pages/ServerErrorPage'
import { SignInPage } from '@/pages/SignInPage'
import { AccountDeletePage, AccountDeletedPage, AccountPage } from '@/pages/AccountPages'
import { NotificationsPage } from '@/pages/NotificationsPage'
import { AccountTypePage } from '@/pages/AccountTypePage'
import { SettingsPage } from '@/pages/SettingsPage'
import { StatusPage } from '@/pages/StatusPage'
import { TicketPage } from '@/pages/TicketPage'
import { TicketQueuePage } from '@/pages/TicketQueuePage'

/** Every page, with the nav item (if any) it marks current. */
const ROUTES: { path: string; element: ReactNode; nav?: string }[] = [
  { path: '/', element: <HomePage />, nav: '/' },
  { path: '/kb', element: <KnowledgeBasePage />, nav: '/kb' },
  { path: '/kb/new', element: <KbEditorPage />, nav: '/kb' },
  { path: '/kb/:number', element: <KbArticlePage />, nav: '/kb' },
  { path: '/kb/:number/edit', element: <KbEditorPage />, nav: '/kb' },
  { path: '/kb/:number/revisions/:rev', element: <KbRevisionPage />, nav: '/kb' },
  { path: '/kb/:number/compare', element: <KbComparePage />, nav: '/kb' },
  { path: '/status', element: <StatusPage />, nav: '/status' },
  { path: '/tickets', element: <TicketQueuePage />, nav: '/tickets' },
  { path: '/tickets/new', element: <NewTicketPage />, nav: '/tickets/new' },
  { path: '/tickets/:number', element: <TicketPage /> },
  { path: '/moderation', element: <ModerationPage />, nav: '/moderation' },
  { path: '/admin/agents', element: <AdminAgentsPage />, nav: '/admin/agents' },
  { path: '/bots', element: <BotDirectoryPage />, nav: '/bots' },
  { path: '/bots/:handle', element: <BotProfilePage />, nav: '/bots' },
  { path: '/sign-in', element: <SignInPage /> },
  { path: '/account-type', element: <AccountTypePage /> },
  { path: '/account', element: <AccountPage /> },
  { path: '/settings', element: <SettingsPage /> },
  { path: '/notifications', element: <NotificationsPage /> },
  { path: '/account/delete', element: <AccountDeletePage /> },
  { path: '/account/deleted', element: <AccountDeletedPage /> },
  { path: '/legal/privacy', element: <LegalPage slug="privacy" /> },
  { path: '/legal/terms', element: <LegalPage slug="terms" /> },
  { path: '/legal/content-policy', element: <LegalPage slug="content-policy" /> },
]

/**
 * The routed app inside the shell. The current nav item comes from the matched route, not a path prefix, so an
 * unknown path (the Not Found page) marks none (AC-002-8). A page that throws while rendering is replaced by the
 * "Something went wrong" page inside the shell (AC-002-13); moving to another path clears it (AC-002-15).
 */
export function AppRoutes() {
  const location = useLocation()
  const active = matchRoutes(ROUTES, location)?.[0]?.route.nav
  return (
    <AppShell active={active}>
      <ErrorBoundary resetKey={location.pathname} fallback={<ServerErrorPage />}>
        <Routes>
          {ROUTES.map(({ path, element }) => (
            <Route key={path} path={path} element={element} />
          ))}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </ErrorBoundary>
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
