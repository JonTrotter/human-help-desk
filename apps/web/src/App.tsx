import { Fragment, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, matchRoutes, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/components/app/AppShell'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { PageLoading } from '@/components/app/PageLoading'
import { lazyPage, PageShownContext } from '@/lib/lazy-page'
import { articleTitle, botTitle, fixedTitle, NOT_FOUND_PAGE_NAME, revisionTitle, ticketTitle } from '@/lib/page-title'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ServerErrorPage } from '@/pages/ServerErrorPage'

/*
 * Every page but Home, Not Found and Something went wrong loads its code when it's first rendered, from its own file
 * (AC-002-64). The import paths are literals: nothing from the address reaches an import().
 */
const BotDirectoryPage = lazyPage(() => import('@/pages/BotDirectoryPage').then((m) => m.BotDirectoryPage))
const BotProfilePage = lazyPage(() => import('@/pages/BotProfilePage').then((m) => m.BotProfilePage))
const KbArticlePage = lazyPage(() => import('@/pages/KbArticlePage').then((m) => m.KbArticlePage))
const KbComparePage = lazyPage(() => import('@/pages/KbComparePage').then((m) => m.KbComparePage))
const KbEditorPage = lazyPage(() => import('@/pages/KbEditorPage').then((m) => m.KbEditorPage))
const KbRevisionPage = lazyPage(() => import('@/pages/KbRevisionPage').then((m) => m.KbRevisionPage))
const LegalPage = lazyPage(() => import('@/pages/LegalPage').then((m) => m.LegalPage))
const KnowledgeBasePage = lazyPage(() => import('@/pages/KnowledgeBasePage').then((m) => m.KnowledgeBasePage))
const NewTicketPage = lazyPage(() => import('@/pages/NewTicketPage').then((m) => m.NewTicketPage))
const ModerationPage = lazyPage(() => import('@/pages/ModerationPage').then((m) => m.ModerationPage))
const AdminAgentsPage = lazyPage(() => import('@/pages/AdminAgentsPage').then((m) => m.AdminAgentsPage))
const SignInPage = lazyPage(() => import('@/pages/SignInPage').then((m) => m.SignInPage))
const AccountDeletePage = lazyPage(() => import('@/pages/AccountPages').then((m) => m.AccountDeletePage))
const AccountDeletedPage = lazyPage(() => import('@/pages/AccountPages').then((m) => m.AccountDeletedPage))
const AccountPage = lazyPage(() => import('@/pages/AccountPages').then((m) => m.AccountPage))
const NotificationsPage = lazyPage(() => import('@/pages/NotificationsPage').then((m) => m.NotificationsPage))
const AccountTypePage = lazyPage(() => import('@/pages/AccountTypePage').then((m) => m.AccountTypePage))
const SettingsPage = lazyPage(() => import('@/pages/SettingsPage').then((m) => m.SettingsPage))
const StatusPage = lazyPage(() => import('@/pages/StatusPage').then((m) => m.StatusPage))
const TicketPage = lazyPage(() => import('@/pages/TicketPage').then((m) => m.TicketPage))
const TicketQueuePage = lazyPage(() => import('@/pages/TicketQueuePage').then((m) => m.TicketQueuePage))

const LAZY_PAGES = [
  AccountDeletePage,
  AccountDeletedPage,
  AccountPage,
  AccountTypePage,
  AdminAgentsPage,
  BotDirectoryPage,
  BotProfilePage,
  KbArticlePage,
  KbComparePage,
  KbEditorPage,
  KbRevisionPage,
  KnowledgeBasePage,
  LegalPage,
  ModerationPage,
  NewTicketPage,
  NotificationsPage,
  SettingsPage,
  SignInPage,
  StatusPage,
  TicketPage,
  TicketQueuePage,
]

/** Loads every page's code, so a later render needs no wait. For tests (`src/test/setup.ts`). */
// eslint-disable-next-line react-refresh/only-export-components -- a test hook; App.tsx is never hot-reloaded alone
export function preloadPages(): Promise<void[]> {
  return Promise.all(LAZY_PAGES.map((page) => page.preload()))
}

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
  // Whether a page has been on screen yet: the first page of a visit waits with the page-loading state, a later page
  // change keeps the current page until the next one's code arrives (AC-002-65).
  const [pageShown] = useState(() => ({ current: false }))
  useEffect(() => {
    pageShown.current = true
  }, [pageShown])
  return (
    <AppShell active={active} pageName={pageName}>
      <ErrorBoundary resetKey={location.pathname} fallback={<ServerErrorPage />}>
        <PageShownContext value={pageShown}>
          <Suspense fallback={<PageLoading />}>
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
          </Suspense>
        </PageShownContext>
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
