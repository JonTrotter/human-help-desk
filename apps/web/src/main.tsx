import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from '@/components/app/ErrorBoundary'
import { ServerErrorPage } from '@/pages/ServerErrorPage'

// If the app shell itself throws, the page renders without it (AC-002-16).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={<ServerErrorPage standalone />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
