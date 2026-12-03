import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/app/ErrorBoundary'
import { ServerErrorPage } from './pages/ServerErrorPage'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* If the app shell itself throws, show the page without the shell (AC-002-16). */}
    <ErrorBoundary fallback={<ServerErrorPage standalone />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
