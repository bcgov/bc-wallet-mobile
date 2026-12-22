import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, it, mock } from 'node:test'
import { run } from './cli.ts'
import { writeCachedToken, writeHosts } from './config.ts'
import type { Io } from './spec.ts'
import { bodyText } from './test-support.ts'

const HOST = 'iddev.gov.bc.ca'
const URL = `https://${HOST}/test/idv/v1/accounts/G0009012/address-update`
const TOKEN = 'sentinel-token-value'
const ADDRESS_FLAGS = ['--line1', '1 MAIN ST', '--city', 'VICTORIA', '--province', 'BC', '--postal-code', 'V8W1A1']
const BODY = {
  cardAddressLine1: '1 MAIN ST',
  cardAddressLine2: 'VICTORIA BC',
  city: 'VICTORIA',
  province: 'BC',
  postalCode: 'V8W1A1',
}

const emptyConfigHome = (): string => mkdtempSync(join(tmpdir(), 'bcsc-test-'))

const invoke = async (
  argv: string[] = ADDRESS_FLAGS,
  env: NodeJS.ProcessEnv = { BCSC_TEST_TOKEN: TOKEN },
  csn = 'G0009012'
) => {
  let stdout = ''
  let stderr = ''
  const io: Io = { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), isTTY: false }
  const code = await run(['address', 'update', csn, ...argv, '--hostname', HOST], { io, env })
  return { code, stdout, stderr }
}

const mockFetch = (respond: () => Response | Promise<Response>) =>
  mock.method(globalThis, 'fetch', async (_url: string, _init: RequestInit) => respond())

const sentRequest = (fetchMock: ReturnType<typeof mockFetch>, index: number) =>
  fetchMock.mock.calls[index].arguments as unknown as [string, RequestInit]

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const received = () => jsonResponse({ csn: 'G0009012', incomingAddressUpdateId: 42, status: 'Received' })

const withFlag = (name: string, value?: string): string[] => {
  const argv = [...ADDRESS_FLAGS]
  const index = argv.indexOf(`--${name}`)
  if (value === undefined) argv.splice(index, 2)
  else argv[index + 1] = value
  return argv
}

afterEach(() => mock.restoreAll())

describe('address update', () => {
  describe('updates the address with no token handling by the caller', () => {
    it('posts the address with the caller-supplied token and reports the update id', async () => {
      const fetchMock = mockFetch(received)
      const { code, stdout, stderr } = await invoke()
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 1)
      const [url, init] = sentRequest(fetchMock, 0)
      assert.equal(url, URL)
      assert.equal(init.method, 'POST')
      assert.equal(init.redirect, 'manual')
      assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`)
      assert.deepEqual(JSON.parse(await bodyText(init.body)), BODY)
      assert.match(stdout, new RegExp(`IAS accepted the address update for G0009012 on ${HOST} \\(update 42\\)`))
      assert.match(stdout, /processed after the response and may not be applied/)
    })

    it('sends the CSN and host it was given', async () => {
      const fetchMock = mockFetch(received)
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
      const code = await run(['address', 'update', 'k1234567', ...ADDRESS_FLAGS, '--hostname', 'idsit.gov.bc.ca'], {
        io,
        env: { BCSC_TEST_TOKEN: TOKEN },
      })
      assert.equal(code, 0)
      assert.equal(sentRequest(fetchMock, 0)[0], 'https://idsit.gov.bc.ca/test/idv/v1/accounts/K1234567/address-update')
      assert.match(stdout, /for K1234567 on idsit\.gov\.bc\.ca/)
    })

    it('omits the update id when IAS does not return one', async () => {
      mockFetch(() => jsonResponse({ status: 'Received' }))
      const { code, stdout } = await invoke()
      assert.equal(code, 0)
      assert.match(stdout, new RegExp(`for G0009012 on ${HOST}\\. It is processed`))
    })

    it('uses the saved login when no token is supplied', async () => {
      const env = { XDG_CONFIG_HOME: emptyConfigHome() }
      writeHosts(env, { hosts: { [HOST]: { activeClient: 'tester', clients: { tester: { source: 'keychain' } } } } })
      writeCachedToken(env, HOST, 'tester', {
        accessToken: 'saved-token',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      })
      const fetchMock = mockFetch(received)
      const { code, stderr } = await invoke(ADDRESS_FLAGS, env)
      assert.equal(code, 0, stderr)
      assert.equal((sentRequest(fetchMock, 0)[1].headers as Record<string, string>).Authorization, 'Bearer saved-token')
    })

    it('asks for a login, and sends nothing, when there is no token', async () => {
      const fetchMock = mockFetch(received)
      const { code, stderr } = await invoke(ADDRESS_FLAGS, { XDG_CONFIG_HOME: emptyConfigHome() })
      assert.notEqual(code, 0)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stderr, /Not logged in/)
    })

    it('rejects a malformed token without echoing it and sends nothing', async () => {
      const token = 'secret-part-one\nsecret-part-two'
      const fetchMock = mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        new Headers(init.headers)
        return received()
      })
      const { code, stdout, stderr } = await invoke(ADDRESS_FLAGS, { BCSC_TEST_TOKEN: token })
      assert.equal(code, 4)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.ok(!stderr.includes('secret-part'), stderr)
      assert.match(stderr, /The token is malformed, so nothing was sent\. Check BCSC_TEST_TOKEN/)
    })

    it('--dry-run prints the request with the token redacted, sends nothing and needs no login', async () => {
      const fetchMock = mockFetch(received)
      const { code, stdout, stderr } = await invoke([...ADDRESS_FLAGS, '--dry-run'], {
        XDG_CONFIG_HOME: emptyConfigHome(),
      })
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.ok(stdout.startsWith(`POST ${URL}\n`), stdout)
      assert.match(stdout, /Authorization: Bearer \[REDACTED\]/)
      assert.ok(stdout.includes(JSON.stringify(BODY, null, 2)), stdout)
      assert.doesNotMatch(stdout, /IAS accepted/)
    })
  })

  describe('takes a CSN, not a usercode', () => {
    it('--help says so and lists --hostname', async () => {
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
      const code = await run(['address', 'update', '--help'], { io, env: {} })
      assert.equal(code, 0)
      assert.match(stdout, /CSN, not a\s+usercode/)
      assert.match(stdout, /--hostname/)
    })

    for (const [name, csn] of [
      ['a hyphenated usercode', 'NCNF-ZNTB'],
      ['a blank CSN', ''],
      ['a CSN with an inner space', 'G000 9012'],
    ]) {
      it(`rejects ${name} before sending`, async () => {
        const fetchMock = mockFetch(received)
        const { code, stdout, stderr } = await invoke(ADDRESS_FLAGS, undefined, csn)
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.equal(stdout, '')
        assert.ok(stderr.includes('not a usercode'), stderr)
      })
    }

    it('sends a padded lowercase CSN trimmed and uppercase', async () => {
      const fetchMock = mockFetch(received)
      const { code } = await invoke(ADDRESS_FLAGS, undefined, ' g0009012 ')
      assert.equal(code, 0)
      assert.equal(sentRequest(fetchMock, 0)[0], URL)
    })
  })

  describe('sends city and province uppercase', () => {
    it('uppercases city, province and postal code and derives the second address line', async () => {
      const fetchMock = mockFetch(received)
      const { code } = await invoke([
        '--line1',
        '  1 MAIN ST ',
        '--city',
        'victoria',
        '--province',
        'bc',
        '--postal-code',
        'v8w1a1',
      ])
      assert.equal(code, 0)
      assert.deepEqual(JSON.parse(await bodyText(sentRequest(fetchMock, 0)[1].body)), BODY)
    })

    it('--help explains that IAS reads city and province from the address lines', async () => {
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
      await run(['address', 'update', '--help'], { io, env: {} })
      assert.match(stdout, /IAS reads the city and province from the address lines/)
      assert.match(stdout, /uppercased and also sent as the second address\s+line/)
      assert.match(stdout, /address\s+repair/)
    })
  })

  describe('requires every address flag', () => {
    for (const flag of ['line1', 'city', 'province', 'postal-code']) {
      for (const [name, value] of [
        ['missing', undefined],
        ['blank', '  '],
      ]) {
        it(`rejects --${flag} when ${name}`, async () => {
          const fetchMock = mockFetch(received)
          const { code, stdout, stderr } = await invoke(withFlag(flag, value))
          assert.equal(code, 1)
          assert.equal(fetchMock.mock.callCount(), 0)
          assert.equal(stdout, '')
          assert.match(stderr, new RegExp(`--${flag} is required\\.`))
        })
      }
    }

    it('does not otherwise validate the address, so address repair can be exercised', async () => {
      const fetchMock = mockFetch(received)
      const { code } = await invoke(['--line1', '?', '--city', 'Nowhere', '--province', 'zz', '--postal-code', '123'])
      assert.equal(code, 0)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.deepEqual(JSON.parse(await bodyText(sentRequest(fetchMock, 0)[1].body)), {
        cardAddressLine1: '?',
        cardAddressLine2: 'NOWHERE ZZ',
        city: 'NOWHERE',
        province: 'ZZ',
        postalCode: '123',
      })
    })
  })

  describe('failures', () => {
    it('explains a 400 as the card-in-effect precondition', async () => {
      mockFetch(() => new Response(null, { status: 400 }))
      const { code, stderr } = await invoke()
      assert.equal(code, 1)
      assert.match(stderr, /card in effect/)
      assert.match(stderr, /use the new CSN/)
    })

    it('reminds the caller of the CSN-not-usercode mix-up on a 400 for an unhyphenated usercode', async () => {
      mockFetch(() => new Response(null, { status: 400 }))
      const { code, stderr } = await invoke(ADDRESS_FLAGS, undefined, 'NCNFZNTB')
      assert.equal(code, 1)
      assert.match(stderr, /Check that you passed a CSN, not a usercode/)
    })

    it('names the host on a 404', async () => {
      mockFetch(() => new Response(null, { status: 404 }))
      const { code, stderr } = await invoke()
      assert.equal(code, 1)
      assert.ok(stderr.includes(`on ${HOST}`), stderr)
      assert.match(stderr, /--hostname/)
      assert.doesNotMatch(stderr, /no such usercode/)
    })

    it('keeps the shared scope message for a 403 with insufficient_scope', async () => {
      mockFetch(
        () => new Response(null, { status: 403, headers: { 'WWW-Authenticate': 'Bearer error="insufficient_scope"' } })
      )
      const { code, stderr } = await invoke()
      assert.equal(code, 1)
      assert.match(stderr, /lacks the scope/)
    })

    for (const status of [500, 502, 503, 504, 599]) {
      it(`does not retry a ${status} and says to check the address first`, async () => {
        const fetchMock = mockFetch(() => new Response(null, { status }))
        const { code, stdout, stderr } = await invoke()
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(stderr, /may have accepted the update/)
        assert.match(stderr, /check the account address before retrying/)
      })
    }

    it('keeps the not-implemented message for a 501', async () => {
      mockFetch(() => new Response(null, { status: 501 }))
      const { code, stderr } = await invoke()
      assert.equal(code, 1)
      assert.match(stderr, /does not implement this operation/)
      assert.doesNotMatch(stderr, /may have accepted/)
    })

    it('never follows a 307', async () => {
      const fetchMock = mockFetch(
        () => new Response(null, { status: 307, headers: { Location: 'https://other.example/' } })
      )
      const { code, stdout, stderr } = await invoke()
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.equal(stdout, '')
      assert.match(
        stderr,
        /IAS answered with a redirect \(status 307\)\. The outcome is unknown; check the account address/
      )
    })

    it('gives the address-check wording after a connection reset', async () => {
      const cause = Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNRESET', message: 'read ECONNRESET' },
      })
      const fetchMock = mockFetch(() => Promise.reject(cause))
      const { code, stdout, stderr } = await invoke()
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.equal(stdout, '')
      assert.match(stderr, /may have been sent/)
      assert.match(stderr, /check the account address before retrying/)
    })

    const unexpected = [
      ['a 200 without status Received', () => jsonResponse({ status: 'Rejected' })],
      ['a 200 with a non-JSON body', () => new Response('ok', { status: 200 })],
      ['a 202 with a Received body', () => jsonResponse({ status: 'Received', incomingAddressUpdateId: 1 }, 202)],
      ['an empty 204', () => new Response(null, { status: 204 })],
    ] as const
    for (const [name, respond] of unexpected) {
      it(`reports an unknown outcome for ${name}`, async () => {
        mockFetch(respond)
        const { code, stdout, stderr } = await invoke()
        assert.equal(code, 1)
        assert.equal(stdout, '')
        assert.match(stderr, /IAS answered unexpectedly\. The outcome is unknown; check the account address/)
      })
    }
  })
})
