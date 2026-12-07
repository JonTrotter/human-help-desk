import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeAll, expect } from 'vitest'
import * as axeMatchers from 'vitest-axe/matchers'
import type { AxeMatchers } from 'vitest-axe/matchers'

expect.extend(axeMatchers)

// Every page's code loads on demand (AC-002-64). Load it all before each test file, so a test that renders AppRoutes
// sees its page at once, as before the split. A dynamic import inside beforeAll, never a top-level one: this runs after
// the test file's hoisted vi.mock calls, so a mocked page or hook still applies.
beforeAll(async () => {
  const { preloadPages } = await import('@/App')
  await preloadPages()
})

// jsdom has no canvas. axe probes it for color contrast, which jsdom can't compute anyway.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext

// jsdom doesn't implement window.scrollTo, which the shell calls on a page change (AC-002-35). Tests stub it to assert.
window.scrollTo = (() => {}) as typeof window.scrollTo

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars
  interface Assertion<T = any> extends AxeMatchers {}
}

afterEach(() => {
  cleanup()
  document.title = ''
  delete document.documentElement.dataset.theme
})
