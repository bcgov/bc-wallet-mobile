import { run } from './fake.js'

const URL_FLAG = ['--url', 'http://127.0.0.1:9']

const cli = async (...argv: string[]) => {
  const result = { code: 0, out: '', err: '' }
  result.code = await run(argv, { stdout: (text) => (result.out += text), stderr: (text) => (result.err += text) })
  return result
}

describe('the fake CLI', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('usage errors', () => {
    it.each([
      ['an unknown command', ['frobnicate']],
      ['no command', []],
      ['a missing subcommand', ['scenario']],
      ['an unknown option', ['clients', '--nope']],
      ['no target', ['scenario', 'clear']],
      ['two targets', ['scenario', 'clear', '--client', 'a', '--global']],
      ['a target the command does not take', ['requests', '--global']],
      ['no fault', ['scenario', 'set', '--client', 'a', '--route', 'token', '--once']],
      ['two faults', ['scenario', 'set', '--client', 'a', '--route', 'token', '--drop', '--status', '500', '--once']],
      ['no lifetime', ['scenario', 'set', '--client', 'a', '--route', 'token', '--drop']],
      ['two lifetimes', ['scenario', 'set', '--client', 'a', '--route', 'token', '--drop', '--once', '--sticky']],
      ['no route', ['scenario', 'set', '--client', 'a', '--drop', '--once']],
      ['a non-numeric status', ['scenario', 'set', '--client', 'a', '--route', 'token', '--status', 'abc', '--once']],
      ['a non-numeric --calls', ['scenario', 'set', '--client', 'a', '--route', 'token', '--drop', '--calls', '1.5']],
      ['reset with no target', ['reset']],
      ['token-lifetime with no seconds', ['token-lifetime', '--client', 'a']],
      ['token-lifetime with a word for seconds', ['token-lifetime', 'soon', '--client', 'a']],
      ['app-version with no subcommand', ['app-version']],
      ['app-version set with no value', ['app-version', 'set', '--os', 'ios']],
      ['a non-numeric --min-build', ['app-version', 'set', '--min-build', 'abc']],
      ['--os on app-version show', ['app-version', 'show', '--os', 'ios']],
      ['an argument to app-version clear', ['app-version', 'clear', 'extra']],
      ['service-notice with no subcommand', ['service-notice']],
      ['service-notice set with no --message', ['service-notice', 'set', '--contact-link', 'https://example.test']],
      ['an unknown --os on service-notice show', ['service-notice', 'show', '--os', 'windows']],
      ['--message on service-notice clear', ['service-notice', 'clear', '--message', 'x']],
      ['device-limit set with no number', ['device-limit', 'set']],
      ['device-limit set with a word for the number', ['device-limit', 'set', 'many']],
      ['device-limit set with two numbers', ['device-limit', 'set', '1', '2']],
      ['--client on device-limit set', ['device-limit', 'set', '1', '--client', 'a']],
    ])('exits 2 for %s without calling the fake', async (_name, argv) => {
      const result = await cli(...URL_FLAG, ...argv)
      expect(result.code).toBe(2)
      expect(result.out).toBe('')
      expect(result.err).toContain('--help')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['a flag the command does not read', ['clients', '--client', 'a'], '--client is not for this command'],
      [
        'a flag meant for another command',
        ['reset', '--client', 'a', '--status', '404'],
        '--status is not for this command',
      ],
      ['an extra argument', ['clients', 'extra'], 'unexpected argument: extra'],
      ['a repeated --client', ['reset', '--client', 'a', '--client', 'b'], '--client is given twice'],
      ['a repeated --route', ['scenario', 'set', '--route', 'a', '--route', 'b'], '--route is given twice'],
      ['a second route to catalogue', ['catalogue', 'token', 'discovery'], 'unexpected argument: discovery'],
      [
        'a route on scenario clear',
        ['scenario', 'clear', '--client', 'a', '--route', 'token'],
        'scenario clear works on the whole target, not one route',
      ],
      ['two seconds to token-lifetime', ['token-lifetime', '60', '90', '--client', 'a'], 'unexpected argument: 90'],
    ])('exits 2 for %s without calling the fake', async (_name, argv, message) => {
      const result = await cli(...URL_FLAG, ...argv)
      expect(result).toMatchObject({ code: 2, out: '' })
      expect(result.err).toContain(message)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      ['not a URL', 'localhost:3000'],
      ['a file URL', 'file:///etc/passwd'],
      ['a URL with credentials', 'http://user:secret@127.0.0.1:3000'],
      ['a URL with a path', 'https://example.invalid/qa-b'],
      ['a URL with a query', 'http://127.0.0.1:3000/?x=1'],
    ])('exits 2 for a --url that is %s, and does not print it', async (_name, url) => {
      const result = await cli('clients', '--url', url)
      expect(result.code).toBe(2)
      expect(result.err).not.toContain('secret')
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('what it sends', () => {
    const answer = (body: unknown, status = 200) => fetchMock.mockResolvedValue(Response.json(body, { status }))

    it('sends only to --url, with the selector as a single encoded query value and no cookie or auth header', async () => {
      answer({ requests: [] })
      await cli(...URL_FLAG, 'requests', '--client', 'a&global=true')
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/requests?client_id=a%26global%3Dtrue')
      expect(init).toMatchObject({ method: 'GET', redirect: 'error' })
      expect(init?.headers).toBeUndefined()
    })

    it('puts only the app versions it was given, as JSON', async () => {
      answer({ ios: { min_build: 5, supported_versions: [] }, android: { min_build: 5, supported_versions: [] } })
      await cli(...URL_FLAG, 'app-version', 'set', '--os', 'ios', '--min-build', '5', '--supported', '4.3.0, 4.4.0')
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/app-versions')
      expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } })
      expect(init?.body).toBe('{"os":"ios","min_build":5,"supported_versions":["4.3.0","4.4.0"]}')
    })

    it.each([
      ['--min-build', '5', '{"min_build":5}'],
      ['--supported', '4.3.0', '{"supported_versions":["4.3.0"]}'],
    ])('puts only the value given when it is %s', async (flag, value, body) => {
      answer({ ios: { min_build: 5, supported_versions: [] }, android: { min_build: 5, supported_versions: [] } })
      await cli(...URL_FLAG, 'app-version', 'set', flag, value)
      expect(fetchMock.mock.calls[0][1]?.body).toBe(body)
    })

    it('names the platform to restore in the query, with no body', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
      await cli(...URL_FLAG, 'app-version', 'clear', '--os', 'ios')
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/app-versions?os=ios')
      expect(init).toMatchObject({ method: 'DELETE' })
      expect(init?.body).toBeUndefined()
    })

    it.each([
      [['--os', 'ios'], '{"os":"ios","message":"Slow today."}'],
      [
        ['--contact-link', 'https://example.test/n'],
        '{"message":"Slow today.","contact_link":"https://example.test/n"}',
      ],
    ])('puts a service notice with %j', async (flags, body) => {
      answer({ ios: { message: 'Slow today.' }, android: null })
      expect((await cli(...URL_FLAG, 'service-notice', 'set', '--message', 'Slow today.', ...flags)).code).toBe(0)
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/service-notice')
      expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } })
      expect(init?.body).toBe(body)
    })

    it('names the platform to clear of its notice in the query, with no body', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
      await cli(...URL_FLAG, 'service-notice', 'clear', '--os', 'android')
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/service-notice?os=android')
      expect(init).toMatchObject({ method: 'DELETE' })
      expect(init?.body).toBeUndefined()
    })

    it('puts the device limit as JSON, with no query', async () => {
      answer({ max_devices: 1 })
      expect((await cli(...URL_FLAG, 'device-limit', 'set', '1')).code).toBe(0)
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/device-limit')
      expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } })
      expect(init?.body).toBe('{"max_devices":1}')
    })

    it('restores the device limit with no query and no body', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
      expect((await cli(...URL_FLAG, 'device-limit', 'clear')).code).toBe(0)
      const [target, init] = fetchMock.mock.calls[0]
      expect((target as URL).href).toBe('http://127.0.0.1:9/__fake/device-limit')
      expect(init).toMatchObject({ method: 'DELETE' })
      expect(init?.body).toBeUndefined()
    })

    it('puts the JSON content type on a PUT only', async () => {
      answer({ client_id: 'a', refresh_token_seconds: 60 })
      await cli(...URL_FLAG, 'token-lifetime', '60', '--client', 'a')
      const [, init] = fetchMock.mock.calls[0]
      expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } })
      expect(init?.body).toBe('{"refresh_token_seconds":60}')
    })
  })

  describe('what it prints', () => {
    it('replaces control characters in a client name, so it cannot write terminal escapes', async () => {
      const name = 'evil\u001b[31m\u0007\u202ename'
      fetchMock.mockResolvedValue(
        Response.json({ clients: [{ client_id: 'a\u001b', client_name: name, enrolled: false, last_call: null }] })
      )
      const { code, out } = await cli(...URL_FLAG, 'clients')
      expect(code).toBe(0)
      expect(out).toContain('evil?[31m??name')
      for (const raw of ['\u001b', '\u0007', '\u202e']) expect(out).not.toContain(raw)
    })

    it('replaces control characters in an error it prints', async () => {
      fetchMock.mockResolvedValue(Response.json({ error_description: 'bad\u001b[2Jthing' }, { status: 400 }))
      const { code, err } = await cli(...URL_FLAG, 'clients')
      expect(code).toBe(1)
      expect(err).toBe('bad?[2Jthing\n')
    })

    it.each([
      ['an error and a description', { error: 'e', error_description: 'described' }, 'described'],
      ['an error only', { error: 'unknown_client' }, 'unknown_client'],
      ['an empty object', {}, 'HTTP 409'],
      ['a non-object body', 'text', 'HTTP 409'],
    ])('names a refusal by %s', async (_name, body, message) => {
      fetchMock.mockResolvedValue(Response.json(body, { status: 409 }))
      const { code, err } = await cli(...URL_FLAG, 'clients')
      expect([code, err]).toEqual([1, `${message}\n`])
    })

    it('exits 1 for an error status whose body is not JSON, and for a success whose body is not', async () => {
      fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }))
      expect(await cli(...URL_FLAG, 'clients')).toMatchObject({ code: 1, err: 'HTTP 502\n' })
      fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }))
      const odd = await cli(...URL_FLAG, 'clients')
      expect(odd.code).toBe(1)
      expect(odd.err).toContain('not JSON')
    })

    it.each([
      ['reset', '--all'],
      ['scenario', 'clear', '--client', 'a'],
      ['pairing-code', '--client', 'a'],
      ['attestation', '--client', 'a'],
      ['token-lifetime', '60', '--client', 'a'],
    ])('exits 1 when %s gets a 200 that confirms nothing', async (...argv) => {
      fetchMock.mockResolvedValueOnce(Response.json({}))
      const result = await cli(...URL_FLAG, ...argv)
      expect(result).toMatchObject({ code: 1, out: '' })
      expect(result.err).toMatch(/^unexpected answer from http:\/\/127\.0\.0\.1:9: .+\n$/)
    })

    it('accepts a 204 for reset and clear', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
      expect(await cli(...URL_FLAG, 'reset', '--all')).toMatchObject({ code: 0, out: 'Reset the whole fake.\n' })
      expect(await cli(...URL_FLAG, 'scenario', 'clear', '--global')).toMatchObject({ code: 0 })
    })

    it.each([
      ['clients'],
      ['catalogue', 'token'],
      ['requests', '--client', 'a'],
      ['scenario', 'list'],
      ['scenario', 'set', '--client', 'a', '--route', 'token', '--drop', '--once'],
    ])('resolves to 1 when %s gets a 200 of the wrong shape', async (...argv) => {
      for (const body of [{}, null, 'text', []]) {
        fetchMock.mockResolvedValueOnce(Response.json(body))
        const result = await cli(...URL_FLAG, ...argv)
        expect(result.code).toBe(1)
        expect(result.err).toMatch(/^unexpected answer from http:\/\/127\.0\.0\.1:9: .+\n$/)
      }
    })

    it('exits 1 when the body fails after the headers arrive, as a connection failure or a timeout', async () => {
      const failing = (error: unknown) =>
        new Response(new ReadableStream({ pull: (controller) => controller.error(error) }), { status: 200 })
      fetchMock.mockResolvedValueOnce(failing(new TypeError('terminated')))
      expect(await cli(...URL_FLAG, 'clients')).toMatchObject({
        code: 1,
        err: 'cannot reach http://127.0.0.1:9\n',
      })
      fetchMock.mockResolvedValueOnce(failing(new DOMException('timed out', 'TimeoutError')))
      expect(await cli(...URL_FLAG, 'clients')).toMatchObject({
        code: 1,
        err: 'http://127.0.0.1:9 did not answer within 10s\n',
      })
    })

    it('exits 1 with the address when the connection fails or times out', async () => {
      fetchMock.mockRejectedValueOnce(
        new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }) })
      )
      expect((await cli(...URL_FLAG, 'clients')).err).toBe('cannot reach http://127.0.0.1:9 (ECONNRESET)\n')
      fetchMock.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
      expect((await cli(...URL_FLAG, 'clients')).err).toBe('http://127.0.0.1:9 did not answer within 10s\n')
    })
  })
})
