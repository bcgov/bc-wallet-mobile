import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it, mock } from 'node:test'
import { run } from './cli.ts'
import type { Io } from './spec.ts'
import { bodyText } from './test-support.ts'

const HOST = 'iddev.gov.bc.ca'
const URL = `https://${HOST}/test/idv/v1/accounts`
const TOKEN = 'sentinel-token-value'
const ACCOUNT = { csn: 'CSN-0042', birthDate: '1990-05-17', transactionId: 'tx-1234' }
const CARD_TYPES = ['COMBO', 'STANDALONE', 'NONPHOTO']

const invoke = async (argv: string[], env: NodeJS.ProcessEnv = { BCSC_TEST_TOKEN: TOKEN }) => {
  let stdout = ''
  let stderr = ''
  const io: Io = { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), isTTY: false }
  const code = await run(['account', 'create', ...argv, '--hostname', HOST], { io, env })
  return { code, stdout, stderr }
}

const mockFetch = (respond: () => Response | Promise<Response>) =>
  mock.method(globalThis, 'fetch', async (_url: string, _init: RequestInit) => respond())

const sentRequest = (fetchMock: ReturnType<typeof mockFetch>, index: number) =>
  fetchMock.mock.calls[index].arguments as unknown as [string, RequestInit]

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const created = () => jsonResponse({ ...ACCOUNT, unexpected: 'extra' })

// A directory holding one executable `jq`, to stand in for the real binary on PATH.
const stubJq = (script: string): NodeJS.ProcessEnv => {
  const dir = mkdtempSync(join(tmpdir(), 'bcsc-test-jq-'))
  writeFileSync(join(dir, 'jq'), `#!/bin/sh\n${script}\n`)
  chmodSync(join(dir, 'jq'), 0o755)
  return { BCSC_TEST_TOKEN: TOKEN, PATH: dir }
}

afterEach(() => mock.restoreAll())

describe('account create', () => {
  it('posts the card type with the caller-supplied token and prints the account', async () => {
    const fetchMock = mockFetch(created)
    const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO'])
    assert.equal(code, 0, stderr)
    assert.equal(fetchMock.mock.callCount(), 1)
    const [url, init] = sentRequest(fetchMock, 0)
    assert.equal(url, URL)
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'manual')
    assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`)
    assert.equal(await bodyText(init.body), JSON.stringify({ cardType: 'COMBO' }))
    assert.match(stdout, /Created a COMBO test account on iddev\.gov\.bc\.ca\./)
    assert.match(stdout, /^CSN: CSN-0042$/m)
    assert.match(stdout, /^Birth date: 1990-05-17$/m)
    assert.match(stdout, /^Transaction ID: tx-1234$/m)
  })

  it('accepts a lowercase card type and sends it uppercase', async () => {
    const fetchMock = mockFetch(created)
    const { code } = await invoke(['--card-type', ' combo '])
    assert.equal(code, 0)
    assert.equal(await bodyText(sentRequest(fetchMock, 0)[1].body), JSON.stringify({ cardType: 'COMBO' }))
  })

  describe('card type', () => {
    for (const cardType of CARD_TYPES) {
      it(`sends ${cardType}`, async () => {
        const fetchMock = mockFetch(created)
        const { code, stdout, stderr } = await invoke(['--card-type', cardType, '--dry-run'])
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.ok(stdout.includes(JSON.stringify({ cardType }, null, 2)), stdout)
      })
    }

    it('rejects NA before sending, saying the test API cannot create it', async () => {
      const fetchMock = mockFetch(created)
      const { code, stdout, stderr } = await invoke(['--card-type', 'NA'])
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /the test API cannot create NA accounts/)
      assert.match(stderr, /Nothing was sent/)
    })

    for (const [name, argv] of [
      ['an unknown value', ['--card-type', 'PHOTO']],
      ['a blank value', ['--card-type', '  ']],
      ['no flag', []],
      ['an unknown value under --dry-run', ['--card-type', 'PHOTO', '--dry-run']],
    ] as const) {
      it(`rejects ${name} before sending and lists the choices`, async () => {
        const fetchMock = mockFetch(created)
        const { code, stdout, stderr } = await invoke([...argv])
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.equal(stdout, '')
        assert.match(stderr, /Choose one of: COMBO, STANDALONE, NONPHOTO\./)
        assert.match(stderr, /Nothing was sent/)
      })
    }

    it('rejects a flag with no value', async () => {
      const fetchMock = mockFetch(created)
      let stderr = ''
      const io: Io = { stdout: () => undefined, stderr: (t) => (stderr += t), isTTY: false }
      const code = await run(['account', 'create', '--hostname', HOST, '--card-type'], {
        io,
        env: { BCSC_TEST_TOKEN: TOKEN },
      })
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stderr, /Option '--card-type <value>' argument missing/)
    })
  })

  describe('help', () => {
    it('explains the random identity attributes and lists the card types, JSON fields and hostname', async () => {
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => undefined, isTTY: false }
      assert.equal(await run(['account', 'create', '--help'], { io, env: {} }), 0)
      assert.match(stdout, /Only the card type is sent/)
      assert.match(stdout, /generated at random by IAS when\s+omitted/)
      assert.match(stdout, /so NA is not accepted/)
      assert.match(stdout, /COMBO\|STANDALONE\|NONPHOTO\}/)
      assert.doesNotMatch(stdout, /NONPHOTO\|NA/)
      assert.match(stdout, /^JSON FIELDS$/m)
      assert.match(stdout, /^ {2}csn, birthDate, transactionId$/m)
      assert.match(stdout, /--hostname\b/)
    })
  })

  describe('--json and --jq', () => {
    it('returns exactly the requested fields', async () => {
      mockFetch(created)
      const all = await invoke(['--card-type', 'COMBO', '--json', 'csn,birthDate,transactionId'])
      assert.equal(all.code, 0, all.stderr)
      assert.deepEqual(JSON.parse(all.stdout), ACCOUNT)
      const one = await invoke(['--card-type', 'COMBO', '--json', 'csn'])
      assert.deepEqual(JSON.parse(one.stdout), { csn: ACCOUNT.csn })
    })

    it('rejects --jq without --json and sends nothing', async () => {
      const fetchMock = mockFetch(created)
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO', '--jq', '.csn'])
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /--jq requires --json/)
    })

    it('rejects an unknown field and sends nothing', async () => {
      const fetchMock = mockFetch(created)
      const { code, stderr } = await invoke(['--card-type', 'COMBO', '--json', 'csn,nope'])
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stderr, /Unknown JSON field: nope/)
    })

    it('hands only the selected fields to jq and prints its output', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'bcsc-test-jq-'))
      const env = stubJq(`echo "$@" > ${dir}/argv; /bin/cat > ${dir}/stdin; echo FILTERED`)
      mockFetch(created)
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO', '--json', 'csn', '--jq', '.csn'], env)
      assert.equal(code, 0, stderr)
      assert.equal(stdout, 'FILTERED\n')
      assert.equal(readFileSync(join(dir, 'argv'), 'utf8'), '-r .csn\n')
      assert.deepEqual(JSON.parse(readFileSync(join(dir, 'stdin'), 'utf8')), { csn: ACCOUNT.csn })
    })

    it('does not need jq for --dry-run', async () => {
      const fetchMock = mockFetch(created)
      const env = { BCSC_TEST_TOKEN: TOKEN, PATH: mkdtempSync(join(tmpdir(), 'bcsc-test-nojq-')) }
      const { code, stdout, stderr } = await invoke(
        ['--card-type', 'COMBO', '--json', 'csn', '--jq', '.csn', '--dry-run'],
        env
      )
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.ok(stdout.startsWith(`POST ${URL}\n`), stdout)
    })

    it('says jq is needed, and sends nothing, when jq is not installed', async () => {
      const fetchMock = mockFetch(created)
      const env = { BCSC_TEST_TOKEN: TOKEN, PATH: mkdtempSync(join(tmpdir(), 'bcsc-test-nojq-')) }
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO', '--json', 'csn', '--jq', '.csn'], env)
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /--jq needs the jq binary on PATH/)
    })

    it('does not mistake a directory named jq for the binary', async () => {
      const fetchMock = mockFetch(created)
      const dir = mkdtempSync(join(tmpdir(), 'bcsc-test-dirjq-'))
      mkdirSync(join(dir, 'jq'))
      const env = { BCSC_TEST_TOKEN: TOKEN, PATH: dir }
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO', '--json', 'csn', '--jq', '.csn'], env)
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /--jq needs the jq binary on PATH/)
    })

    it('prints the unfiltered JSON when jq fails after the account was created', async () => {
      // Echoes stdin to stderr so a leak of account data into the error message would show.
      const env = stubJq('/bin/cat >&2; exit 3')
      const fetchMock = mockFetch(created)
      const { code, stdout, stderr } = await invoke(
        ['--card-type', 'COMBO', '--json', 'csn,birthDate', '--jq', '.x'],
        env
      )
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.deepEqual(JSON.parse(stdout), { csn: ACCOUNT.csn, birthDate: ACCOUNT.birthDate })
      assert.match(stderr, /--jq failed after the account was created, so the unfiltered JSON was printed instead/)
      for (const value of Object.values(ACCOUNT)) assert.ok(!stderr.includes(value), stderr)
    })
  })

  describe('dry run and auth', () => {
    it('prints the request with the token redacted, and needs no login', async () => {
      const fetchMock = mockFetch(created)
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO', '--dry-run'], {})
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.ok(stdout.startsWith(`POST ${URL}\n`), stdout)
      assert.match(stdout, /Authorization: Bearer \[REDACTED\]/)
      assert.ok(stdout.includes(JSON.stringify({ cardType: 'COMBO' }, null, 2)), stdout)
    })

    it('asks for a login, and sends nothing, when there is no token', async () => {
      const fetchMock = mockFetch(created)
      const env = { XDG_CONFIG_HOME: mkdtempSync(join(tmpdir(), 'bcsc-test-')) }
      const { code, stderr } = await invoke(['--card-type', 'COMBO'], env)
      assert.notEqual(code, 0)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stderr, /Not logged in/)
    })

    it('exits 4 on a 401', async () => {
      mockFetch(() => new Response(null, { status: 401 }))
      const { code, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 4)
      assert.match(stderr, /token is missing, expired or invalid/)
    })
  })

  describe('failures', () => {
    it('explains a 400 as no account created', async () => {
      mockFetch(() => new Response(null, { status: 400 }))
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 1)
      assert.equal(stdout, '')
      assert.match(stderr, /no account was created/)
      assert.match(stderr, /check the IAS server logs/)
    })

    it('names the host and --hostname on a 404', async () => {
      mockFetch(() => new Response(null, { status: 404 }))
      const { code, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 1)
      assert.match(stderr, /No account endpoint was found on iddev\.gov\.bc\.ca\. Check --hostname/)
    })

    for (const status of [500, 502, 503, 504, 507, 599]) {
      it(`says an account may have been created after a ${status}, and does not retry`, async () => {
        const fetchMock = mockFetch(() => new Response(null, { status }))
        const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO'])
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(
          stderr,
          new RegExp(`status ${status} after the request was sent, so an account may have been created`)
        )
        assert.match(stderr, /creates another one/)
        assert.doesNotMatch(stderr, /check the registration|Retry/)
      })
    }

    it('keeps the shared message for a 501', async () => {
      mockFetch(() => new Response(null, { status: 501 }))
      const { code, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 1)
      assert.match(stderr, /does not implement this operation/)
      assert.doesNotMatch(stderr, /may have been created/)
    })

    it('never follows a redirect', async () => {
      const fetchMock = mockFetch(
        () => new Response(null, { status: 307, headers: { Location: 'https://other.example/' } })
      )
      const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.equal(stdout, '')
      assert.match(stderr, /IAS answered with a redirect \(status 307\)\. An account may have been created/)
    })

    for (const [name, cause] of [
      ['a timeout', Object.assign(new Error('timed out'), { name: 'TimeoutError' })],
      [
        'a connection reset',
        Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET', message: 'read ECONNRESET' } }),
      ],
    ] as const) {
      it(`gives the account wording after ${name}`, async () => {
        const fetchMock = mockFetch(() => Promise.reject(cause))
        const { code, stderr } = await invoke(['--card-type', 'COMBO'])
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.match(stderr, /may have been sent/)
        assert.match(stderr, /An account may have been created/)
        assert.doesNotMatch(stderr, /check the registration/)
      })
    }

    it('says nothing was sent when the connection was refused', async () => {
      mockFetch(() =>
        Promise.reject(
          Object.assign(new TypeError('fetch failed'), {
            cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' },
          })
        )
      )
      const { code, stderr } = await invoke(['--card-type', 'COMBO'])
      assert.equal(code, 1)
      assert.match(stderr, /Nothing was sent/)
    })

    const unexpected = [
      ['a missing csn', () => jsonResponse({ birthDate: ACCOUNT.birthDate, transactionId: ACCOUNT.transactionId })],
      ['a missing birthDate', () => jsonResponse({ csn: ACCOUNT.csn, transactionId: ACCOUNT.transactionId })],
      ['a missing transactionId', () => jsonResponse({ csn: ACCOUNT.csn, birthDate: ACCOUNT.birthDate })],
      ['a blank csn', () => jsonResponse({ ...ACCOUNT, csn: '  ' })],
      ['a blank transactionId', () => jsonResponse({ ...ACCOUNT, transactionId: '' })],
      ['a blank birthDate', () => jsonResponse({ ...ACCOUNT, birthDate: '' })],
      ['a numeric csn', () => jsonResponse({ ...ACCOUNT, csn: 42 })],
      ['a numeric transactionId', () => jsonResponse({ ...ACCOUNT, transactionId: 1234 })],
      ['a numeric birthDate', () => jsonResponse({ ...ACCOUNT, birthDate: 19900517 })],
      ['an impossible date', () => jsonResponse({ ...ACCOUNT, birthDate: '2001-02-30' })],
      ['year 0000', () => jsonResponse({ ...ACCOUNT, birthDate: '0000-01-01' })],
      ['a 201 with a full account body', () => jsonResponse(ACCOUNT, 201)],
      ['a date without separators', () => jsonResponse({ ...ACCOUNT, birthDate: '20010101' })],
      ['a body that is not JSON', () => new Response('created', { status: 200 })],
      ['a 204', () => new Response(null, { status: 204 })],
    ] as const
    for (const [name, respond] of unexpected) {
      it(`reports an unknown outcome for ${name}`, async () => {
        mockFetch(respond)
        const { code, stdout, stderr } = await invoke(['--card-type', 'COMBO'])
        assert.equal(code, 1)
        assert.equal(stdout, '')
        assert.match(stderr, /IAS answered unexpectedly\. An account may have been created/)
        for (const value of Object.values(ACCOUNT)) assert.ok(!stderr.includes(value), stderr)
      })
    }
  })
})
