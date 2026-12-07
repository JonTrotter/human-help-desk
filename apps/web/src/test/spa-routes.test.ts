// SPEC-002 (CHG-064): the server's copy of the SPA's routes. The API answers 404 for a page path that matches no
// pattern in config/spa-routes.json (AC-002-45), so the list must equal App.tsx's ROUTES (AC-002-43), and the API's
// matcher must agree with React Router's on every case in the shared table (AC-002-44).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../../..')
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')

const configured = (JSON.parse(read('config/spa-routes.json')) as { routes: string[] }).routes

/** The `path: '…'` strings in App.tsx's ROUTES table, read as text so App.tsx needs no export. */
function appRoutePaths(): string[] {
  const source = read('apps/web/src/App.tsx')
  const start = source.indexOf('const ROUTES')
  expect(start, 'App.tsx has a ROUTES table').toBeGreaterThanOrEqual(0)
  const end = source.indexOf('\n]', start)
  expect(end, 'the ROUTES table ends with a closing ]').toBeGreaterThan(start)
  return [...source.slice(start, end).matchAll(/\bpath:\s*'([^']*)'/g)].map((m) => m[1])
}

describe('config/spa-routes.json', () => {
  it('AC-002-43 the App.tsx reader finds at least 20 paths', () => {
    expect(appRoutePaths().length).toBeGreaterThanOrEqual(20)
  })

  it("AC-002-43 config/spa-routes.json lists exactly the paths in App.tsx's ROUTES", () => {
    const app = appRoutePaths()
    const missing = app.filter((p) => !configured.includes(p))
    const extra = configured.filter((p) => !app.includes(p))
    expect({ missing, extra }).toEqual({ missing: [], extra: [] })
    expect(new Set(configured).size, 'no pattern appears twice').toBe(configured.length)
    expect(configured).not.toContain('*')
  })
})

type Cases = Record<string, [string, boolean][] | string>
const cases = JSON.parse(read('apps/api/src/spa_cases.json')) as Cases

describe('matching', () => {
  it('AC-002-44 React Router matches the same cases as the API', () => {
    const routes = configured.map((p) => ({ path: p }))
    const table = Object.entries(cases).filter((e): e is [string, [string, boolean][]] => Array.isArray(e[1]))
    expect(table.length).toBeGreaterThan(5)
    const disagree: string[] = []
    for (const [group, rows] of table) {
      for (const [p, expected] of rows) {
        const matched = (matchRoutes(routes, p)?.length ?? 0) > 0
        if (matched !== expected) disagree.push(`${group}: ${p} (React Router: ${matched}, table: ${expected})`)
      }
    }
    expect(disagree).toEqual([])
  })
})
