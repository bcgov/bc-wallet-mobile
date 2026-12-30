import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import readline from 'node:readline/promises'
import { afterEach, describe, it, mock } from 'node:test'
import { run } from './cli.ts'
import { writeCachedToken, writeHosts } from './config.ts'
import type { Io } from './spec.ts'
import { bodyText } from './test-support.ts'

const HOST = 'iddev.gov.bc.ca'
const TOKEN = 'sentinel-token-value'
const urlFor = (host = HOST): string => `https://${host}/test/idv/v1/accounts/NCNFZNTB/card-status`

const emptyConfigHome = (): string => mkdtempSync(join(tmpdir(), 'bcsc-test-'))

const invokeCard = async (
  action: string,
  argv: string[] = [],
  {
    env = { BCSC_TEST_TOKEN: TOKEN },
    usercode = 'NCNF-ZNTB',
    isTTY = false,
    hostname = HOST,
  }: { env?: NodeJS.ProcessEnv; usercode?: string; isTTY?: boolean; hostname?: string | null } = {}
) => {
  let stdout = ''
  let stderr = ''
  const io: Io = { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), isTTY }
  const host = hostname === null ? [] : ['--hostname', hostname]
  const code = await run(['card', action, usercode, ...argv, ...host], { io, env })
  return { code, stdout, stderr }
}

const UNKNOWN_OUTCOME =
  /IAS may have applied the change\. Running the same command again straight away is safe: it either applies the change or IAS rejects it with a 400 because the card is no longer in the state the command needs\./
const redirectUnknown = (status: number): RegExp =>
  new RegExp(`IAS answered with a redirect \\(status ${status}\\)\\. ${UNKNOWN_OUTCOME.source}`)

const emptyOk = () => new Response(null, { status: 200 })

const mockFetch = (respond: () => Response | Promise<Response> = emptyOk) =>
  mock.method(globalThis, 'fetch', async (_url: string, _init: RequestInit) => respond())

const sentRequest = (fetchMock: ReturnType<typeof mockFetch>, index: number) =>
  fetchMock.mock.calls[index].arguments as unknown as [string, RequestInit]

const answerPrompt = (answer: string) => {
  mock.method(readline, 'createInterface', () => ({ question: async () => answer, close: () => {} }))
  syncBuiltinESMExports()
}

afterEach(() => {
  mock.restoreAll()
  syncBuiltinESMExports()
})

const ACTIONS = [
  { action: 'suspend', args: [] as string[], event: 'SUSPEND', done: 'Suspended' },
  { action: 'unsuspend', args: [] as string[], event: 'UNSUSPEND', done: 'Unsuspended' },
  { action: 'cancel', args: ['--yes'], event: 'CANCEL', done: 'Cancelled' },
]

describe('card suspend, unsuspend and cancel', () => {
  for (const { action, args, event, done } of ACTIONS) {
    describe(action, () => {
      it('posts the matching event with the supplied token and reports it', async () => {
        const fetchMock = mockFetch()
        const { code, stdout, stderr } = await invokeCard(action, args)
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 1)
        const [url, init] = sentRequest(fetchMock, 0)
        assert.equal(url, urlFor())
        assert.equal(init.method, 'POST')
        assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`)
        assert.equal(await bodyText(init.body), JSON.stringify({ cardEventType: event }))
        assert.equal(stdout, `${done} the card for NCNFZNTB on ${HOST}.\n`)
      })

      it('sends the body as a stream, so undici cannot resend it after a 421', async () => {
        const fetchMock = mockFetch()
        await invokeCard(action, args)
        const init = sentRequest(fetchMock, 0)[1] as RequestInit & { duplex?: string }
        assert.notEqual(typeof init.body, 'string')
        assert.ok(init.body instanceof ReadableStream)
        assert.equal(init.duplex, 'half')
        assert.deepEqual(JSON.parse(await bodyText(init.body)), { cardEventType: event })
      })

      for (const status of [307, 308]) {
        it(`sends with manual redirects and never follows a ${status}`, async () => {
          const fetchMock = mockFetch(
            () => new Response(null, { status, headers: { Location: 'https://other.example/' } })
          )
          const { code, stdout, stderr } = await invokeCard(action, args)
          assert.equal(code, 1)
          assert.equal(fetchMock.mock.callCount(), 1)
          assert.equal(sentRequest(fetchMock, 0)[1].redirect, 'manual')
          assert.equal(stdout, '')
          assert.match(stderr, redirectUnknown(status))
        })
      }

      it('uses the saved login when no token is supplied', async () => {
        const env = { XDG_CONFIG_HOME: emptyConfigHome() }
        writeHosts(env, { hosts: { [HOST]: { activeClient: 'tester', clients: { tester: { source: 'keychain' } } } } })
        writeCachedToken(env, HOST, 'tester', {
          accessToken: 'saved-token',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        })
        const fetchMock = mockFetch()
        const { code, stderr } = await invokeCard(action, args, { env })
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(
          (sentRequest(fetchMock, 0)[1].headers as Record<string, string>).Authorization,
          'Bearer saved-token'
        )
      })

      it('asks for a login, and sends nothing, when there is no token', async () => {
        const fetchMock = mockFetch()
        const { code, stderr } = await invokeCard(action, args, { env: { XDG_CONFIG_HOME: emptyConfigHome() } })
        assert.notEqual(code, 0)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.match(stderr, /Not logged in/)
      })

      for (const [name, hostname, envHost] of [
        ['--hostname over BCSC_TEST_HOST', 'idsit.gov.bc.ca', HOST],
        ['BCSC_TEST_HOST when --hostname is not given', null, 'idsit.gov.bc.ca'],
      ] as const) {
        it(`uses ${name}`, async () => {
          const fetchMock = mockFetch()
          const { code, stdout } = await invokeCard(action, args, {
            env: { BCSC_TEST_TOKEN: TOKEN, BCSC_TEST_HOST: envHost },
            hostname,
          })
          assert.equal(code, 0)
          assert.equal(sentRequest(fetchMock, 0)[0], urlFor('idsit.gov.bc.ca'))
          assert.match(stdout, /on idsit\.gov\.bc\.ca\./)
        })
      }

      it('prints the request with a redacted token and sends nothing', async () => {
        const fetchMock = mockFetch()
        const { code, stdout, stderr } = await invokeCard(action, [...args, '--dry-run'])
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.ok(stdout.startsWith(`POST ${urlFor()}\n`), stdout)
        assert.match(stdout, /Authorization: Bearer \[REDACTED\]/)
        assert.ok(stdout.includes(`"cardEventType": "${event}"`), stdout)
        assert.ok(!stdout.includes(TOKEN) && !stderr.includes(TOKEN))
      })

      it('needs no token for a dry run', async () => {
        const fetchMock = mockFetch()
        const { code, stdout, stderr } = await invokeCard(action, ['--dry-run'], {
          env: { XDG_CONFIG_HOME: emptyConfigHome() },
        })
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.match(stdout, new RegExp(`"cardEventType": "${event}"`))
      })

      it('rejects a malformed usercode and sends nothing, also for a dry run', async () => {
        const fetchMock = mockFetch()
        for (const extra of [[], ['--dry-run']]) {
          const { code, stdout, stderr } = await invokeCard(action, [...args, ...extra], { usercode: 'NCNF-ZNT' })
          assert.equal(code, 1)
          assert.equal(stdout, '')
          assert.ok(stderr.includes('is not a usercode'), stderr)
        }
        assert.equal(fetchMock.mock.callCount(), 0)
      })

      for (const [name, respond] of [
        ['an empty 204', () => new Response(null, { status: 204 })],
        ['a 200 with a body', () => new Response('<html>login</html>', { status: 200 })],
        [
          'a 200 whose body cannot be read',
          () =>
            new Response(new ReadableStream({ start: (controller) => controller.error(new Error('stream failed')) }), {
              status: 200,
            }),
        ],
      ] as const) {
        it(`reports an unknown outcome for ${name}`, async () => {
          mockFetch(respond)
          const { code, stdout, stderr } = await invokeCard(action, args)
          assert.equal(code, 1)
          assert.equal(stdout, '')
          assert.match(stderr, new RegExp(`IAS answered unexpectedly\\. ${UNKNOWN_OUTCOME.source}`))
        })
      }

      it('explains a 404 as a missing endpoint, not a missing usercode', async () => {
        mockFetch(() => new Response(null, { status: 404 }))
        const { code, stderr } = await invokeCard(action, args)
        assert.equal(code, 1)
        assert.ok(stderr.includes(`on ${HOST}`), stderr)
        assert.match(stderr, /--hostname/)
        assert.doesNotMatch(stderr, /no such usercode/)
      })

      for (const status of [500, 502, 503, 504, 599]) {
        it(`does not retry a ${status} and says running it again is safe`, async () => {
          const fetchMock = mockFetch(() => new Response(null, { status }))
          const { code, stdout, stderr } = await invokeCard(action, args)
          assert.equal(code, 1)
          assert.equal(fetchMock.mock.callCount(), 1)
          assert.equal(stdout, '')
          assert.match(stderr, new RegExp(`status ${status} after the request was sent`))
          assert.match(stderr, UNKNOWN_OUTCOME)
        })
      }

      it('keeps the not-implemented message for a 501', async () => {
        mockFetch(() => new Response(null, { status: 501 }))
        const { code, stderr } = await invokeCard(action, args)
        assert.equal(code, 1)
        assert.match(stderr, /does not implement this operation/)
      })

      it('gives the card-status wording after a connection reset', async () => {
        const fetchMock = mockFetch(() =>
          Promise.reject(
            Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET', message: 'read ECONNRESET' } })
          )
        )
        const { code, stdout, stderr } = await invokeCard(action, args)
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(stderr, /may have been sent/)
        assert.match(stderr, UNKNOWN_OUTCOME)
      })

      it('says nothing was sent when the host cannot be found', async () => {
        mockFetch(() =>
          Promise.reject(
            Object.assign(new TypeError('fetch failed'), {
              cause: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' },
            })
          )
        )
        const { code, stderr } = await invokeCard(action, args)
        assert.equal(code, 1)
        assert.match(stderr, /Nothing was sent/)
      })
    })
  }

  describe('400', () => {
    const cases = [
      ['suspend', /only while the current card is Activated\./, /already be Suspended or Deactivated/],
      ['unsuspend', /only while the current card is Suspended\./, /already be Activated, or Deactivated/],
      ['cancel', /only while the current card is Activated or Suspended\./, /already be Deactivated/],
    ] as const
    for (const [action, required, applied] of cases) {
      it(`names the state ${action} needs and the already-applied case`, async () => {
        mockFetch(() => new Response(null, { status: 400 }))
        const { code, stderr } = await invokeCard(action, action === 'cancel' ? ['--yes'] : [])
        assert.equal(code, 1)
        assert.match(stderr, required)
        assert.match(stderr, applied)
        assert.match(stderr, /earlier run failed without a clear answer/)
      })
    }
  })

  describe('cancel confirmation', () => {
    it('refuses without a terminal and without --yes, and sends nothing', async () => {
      const fetchMock = mockFetch()
      const { code, stdout, stderr } = await invokeCard('cancel')
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /cannot reverse it/)
      assert.match(stderr, /Re-run with --yes/)
    })

    it('exits 2 and sends nothing when the answer is no', async () => {
      const fetchMock = mockFetch()
      answerPrompt('n')
      const { code, stdout, stderr } = await invokeCard('cancel', [], { isTTY: true })
      assert.equal(code, 2)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /Cancelled; nothing was sent\./)
    })

    it('sends the cancel when the answer is yes', async () => {
      const fetchMock = mockFetch()
      answerPrompt('y')
      const { code, stdout, stderr } = await invokeCard('cancel', [], { isTTY: true })
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.equal(await bodyText(sentRequest(fetchMock, 0)[1].body), JSON.stringify({ cardEventType: 'CANCEL' }))
      assert.match(stdout, /Cancelled the card for NCNFZNTB/)
      assert.match(stderr, /cannot reverse it/)
    })

    it('names the host in the question', async () => {
      const questions: string[] = []
      mock.method(readline, 'createInterface', () => ({
        question: async (text: string) => (questions.push(text), 'n'),
        close: () => {},
      }))
      syncBuiltinESMExports()
      await invokeCard('cancel', [], { isTTY: true, hostname: 'idsit.gov.bc.ca' })
      assert.equal(questions.length, 1)
      assert.match(questions[0], /Cancel the card for NCNFZNTB on idsit\.gov\.bc\.ca\?/)
    })

    it('does not prompt for a dry run', async () => {
      const fetchMock = mockFetch()
      const { code, stdout, stderr } = await invokeCard('cancel', ['--dry-run'])
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.doesNotMatch(stderr, /cannot reverse it|--yes/)
      assert.match(stdout, /CANCEL/)
    })

    it('suspend and unsuspend reject --yes as an unknown option and send nothing', async () => {
      const fetchMock = mockFetch()
      for (const action of ['suspend', 'unsuspend']) {
        const { code, stderr } = await invokeCard(action, ['--yes'])
        assert.equal(code, 1)
        assert.match(stderr, /Unknown option '--yes'/)
      }
      assert.equal(fetchMock.mock.callCount(), 0)
    })

    for (const action of ['suspend', 'unsuspend']) {
      it(`${action} sends without a prompt or the cancel notice on a terminal`, async () => {
        const fetchMock = mockFetch()
        const createInterface = mock.method(readline, 'createInterface', () => ({
          question: async () => 'n',
          close: () => {},
        }))
        syncBuiltinESMExports()
        const { code, stderr } = await invokeCard(action, [], { isTTY: true })
        assert.equal(code, 0, stderr)
        assert.equal(createInterface.mock.callCount(), 0)
        assert.doesNotMatch(stderr, /cannot reverse it/)
        assert.equal(fetchMock.mock.callCount(), 1)
      })
    }
  })

  describe('--help', () => {
    it('cancel states the confirmation, --yes, --hostname and that unsuspend cannot reverse it', async () => {
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
      const code = await run(['card', 'cancel', '--help'], { io, env: {} })
      assert.equal(code, 0)
      assert.match(stdout, /Asks for confirmation before sending/)
      assert.match(stdout, /--yes/)
      assert.match(stdout, /--hostname/)
      assert.match(stdout, /Card unsuspend cannot reverse\s+a cancel/)
    })

    for (const { action, args } of ACTIONS) {
      it(`${action} shows a runnable example and a dry-run example`, async () => {
        let stdout = ''
        const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
        await run(['card', action, '--help'], { io, env: {} })
        const example = `bcsc-test card ${action} NCNF-ZNTB`
        assert.ok(stdout.includes(`$ ${example}\n`), stdout)
        assert.ok(stdout.includes(`$ ${example} --dry-run`), stdout)
        if (args.includes('--yes')) assert.ok(stdout.includes(`$ ${example} --yes`), stdout)
      })
    }
  })
})

describe('card renew', () => {
  const RENEW_URL = `https://${HOST}/test/idv/v1/accounts/NCNFZNTB/card-renewal`
  const EXPIRY = ['--expiry', '2036-12-01']
  const SEND = [...EXPIRY, '--yes']
  const RENEW_UNKNOWN =
    /IAS may have issued the new card\. Running the command again is not a plain retry: each successful run retires the current card and issues another, and if this run worked the same date is now the current expiry, so a second run is expected to be a replace\. This command cannot undo a renewal or look up the new CSN/
  const CARD_STATUS_RETRY_TEXT = /Running the same command again straight away is safe/

  const issued = (registrationProcessType = 'RENEW_SERVICES_CARD', status = 200) =>
    Response.json({ csn: 'C12345678', registrationProcessType }, { status })
  const mockIssued = () => mockFetch(() => issued())
  const renew = (argv: string[] = SEND, options?: Parameters<typeof invokeCard>[2]) =>
    invokeCard('renew', argv, options)
  const captureQuestions = (answer: string): string[] => {
    const questions: string[] = []
    mock.method(readline, 'createInterface', () => ({
      question: async (text: string) => (questions.push(text), answer),
      close: () => {},
    }))
    syncBuiltinESMExports()
    return questions
  }

  describe('request', () => {
    it('posts the expiry once with the supplied token and reports the new card', async () => {
      const fetchMock = mockIssued()
      const { code, stdout, stderr } = await renew()
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 1)
      const [url, init] = sentRequest(fetchMock, 0)
      assert.equal(url, RENEW_URL)
      assert.equal(init.method, 'POST')
      assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`)
      assert.equal(await bodyText(init.body), '{"cardExpiryDate":"2036-12-01"}')
      assert.equal(stdout, `Renewed the card for NCNFZNTB on ${HOST}.\nCSN: C12345678\n`)
    })

    it('takes the wording from the response, so a replace is reported as one', async () => {
      mockFetch(() => issued('REPLACE_SERVICES_CARD'))
      const { code, stdout } = await renew()
      assert.equal(code, 0)
      assert.equal(stdout, `Replaced the card for NCNFZNTB on ${HOST}.\nCSN: C12345678\n`)
    })

    it('sends the body as a stream with manual redirects, so it cannot be resent', async () => {
      const fetchMock = mockIssued()
      await renew()
      const init = sentRequest(fetchMock, 0)[1] as RequestInit & { duplex?: string }
      assert.ok(init.body instanceof ReadableStream)
      assert.equal(init.duplex, 'half')
      assert.equal(init.redirect, 'manual')
    })

    for (const status of [307, 308]) {
      it(`never follows a ${status} and says a second run is not a plain retry`, async () => {
        const fetchMock = mockFetch(
          () => new Response(null, { status, headers: { Location: 'https://other.example/' } })
        )
        const { code, stdout, stderr } = await renew()
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(
          stderr,
          new RegExp(`IAS answered with a redirect \\(status ${status}\\)\\. ${RENEW_UNKNOWN.source}`)
        )
      })
    }

    it('uses the saved login when no token is supplied', async () => {
      const env = { XDG_CONFIG_HOME: emptyConfigHome() }
      writeHosts(env, { hosts: { [HOST]: { activeClient: 'tester', clients: { tester: { source: 'keychain' } } } } })
      writeCachedToken(env, HOST, 'tester', {
        accessToken: 'saved-token',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      })
      const fetchMock = mockIssued()
      const { code, stderr } = await renew(SEND, { env })
      assert.equal(code, 0, stderr)
      assert.equal((sentRequest(fetchMock, 0)[1].headers as Record<string, string>).Authorization, 'Bearer saved-token')
    })

    it('asks for a login, and sends nothing, when there is no token', async () => {
      const fetchMock = mockIssued()
      const { code, stderr } = await renew(SEND, { env: { XDG_CONFIG_HOME: emptyConfigHome() } })
      assert.notEqual(code, 0)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stderr, /Not logged in/)
    })

    for (const [name, hostname, envHost] of [
      ['--hostname over BCSC_TEST_HOST', 'idsit.gov.bc.ca', HOST],
      ['BCSC_TEST_HOST when --hostname is not given', null, 'idsit.gov.bc.ca'],
    ] as const) {
      it(`uses ${name}`, async () => {
        const fetchMock = mockIssued()
        const { code, stdout } = await renew(SEND, {
          env: { BCSC_TEST_TOKEN: TOKEN, BCSC_TEST_HOST: envHost },
          hostname,
        })
        assert.equal(code, 0)
        assert.equal(sentRequest(fetchMock, 0)[0], 'https://idsit.gov.bc.ca/test/idv/v1/accounts/NCNFZNTB/card-renewal')
        assert.match(stdout, /on idsit\.gov\.bc\.ca\./)
      })
    }

    it('prints the request with a redacted token, and needs no token, prompt or --yes, for a dry run', async () => {
      const fetchMock = mockIssued()
      const createInterface = mock.method(readline, 'createInterface', () => ({
        question: async () => 'n',
        close: () => {},
      }))
      syncBuiltinESMExports()
      const { code, stdout, stderr } = await renew([...EXPIRY, '--dry-run'], {
        env: { XDG_CONFIG_HOME: emptyConfigHome() },
        isTTY: true,
      })
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(createInterface.mock.callCount(), 0)
      assert.ok(stdout.startsWith(`POST ${RENEW_URL}\n`), stdout)
      assert.match(stdout, /Authorization: Bearer \[REDACTED\]/)
      assert.ok(stdout.includes('"cardExpiryDate": "2036-12-01"'), stdout)
      assert.doesNotMatch(stderr, /--yes/)
    })

    it('keeps a supplied token out of the dry-run output', async () => {
      const fetchMock = mockIssued()
      const { code, stdout, stderr } = await renew([...EXPIRY, '--dry-run'], { env: { BCSC_TEST_TOKEN: TOKEN } })
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.match(stdout, /Authorization: Bearer \[REDACTED\]/)
      assert.ok(!stdout.includes(TOKEN) && !stderr.includes(TOKEN))
    })
  })

  describe('--expiry', () => {
    const rejected = async (argv: string[], message: RegExp, usercode?: string) => {
      const fetchMock = mockIssued()
      for (const extra of [[], ['--dry-run']]) {
        const { code, stdout, stderr } = await renew([...argv, ...extra], { usercode })
        assert.equal(code, 1)
        assert.equal(stdout, '')
        assert.match(stderr, message)
        assert.match(stderr, /Nothing was sent|is not a usercode/)
      }
      assert.equal(fetchMock.mock.callCount(), 0)
    }

    it('is required', async () => {
      await rejected(['--yes'], /--expiry is required/)
    })

    it('is required to be non-empty', async () => {
      await rejected(['--expiry', '', '--yes'], /--expiry is required/)
    })

    for (const value of [
      '2031-02-30',
      '2031-02-29',
      '2031-13-01',
      '2031-00-10',
      '2031-12-00',
      '0000-12-01',
      '2031-12-1',
      '01-12-2031',
      '2031/12/01',
      '2031-12-01T00:00:00-08:00',
      ' 2031-12-01',
      'tomorrow',
    ]) {
      it(`rejects ${JSON.stringify(value)} before anything is sent`, async () => {
        await rejected(['--expiry', value, '--yes'], /is not a valid expiry/)
      })
    }

    for (const value of ['2028-02-29', '2020-01-01']) {
      it(`accepts ${value} and sends it as typed`, async () => {
        const fetchMock = mockIssued()
        const { code, stdout, stderr } = await renew(['--expiry', value, '--dry-run'])
        assert.equal(code, 0, stderr)
        assert.equal(fetchMock.mock.callCount(), 0)
        assert.ok(stdout.includes(`"cardExpiryDate": "${value}"`), stdout)
      })
    }

    it('rejects a malformed usercode', async () => {
      await rejected(SEND, /is not a usercode/, 'NCNF-ZNT')
    })
  })

  describe('confirmation', () => {
    it('refuses without a terminal and without --yes, and sends nothing', async () => {
      const fetchMock = mockIssued()
      const { code, stdout, stderr } = await renew(EXPIRY)
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /issues a new one with a new CSN/)
      assert.match(stderr, /Re-run with --yes/)
    })

    it('still refuses without --yes when --json is given', async () => {
      const fetchMock = mockIssued()
      const { code, stdout, stderr } = await renew([...EXPIRY, '--json', 'csn'])
      assert.equal(code, 1)
      assert.equal(stdout, '')
      assert.match(stderr, /Re-run with --yes/)
      assert.equal(fetchMock.mock.callCount(), 0)
    })

    it('exits 2 and sends nothing when the answer is no', async () => {
      const fetchMock = mockIssued()
      answerPrompt('n')
      const { code, stdout, stderr } = await renew(EXPIRY, { isTTY: true })
      assert.equal(code, 2)
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.equal(stdout, '')
      assert.match(stderr, /Cancelled; nothing was sent\./)
    })

    it('sends the request when the answer is yes', async () => {
      const fetchMock = mockIssued()
      answerPrompt('y')
      const { code, stdout, stderr } = await renew(EXPIRY, { isTTY: true })
      assert.equal(code, 0, stderr)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.match(stdout, /Renewed the card for NCNFZNTB/)
    })

    it('names the usercode, host and date in the question', async () => {
      const questions = captureQuestions('n')
      await renew(EXPIRY, { isTTY: true, hostname: 'idsit.gov.bc.ca' })
      assert.equal(questions.length, 1)
      assert.match(
        questions[0],
        /Renew or replace the card for NCNFZNTB on idsit\.gov\.bc\.ca with expiry 2036-12-01\?/
      )
    })

    it('asks nothing before --expiry has been checked', async () => {
      const questions = captureQuestions('y')
      await renew(['--expiry', '2031-02-30'], { isTTY: true })
      assert.equal(questions.length, 0)
    })
  })

  describe('outcome', () => {
    for (const [name, respond] of [
      ['an empty 204', () => new Response(null, { status: 204 })],
      ['a 201 with a valid payload', () => issued('RENEW_SERVICES_CARD', 201)],
      ['a 200 with no csn', () => Response.json({ registrationProcessType: 'RENEW_SERVICES_CARD' })],
      ['a 200 with a blank csn', () => Response.json({ csn: '  ', registrationProcessType: 'RENEW_SERVICES_CARD' })],
      [
        'a 200 with a numeric csn',
        () => Response.json({ csn: 12345678, registrationProcessType: 'RENEW_SERVICES_CARD' }),
      ],
      [
        'a 200 with an unknown process type',
        () => Response.json({ csn: 'C12345678', registrationProcessType: 'OTHER' }),
      ],
      [
        'a 200 with an array as process type',
        () => Response.json({ csn: 'C12345678', registrationProcessType: ['RENEW_SERVICES_CARD'] }),
      ],
      ['a 200 with no process type', () => Response.json({ csn: 'C12345678' })],
      ['a 200 HTML page', () => new Response('<html>login</html>', { status: 200 })],
      [
        'a 200 whose body cannot be read',
        () =>
          new Response(new ReadableStream({ start: (controller) => controller.error(new Error('stream failed')) }), {
            status: 200,
          }),
      ],
    ] as const) {
      it(`reports an unknown outcome for ${name}`, async () => {
        const fetchMock = mockFetch(respond)
        const { code, stdout, stderr } = await renew()
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(stderr, new RegExp(`IAS answered unexpectedly\\. ${RENEW_UNKNOWN.source}`))
      })
    }

    for (const status of [500, 502, 503, 504, 599]) {
      it(`does not retry a ${status} and does not call a second run safe`, async () => {
        const fetchMock = mockFetch(() => new Response(null, { status }))
        const { code, stdout, stderr } = await renew()
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 1)
        assert.equal(stdout, '')
        assert.match(stderr, new RegExp(`status ${status} after the request was sent`))
        assert.match(stderr, RENEW_UNKNOWN)
        assert.doesNotMatch(stderr, CARD_STATUS_RETRY_TEXT)
      })
    }

    it('keeps the not-implemented message for a 501', async () => {
      mockFetch(() => new Response(null, { status: 501 }))
      const { code, stderr } = await renew()
      assert.equal(code, 1)
      assert.match(stderr, /does not implement this operation/)
    })

    it('gives the renew wording after a connection reset', async () => {
      const fetchMock = mockFetch(() =>
        Promise.reject(
          Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET', message: 'read ECONNRESET' } })
        )
      )
      const { code, stdout, stderr } = await renew()
      assert.equal(code, 1)
      assert.equal(fetchMock.mock.callCount(), 1)
      assert.equal(stdout, '')
      assert.match(stderr, /may have been sent/)
      assert.match(stderr, RENEW_UNKNOWN)
      assert.doesNotMatch(stderr, CARD_STATUS_RETRY_TEXT)
    })

    it('says nothing was sent when the host cannot be found', async () => {
      mockFetch(() =>
        Promise.reject(
          Object.assign(new TypeError('fetch failed'), {
            cause: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' },
          })
        )
      )
      const { code, stderr } = await renew()
      assert.equal(code, 1)
      assert.match(stderr, /Nothing was sent/)
    })

    it('explains a 400 by card state and date, without suggesting an earlier run worked', async () => {
      mockFetch(() => new Response(null, { status: 400 }))
      const { code, stderr } = await renew()
      assert.equal(code, 1)
      assert.match(stderr, /Activated card it accepts the current expiry date \(a replace\)/)
      assert.match(stderr, /later than both today and the current expiry \(a renew\)/)
      assert.match(
        stderr,
        /Deactivated card it accepts those two dates only while the card has not reached its expiry date/
      )
      assert.match(stderr, /rejects a Suspended card/)
      assert.doesNotMatch(stderr, /earlier run/)
    })

    it('explains a 404 as a missing endpoint, not a missing usercode', async () => {
      mockFetch(() => new Response(null, { status: 404 }))
      const { code, stderr } = await renew()
      assert.equal(code, 1)
      assert.ok(stderr.includes(`No card-renewal endpoint was found on ${HOST}`), stderr)
      assert.match(stderr, /--hostname/)
      assert.doesNotMatch(stderr, /no such usercode/)
    })
  })

  describe('--json', () => {
    it('prints only the selected field and no human line', async () => {
      mockIssued()
      const { code, stdout } = await renew([...SEND, '--json', 'csn'])
      assert.equal(code, 0)
      assert.equal(stdout, '{"csn":"C12345678"}\n')
    })

    it('prints several fields, and a field without the csn', async () => {
      mockFetch(() => issued('REPLACE_SERVICES_CARD'))
      const both = await renew([...SEND, '--json', 'csn,registrationProcessType'])
      assert.deepEqual(JSON.parse(both.stdout), { csn: 'C12345678', registrationProcessType: 'REPLACE_SERVICES_CARD' })
      const typeOnly = await renew([...SEND, '--json', 'registrationProcessType'])
      assert.equal(typeOnly.stdout, '{"registrationProcessType":"REPLACE_SERVICES_CARD"}\n')
    })

    it('rejects an unknown field before anything is sent', async () => {
      const fetchMock = mockIssued()
      const { code, stdout, stderr } = await renew([...SEND, '--json', 'nope'])
      assert.equal(code, 1)
      assert.equal(stdout, '')
      assert.match(stderr, /Unknown JSON field/)
      assert.equal(fetchMock.mock.callCount(), 0)
    })

    it('does not accept --jq, and sends nothing', async () => {
      const fetchMock = mockIssued()
      const { code, stderr } = await renew([...SEND, '--json', 'csn', '--jq', '.csn'])
      assert.equal(code, 1)
      assert.match(stderr, /Unknown option '--jq'/)
      assert.equal(fetchMock.mock.callCount(), 0)
    })
  })

  describe('--help', () => {
    const helpFor = async (action: string): Promise<string> => {
      let stdout = ''
      const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, isTTY: false }
      assert.equal(await run(['card', action, '--help'], { io, env: {} }), 0)
      return stdout
    }

    it('says the current expiry replaces and a later date renews, with an example of each', async () => {
      const help = await helpFor('renew')
      const text = help.replace(/\s+/g, ' ')
      assert.match(
        text,
        /its current expiry date replaces it and a date later than both today and the current expiry renews it/
      )
      assert.match(
        text,
        /Deactivated \(cancelled\) card, either of those dates is accepted only while the card has not reached its expiry date/
      )
      const example = (verb: string) =>
        new RegExp(`^  # ${verb}: .*\\n  \\$ (bcsc-test card renew .*)$`, 'm').exec(help)?.[1]
      assert.ok(example('Renew'), help)
      assert.equal(example('Replace'), example('Renew'))
      assert.match(example('Renew') ?? '', /--expiry 2036-12-01$/)
    })

    it('lists the confirmation, --yes, --hostname and the JSON fields', async () => {
      const help = await helpFor('renew')
      assert.match(help, /Each run issues another card, so it asks for confirmation/)
      assert.match(help, /--yes/)
      assert.match(help, /--hostname/)
      assert.match(help, /^JSON FIELDS\n {2}csn, registrationProcessType$/m)
      assert.doesNotMatch(help, /--jq/)
    })

    it('cancel help keeps the unsuspend warning and points to card renew', async () => {
      const text = (await helpFor('cancel')).replace(/\s+/g, ' ')
      assert.match(text, /Card unsuspend cannot reverse a cancel/)
      assert.match(text, /so use a disposable usercode\. Card renew can issue a new card/)
    })
  })
})
