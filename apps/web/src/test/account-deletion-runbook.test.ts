// SPEC-003 (CHG-033): the Admin's runbook for completing an account deletion. Pins the steps AC-003-49 requires
// so an edit that drops one fails fast.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../../..')
const runbook = readFileSync(path.join(ROOT, 'docs/account-deletion.md'), 'utf8')

describe('docs/account-deletion.md', () => {
  it('AC-003-49 gives the local steps: admin console, Users, search by ID, Delete, then complete', () => {
    expect(runbook).toContain('http://localhost:8081')
    expect(runbook).toMatch(/bootstrap admin/)
    expect(runbook).toMatch(/\*\*Users\*\*/)
    expect(runbook).toMatch(/Search by the user ID/)
    expect(runbook).toMatch(/\*\*Delete\*\*/)
    expect(runbook).toContain('docker compose exec app /app/hhd-api account-deletions list')
    expect(runbook).toContain('docker compose exec app /app/hhd-api account-deletions complete <id>')
  })

  it('AC-003-49 gives the production steps through SSM under CHG-030 and CHG-031', () => {
    const production = runbook.slice(runbook.indexOf('## In production'))
    expect(production).toMatch(/CHG-030 and CHG-031/)
    expect(production).toMatch(/Q355, Q364/)
    expect(production).toMatch(/SSM port forwarding/)
    expect(production).toMatch(/SSM session/)
    expect(production).toContain('/app/hhd-api account-deletions complete <id>')
  })

  it('AC-003-49 says check weekly, the 30-day promise, Keycloak first, and what deleting a Keycloak user removes', () => {
    expect(runbook).toMatch(/every week/)
    expect(runbook).toMatch(/within 30 days/)
    expect(runbook).toMatch(/delete the user in Keycloak \*\*before\*\* running `complete`/)
    expect(runbook).toMatch(/Completing lifts the sign-in block/)
    expect(runbook).toMatch(/identity-provider links .*passkeys and sessions/)
  })
})
