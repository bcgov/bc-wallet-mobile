import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { run } from './cli.ts'
import type { Io } from './spec.ts'

const twoClients = {
  activeClient: 'c1',
  clients: {
    c1: { source: 'env', variable: 'BCSC_TEST_UNSET_A' },
    c2: { source: 'env', variable: 'BCSC_TEST_UNSET_B' },
  },
}

const configHome = mkdtempSync(join(tmpdir(), 'bcsc-test-status-'))
mkdirSync(join(configHome, 'bcsc-test'))
writeFileSync(
  join(configHome, 'bcsc-test', 'hosts.json'),
  JSON.stringify({ hosts: { 'iddev.gov.bc.ca': twoClients, 'idsit.gov.bc.ca': twoClients } })
)
after(() => rmSync(configHome, { recursive: true, force: true }))

const invoke = async (argv: string[]) => {
  let output = ''
  const io: Io = { stdout: (t) => (output += t), stderr: (t) => (output += t), isTTY: false }
  await run(argv, { io, env: { XDG_CONFIG_HOME: configHome } })
  return output
}

describe('auth status hints', () => {
  it('names the host when suggesting a switch to an unchecked client', async () => {
    const output = await invoke(['auth', 'status', '--hostname', 'idsit.gov.bc.ca'])
    assert.match(output, /`bcsc-test auth switch --hostname idsit\.gov\.bc\.ca --user c2`/)
  })

  it('names the host when suggesting a login', async () => {
    const output = await invoke(['auth', 'status', '--hostname', 'idtest.gov.bc.ca'])
    assert.match(output, /`bcsc-test auth login --hostname idtest\.gov\.bc\.ca`/)
  })
})
