import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, expect } from 'vitest'
import * as axeMatchers from 'vitest-axe/matchers'
import type { AxeMatchers } from 'vitest-axe/matchers'

expect.extend(axeMatchers)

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
