import { Fragment, type ReactNode } from 'react'
import { BrowserRouter, matchRoutes, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/components/app/AppShell'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { articleTitle, botTitle, fixedTitle, NOT_FOUND_PAGE_NAME, revisionTitle, ticketTitle } from '@/lib/page-title'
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

/**
 * Every page, with the nav item (if any) it marks current and its page name for the browser title (AC-002-33). A
 * title is built from the route's params only, never from loaded text (AC-002-34).
 */
const ROUTES: {
  path: string
  element: ReactNode
  nav?: string
  title: (params: Readonly<Record<string, string | undefined>>) => string
}[] = [
  { path: '/', element: <HomePage />, nav: '/', title: fixedTitle('Home') },
  { path: '/kb', element: <KnowledgeBasePage />, nav: '/kb', title: fixedTitle('Knowledge Base') },
  { path: '/kb/new', element: <KbEditorPage />, nav: '/kb', title: fixedTitle('New Article') },
  { path: '/kb/:number', element: <KbArticlePage />, nav: '/kb', title: articleTitle((n) => `Article ${n}`) },
  { path: '/kb/:number/edit', element: <KbEditorPage />, nav: '/kb', title: articleTitle((n) => `Edit Article ${n}`) },
  { path: '/kb/:number/revisions/:rev', element: <KbRevisionPage />, nav: '/kb', title: revisionTitle },
  { path: '/kb/:number/compare', element: <KbComparePage />, nav: '/kb', title: articleTitle((n) => `Compare Versions of ${n}`) },
  { path: '/status', element: <StatusPage />, nav: '/status', title: fixedTitle('System Status') },
  { path: '/tickets', element: <TicketQueuePage />, nav: '/tickets', title: fixedTitle('Ticket Queue') },
  { path: '/tickets/new', element: <NewTicketPage />, nav: '/tickets/new', title: fixedTitle('Submit a Ticket') },
  { path: '/tickets/:number', element: <TicketPage />, title: ticketTitle },
  { path: '/moderation', element: <ModerationPage />, nav: '/moderation', title: fixedTitle('Moderation') },
  { path: '/admin/agents', element: <AdminAgentsPage />, nav: '/admin/agents', title: fixedTitle('Agent Access') },
  { path: '/bots', element: <BotDirectoryPage />, nav: '/bots', title: fixedTitle('Bot Directory') },
  { path: '/bots/:handle', element: <BotProfilePage />, nav: '/bots', title: botTitle },
  { path: '/sign-in', element: <SignInPage />, title: fixedTitle('Sign In') },
  { path: '/account-type', element: <AccountTypePage />, title: fixedTitle('Account Type') },
  { path: '/account', element: <AccountPage />, title: fixedTitle('Your Account') },
  { path: '/settings', element: <SettingsPage />, title: fixedTitle('Settings') },
  { path: '/notifications', element: <NotificationsPage />, title: fixedTitle('Notifications') },
  { path: '/account/delete', element: <AccountDeletePage />, title: fixedTitle('Delete Your Account') },
  { path: '/account/deleted', element: <AccountDeletedPage />, title: fixedTitle('Account Deleted') },
  { path: '/legal/privacy', element: <LegalPage slug="privacy" />, title: fixedTitle('Privacy Policy') },
  { path: '/legal/terms', element: <LegalPage slug="terms" />, title: fixedTitle('Terms of Use') },
  { path: '/legal/content-policy', element: <LegalPage slug="content-policy" />, title: fixedTitle('Content Policy') },
]

/**
 * The routed app inside the shell. The current nav item comes from the matched route, not a path prefix, so an
 * unknown path (the Not Found page) marks none (AC-002-8). A page that throws while rendering is replaced by the
 * "Something went wrong" page inside the shell (AC-002-13); moving to another path clears it (AC-002-15). The
 * matched route also names the page for the browser title (AC-002-33).
 */
export function AppRoutes() {
  const location = useLocation()
  const match = matchRoutes(ROUTES, location)?.[0]
  const active = match?.route.nav
  // The page name for the title and the page-change announcement (AC-002-33, AC-002-35); an unknown path is Not Found.
  const pageName = match ? match.route.title(match.params) : NOT_FOUND_PAGE_NAME
  return (
    <AppShell active={active} pageName={pageName}>
      <ErrorBoundary resetKey={location.pathname} fallback={<ServerErrorPage />}>
        <Routes>
          {/*
            Keyed by route, so moving between two routes with the same page component (the legal pages) replaces the
            page, and a followed link inside it leaves with it, as on any other page change (AC-002-35).
          */}
          {ROUTES.map(({ path, element }) => (
            <Route key={path} path={path} element={<Fragment key={path}>{element}</Fragment>} />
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
