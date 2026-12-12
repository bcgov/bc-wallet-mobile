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

      it('rejects a token that cannot be sent in a header without echoing it', async () => {
        const fetchMock = mockFetch()
        const { code, stdout, stderr } = await invokeCard(action, args, {
          env: { BCSC_TEST_TOKEN: 'abc\nSECRET' },
        })
        assert.equal(code, 1)
        assert.equal(fetchMock.mock.callCount(), 0)
        for (const output of [stdout, stderr]) assert.doesNotMatch(output, /abc|SECRET/)
        assert.match(stderr, /cannot be sent in a header/)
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
