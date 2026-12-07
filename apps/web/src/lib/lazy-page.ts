import { createContext, createElement, use, useContext, useEffect, useReducer, useState, type ComponentType } from 'react'
import { useLocation } from 'react-router'
import { PageLoading } from '@/components/app/PageLoading'

/**
 * Whether a page has been on screen yet in this app (AC-002-65). `AppRoutes` sets it after its first commit. A lazy
 * page that isn't loaded on the first page of a visit shows the page-loading state itself; after that, it suspends,
 * so a page change (a transition) keeps the current page until the next one's code arrives. Outside `AppRoutes`
 * (unit tests of `lazyPage` alone) it reads as shown, so an unloaded page suspends.
 */
export const PageShownContext = createContext<{ current: boolean }>({ current: true })

/** A page component whose code loads on its first render, with `preload()` to load it ahead (for tests). */
export type LazyPage<P extends object> = ComponentType<P> & { preload: () => Promise<void> }

/**
 * Wraps a page's dynamic import (AC-002-64, AC-002-66). Unlike `React.lazy`, a loaded page renders at once with no
 * suspension, and a failed load is remembered only for the history entry it failed on: the error goes to the nearest
 * error boundary, staying there keeps it (AC-002-15), and a later page change to the route calls `load` again. `load`
 * runs once at a time, however many renders ask.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyPage<P> {
  let loaded: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  // The last failure and the history entry it happened on. Only a render on another entry tries again, so React's
  // re-render after a rejection reaches the boundary instead of starting another load.
  let failure: { key: string; error: unknown } | null = null

  function start(key: string): Promise<ComponentType<P>> {
    if (!pending) {
      pending = load().then(
        (component) => {
          loaded = component
          failure = null
          return component
        },
        (error: unknown) => {
          pending = null
          failure = { key, error }
          throw error
        },
      )
    }
    return pending
  }

  function Page(props: P) {
    const shown = useContext(PageShownContext)
    // The first page of a visit waits without Suspense, so it isn't held back by React's fallback throttle.
    const [firstPage] = useState(() => loaded === null && !shown.current)
    const { key } = useLocation()
    const [, rerender] = useReducer((n: number) => n + 1, 0)

    useEffect(() => {
      if (!firstPage || loaded) return
      let live = true
      const settle = () => {
        if (live) rerender()
      }
      start(key).then(settle, settle)
      return () => {
        live = false
      }
    }, [firstPage, key])

    if (loaded) return createElement(loaded, props)
    if (failure && failure.key === key) throw failure.error
    if (firstPage) return createElement(PageLoading)
    return createElement(use(start(key)), props)
  }

  return Object.assign(Page, { preload: () => start('').then(() => undefined) })
}
