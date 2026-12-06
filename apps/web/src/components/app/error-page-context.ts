import { createContext, useContext, type RefObject } from 'react'

/**
 * Set while the "Something went wrong" page shows in place of a page under `AppShell`, so the shell announces that
 * page's name instead of the route's (AC-002-35). The page's mount effect runs before the shell's, so the flag is
 * already set when the shell reads it. Standalone (no shell), there's nothing to tell.
 */
export const ErrorPageShownContext = createContext<RefObject<boolean> | null>(null)

export function useErrorPageShown() {
  return useContext(ErrorPageShownContext)
}
