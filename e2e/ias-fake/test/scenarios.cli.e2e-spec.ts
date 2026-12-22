import { execFile } from 'node:child_process'
import { createServer as createHttpServer } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { promisify } from 'node:util'

import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { run } from '../src/app/scenarios/cli/fake.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { createTestApp } from './support/app.js'

const execFileAsync = promisify(execFile)
const CLI_PATH = new URL('../src/app/scenarios/cli/fake.ts', import.meta.url).pathname

// The CLI's commands, written out here rather than read from the CLI's table.
const TICKET_COMMANDS = [
  'clients',
  'catalogue',
  'scenario set',
  'scenario list',
  'scenario clear',
  'reset',
  'requests',
  'pairing-code',
  'attestation',
  'token-lifetime',
  'app-version show',
  'app-version set',
  'app-version clear',
  'service-notice show',
  'service-notice set',
  'service-notice clear',
  'device-limit show',
  'device-limit set',
  'device-limit clear',
]

const SHAGGY = { card_serial_number: 'C42606379', birth_date: '1998-11-14' }

describe('the fake CLI (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let url: string

  // Every call names its --url: the default is a developer's live `yarn dev`, and one command is `reset`.
  const cli = async (...argv: string[]) => {
    const result = { code: 0, out: '', err: '' }
    result.code = await run(argv.includes('--url') ? argv : ['--url', url, ...argv], {
      stdout: (text) => (result.out += text),
      stderr: (text) => (result.err += text),
    })
    return result
  }
  const lookup = (clientId: string) =>
    request(server)
      .post('/device/devicecode')
      .type('form')
      .send({ response_type: 'device_code', client_id: clientId, scope: 'openid', ...SHAGGY })
  const answered = async (clientId: string) => (await lookup(clientId)).status
  const scenariosOf = async (query: string) =>
    ((await request(server).get(`/__fake/scenarios${query}`)).body as { scenarios: unknown[] }).scenarios

  const seedClient = (clientId: string, name: string) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: { client_name: name },
      jwks: { keys: [] },
      createdAt: new Date(),
    })
  const seedCode = (clientId: string, userCode: string, status: DeviceCodeStatus, identityId?: string) =>
    app.get(DeviceCodeStore).save({
      deviceCode: `dc-${clientId}`,
      userCode,
      clientId,
      status,
      ...(identityId ? { identityId } : {}),
      expiresAt: new Date(Date.now() + 3_600_000),
    })

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    seedClient('a', 'Pixel 9')
    seedClient('b', 'iPhone 15')
    seedCode('a', 'USERA', DeviceCodeStatus.Pending)
  })

  describe('reading', () => {
    it('lists the clients as a table and as the endpoint body with --json', async () => {
      const text = await cli('clients')
      expect(text.code).toBe(0)
      expect(text.out).toMatch(/^client_id\s+name\s+enrolled\s+last call$/m)
      expect(text.out).toMatch(/^a\s+Pixel 9\s+no$/m)

      const json = await cli('clients', '--json')
      expect(JSON.parse(json.out)).toEqual((await request(server).get('/__fake/clients')).body)
    })

    it('lists the catalogue, one route, and refuses an unknown route', async () => {
      const all = await cli('catalogue')
      expect(all.out).toMatch(/^token$/m)
      expect(all.out).toMatch(/^ {2}authorization_pending \(400\)$/m)

      const one = await cli('catalogue', 'token')
      expect(one.code).toBe(0)
      expect(one.out).toMatch(/^ {2}rate_limited \(429\)$/m)
      expect(one.out).not.toContain('device_authorization')
      expect(JSON.parse((await cli('catalogue', 'token', '--json')).out)).toMatchObject({ route: 'token' })

      const unknown = await cli('catalogue', 'no_such_route')
      expect(unknown).toMatchObject({ code: 1, out: '' })
      expect(unknown.err).toContain('unknown route: no_such_route')
    })

    it("shows a client's calls, newest first, and the unattributed ones", async () => {
      await lookup('a')
      await lookup('a')
      const own = await cli('requests', '--client', 'a')
      expect(own.out.match(/device_authorization/g)).toHaveLength(2)
      expect(JSON.parse((await cli('requests', '--client', 'a', '--json')).out)).toEqual(
        (await request(server).get('/__fake/requests?client_id=a')).body
      )
      const viaUsercode = await cli('requests', '--usercode', 'user-a')
      expect(viaUsercode.out).toBe(own.out)
      expect((await cli('requests', '--unattributed')).out).toBe('No calls.\n')
    })
  })

  describe('scenario', () => {
    it('sets a named fault once: the next call from that client gets it, and the call after is normal', async () => {
      const set = await cli(
        'scenario',
        'set',
        '--client',
        'a',
        '--route',
        'device_authorization',
        '--fault',
        'card_expired',
        '--once'
      )
      expect(set.code).toBe(0)
      expect(set.out).toContain('card_expired')

      expect(await answered('b')).toBe(200)
      const faulted = await lookup('a')
      expect(faulted.status).toBe(400)
      expect(faulted.body).toEqual({ error: 'invalid_request', error_description: 'card_expired' })
      expect(await answered('a')).toBe(200)
    })

    it('sets a raw status for two calls, then the call after is normal', async () => {
      await cli(
        'scenario',
        'set',
        '--client',
        'a',
        '--route',
        'device_authorization',
        '--status',
        '404',
        '--calls',
        '2'
      )
      expect([await answered('a'), await answered('a'), await answered('a')]).toEqual([404, 404, 200])
    })

    it('sets a dropped connection that stays until cleared', async () => {
      await cli('scenario', 'set', '--client', 'a', '--route', 'device_authorization', '--drop', '--sticky')
      await expect(lookup('a')).rejects.toThrow()
      await expect(lookup('a')).rejects.toThrow()
      expect(await answered('b')).toBe(200)
      await cli('scenario', 'clear', '--client', 'a')
      expect(await answered('a')).toBe(200)
    })

    it('sets a global scenario on a route no client reaches, and lists and clears it', async () => {
      await cli('scenario', 'set', '--global', '--route', 'discovery', '--status', '503', '--once')
      const listed = await cli('scenario', 'list', '--global')
      expect(listed.out).toMatch(/discovery\s+global\s+503\s+1$/m)
      expect((await request(server).get('/device/.well-known/openid-configuration')).status).toBe(503)

      await cli('scenario', 'set', '--global', '--route', 'discovery', '--status', '503', '--sticky')
      expect(await scenariosOf('?global=true')).toHaveLength(1)
      expect((await cli('scenario', 'clear', '--global')).code).toBe(0)
      expect(await scenariosOf('?global=true')).toEqual([])
      expect((await request(server).get('/device/.well-known/openid-configuration')).status).toBe(200)
    })

    it('targets a client by a usercode in any spelling', async () => {
      await cli(
        'scenario',
        'set',
        '--usercode',
        'user-a',
        '--route',
        'device_authorization',
        '--status',
        '503',
        '--sticky'
      )
      expect(await scenariosOf('?client_id=a')).toHaveLength(1)
      expect(await answered('a')).toBe(503)
      const listed = JSON.parse((await cli('scenario', 'list', '--usercode', 'USERA', '--json')).out) as {
        scenarios: unknown[]
      }
      expect(listed.scenarios).toHaveLength(1)
    })

    it('lists every scenario with no target, and clears one target without touching another', async () => {
      await cli('scenario', 'set', '--client', 'a', '--route', 'token', '--status', '500', '--sticky')
      await cli('scenario', 'set', '--client', 'b', '--route', 'token', '--status', '500', '--sticky')
      expect(JSON.parse((await cli('scenario', 'list', '--json')).out)).toMatchObject({ scenarios: [{}, {}] })
      const cleared = await cli('scenario', 'clear', '--client', 'a')
      expect(cleared.out).toContain('Cleared')
      expect(await scenariosOf('?client_id=a')).toEqual([])
      expect(await scenariosOf('?client_id=b')).toHaveLength(1)
      expect((await cli('scenario', 'clear', '--client', 'a', '--json')).out).toBe('')
    })

    it("prints the fake's own refusal and exits 1 for a fault on the wrong route", async () => {
      const refused = await cli(
        'scenario',
        'set',
        '--client',
        'a',
        '--route',
        'token',
        '--fault',
        'card_expired',
        '--once'
      )
      expect(refused).toMatchObject({ code: 1, out: '' })
      expect(refused.err).toContain('fault card_expired is not for route token')
      expect(await scenariosOf('')).toEqual([])
    })

    it('prints the bare error of a response that has no description', async () => {
      const refused = await cli('scenario', 'list', '--usercode', 'NOPE')
      expect(refused).toMatchObject({ code: 1, err: 'unknown_usercode\n' })
    })

    it('prints the scenario as JSON that matches the endpoint', async () => {
      const set = await cli(
        'scenario',
        'set',
        '--client',
        'a',
        '--route',
        'token',
        '--status',
        '500',
        '--sticky',
        '--json'
      )
      expect(JSON.parse(set.out)).toEqual((await scenariosOf('?client_id=a'))[0])
    })
  })

  describe('state commands', () => {
    it('resets one client and leaves the other', async () => {
      await lookup('a')
      await lookup('b')
      const reset = await cli('reset', '--client', 'a')
      expect(reset.code).toBe(0)
      expect(app.get(ClientStore).get('a')).toBeUndefined()
      expect(app.get(ClientStore).get('b')).toBeDefined()
      expect((await request(server).get('/__fake/requests?client_id=b')).body).toMatchObject({
        requests: [{ route: 'device_authorization' }],
      })
    })

    it('resets one client through its usercode', async () => {
      expect((await cli('reset', '--usercode', 'user-a')).code).toBe(0)
      expect(app.get(ClientStore).get('a')).toBeUndefined()
    })

    it('resets everything only with --all', async () => {
      expect((await cli('reset')).code).toBe(2)
      expect(app.get(ClientStore).list()).toHaveLength(2)
      expect((await cli('reset', '--all')).code).toBe(0)
      expect(app.get(ClientStore).list()).toEqual([])
    })

    it('issues a pairing code', async () => {
      const issued = await cli('pairing-code', '--client', 'a')
      expect(issued.code).toBe(0)
      const body = JSON.parse((await cli('pairing-code', '--usercode', 'user-a', '--json')).out) as {
        pairing_code: string
      }
      expect(issued.out).toMatch(/^pairing_code: \S+$/m)
      expect(body.pairing_code).toEqual(expect.any(String))
    })

    it('refuses an attestation for a client that is not enrolled, and mints one for an enrolled client', async () => {
      const refused = await cli('attestation', '--client', 'a')
      expect(refused).toMatchObject({ code: 1, err: 'client_not_enrolled\n' })

      seedCode('b', 'USERB', DeviceCodeStatus.Approved, 'shaggy')
      const minted = await cli('attestation', '--client', 'b', '--json')
      expect(minted.code).toBe(0)
      const body = JSON.parse(minted.out) as { attestation: string; expires_in: number }
      expect(body.attestation.split('.')).toHaveLength(3)
      expect(body.expires_in).toBeGreaterThan(0)
    })

    it('sets the refresh-token lifetime', async () => {
      const set = await cli('token-lifetime', '60', '--client', 'a')
      expect(set.out).toContain('refresh_token_seconds: 60')
      expect(app.get(ClientStore).get('a')?.refreshTokenSeconds).toBe(60)
      expect((await cli('token-lifetime', '120', '--usercode', 'user-a')).code).toBe(0)
      expect(app.get(ClientStore).get('a')?.refreshTokenSeconds).toBe(120)
      expect((await cli('token-lifetime', '0', '--client', 'a')).code).toBe(1)
    })
  })

  describe('app versions', () => {
    const DEFAULT = { min_build: 1, supported_versions: ['1.0.0'] }
    const held = async () => (await request(server).get('/__fake/app-versions')).body as unknown

    it('shows the versions as a table and as the endpoint body with --json', async () => {
      const text = await cli('app-version', 'show')
      expect(text.code).toBe(0)
      expect(text.out).toMatch(/^os\s+min build\s+supported versions$/m)
      expect(text.out).toMatch(/^ios\s+1\s+1\.0\.0$/m)
      expect(text.out).toMatch(/^android\s+1\s+1\.0\.0$/m)
      expect(JSON.parse((await cli('app-version', 'show', '--json')).out)).toEqual(await held())
    })

    it('sets one platform with --os and both without it', async () => {
      const one = await cli('app-version', 'set', '--os', 'ios', '--min-build', '2802')
      expect(one.code).toBe(0)
      expect(one.out).toMatch(/^ios\s+2802\s+1\.0\.0$/m)
      expect(await held()).toEqual({ ios: { ...DEFAULT, min_build: 2802 }, android: DEFAULT })

      await cli('app-version', 'set', '--supported', '1.0.0, 4.4.0')
      expect(await held()).toEqual({
        ios: { min_build: 2802, supported_versions: ['1.0.0', '4.4.0'] },
        android: { min_build: 1, supported_versions: ['1.0.0', '4.4.0'] },
      })
    })

    it('restores one platform with --os and both without it', async () => {
      await cli('app-version', 'set', '--min-build', '5')
      const one = await cli('app-version', 'clear', '--os', 'ios')
      expect(one).toMatchObject({ code: 0, out: 'Restored the default versions on ios.\n' })
      expect(await held()).toEqual({ ios: DEFAULT, android: { ...DEFAULT, min_build: 5 } })

      const both = await cli('app-version', 'clear')
      expect(both).toMatchObject({ code: 0, out: 'Restored the default versions on both platforms.\n' })
      expect(await held()).toEqual({ ios: DEFAULT, android: DEFAULT })
      expect((await cli('app-version', 'clear', '--json')).out).toBe('')
    })

    it.each([['set', '--min-build', '5'], ['clear']])(
      "prints the fake's own refusal of an unknown --os on %s and exits 1",
      async (...argv) => {
        const refused = await cli('app-version', ...argv, '--os', 'windows')
        expect(refused).toMatchObject({ code: 1, out: '', err: 'os must be one of ios, android\n' })
        expect(await held()).toEqual({ ios: DEFAULT, android: DEFAULT })
      }
    )
  })

  describe('service notices', () => {
    const NONE = { ios: null, android: null }
    const held = async () => (await request(server).get('/__fake/service-notice')).body as unknown
    const status = async (os: string) =>
      (await request(server).get(`/cardtap/v3/status/${os}/mobile_card`)).body as {
        status: string
        statusMessage?: string
        contactLink: string
      }

    it('shows both platforms, or the one --os names, as a table and as JSON', async () => {
      const empty = await cli('service-notice', 'show')
      expect(empty.code).toBe(0)
      expect(empty.out).toMatch(/^os\s+message\s+contact link$/m)
      expect(empty.out).toMatch(/^ios\s+-\s+-$/m)
      expect(empty.out).toMatch(/^android\s+-\s+-$/m)
      expect(JSON.parse((await cli('service-notice', 'show', '--json')).out)).toEqual(NONE)

      await request(server).put('/__fake/service-notice').send({ os: 'ios', message: 'Slow today.' }).expect(200)
      const one = await cli('service-notice', 'show', '--os', 'ios')
      expect(one.out).toMatch(/^ios\s+Slow today\.\s+-$/m)
      expect(one.out).not.toContain('android')
      expect(JSON.parse((await cli('service-notice', 'show', '--os', 'ios', '--json')).out)).toEqual({
        ios: { message: 'Slow today.' },
      })
      expect(JSON.parse((await cli('service-notice', 'show', '--os', 'android', '--json')).out)).toEqual({
        android: null,
      })
    })

    it('publishes on one platform with --os and on both without it, as the status call reports', async () => {
      const link = 'https://example.test/notice'
      const one = await cli('service-notice', 'set', '--os', 'ios', '--message', 'iOS only.', '--contact-link', link)
      expect(one.code).toBe(0)
      expect(one.out).toMatch(/^ios\s+iOS only\.\s+https:\/\/example\.test\/notice$/m)
      expect(await status('ios')).toMatchObject({ status: 'ok', statusMessage: 'iOS only.', contactLink: link })
      expect(await status('android')).not.toHaveProperty('statusMessage')

      expect((await cli('service-notice', 'set', '--message', 'Everyone.')).code).toBe(0)
      expect(await status('ios')).toMatchObject({ statusMessage: 'Everyone.' })
      expect(await status('android')).toMatchObject({ statusMessage: 'Everyone.' })
    })

    it('clears one platform with --os and both without it', async () => {
      await cli('service-notice', 'set', '--message', 'Everyone.')
      const one = await cli('service-notice', 'clear', '--os', 'ios')
      expect(one).toMatchObject({ code: 0, out: 'Cleared the service notice on ios.\n' })
      expect(await held()).toEqual({ ios: null, android: { message: 'Everyone.' } })

      const both = await cli('service-notice', 'clear')
      expect(both).toMatchObject({ code: 0, out: 'Cleared the service notice on both platforms.\n' })
      expect(await held()).toEqual(NONE)
    })

    it('prints nothing when it clears with --json', async () => {
      await cli('service-notice', 'set', '--message', 'Everyone.')
      expect(await cli('service-notice', 'clear', '--json')).toEqual({ code: 0, out: '', err: '' })
      expect(await held()).toEqual(NONE)
    })

    it.each([['set', '--message', 'x'], ['clear']])(
      "prints the fake's own refusal of an unknown --os on %s and exits 1",
      async (...argv) => {
        const refused = await cli('service-notice', ...argv, '--os', 'windows')
        expect(refused).toMatchObject({ code: 1, out: '', err: 'os must be one of ios, android\n' })
        expect(await held()).toEqual(NONE)
      }
    )
  })

  describe('device limit', () => {
    const held = async () => (await request(server).get('/__fake/device-limit')).body as unknown

    it('shows the limit as a line and as the endpoint body with --json', async () => {
      expect(await cli('device-limit', 'show')).toEqual({ code: 0, out: 'max_devices: 5\n', err: '' })
      expect(JSON.parse((await cli('device-limit', 'show', '--json')).out)).toEqual(await held())
    })

    it('sets the limit and restores the default', async () => {
      expect(await cli('device-limit', 'set', '1')).toEqual({ code: 0, out: 'max_devices: 1\n', err: '' })
      expect(await held()).toEqual({ max_devices: 1 })

      const cleared = await cli('device-limit', 'clear')
      expect(cleared).toEqual({ code: 0, out: 'Restored the default device limit.\n', err: '' })
      expect(await held()).toEqual({ max_devices: 5 })
    })

    it("prints the fake's own refusal of 0, exits 1 and keeps the limit", async () => {
      await cli('device-limit', 'set', '2')
      const refused = await cli('device-limit', 'set', '0')
      const err = 'max_devices must be an integer from 1 to 2147483647\n'
      expect(refused).toEqual({ code: 1, out: '', err })
      expect(await held()).toEqual({ max_devices: 2 })
    })
  })

  describe('help and failure', () => {
    it('shows an example line for each command of the ticket', async () => {
      const help = await cli('--help')
      expect(help.code).toBe(0)
      for (const name of TICKET_COMMANDS)
        expect(help.out, name).toMatch(new RegExp(`^ +example: yarn fake ${name}\\b`, 'm'))
    })

    it('exits 1 with a message when the fake cannot be reached', async () => {
      const closed = createServer().listen(0, '127.0.0.1')
      await new Promise((resolve) => closed.once('listening', resolve))
      const { port } = closed.address() as AddressInfo
      await new Promise((resolve) => closed.close(resolve))
      const unreachable = await cli('clients', '--url', `http://127.0.0.1:${port}`)
      expect(unreachable).toMatchObject({ code: 1, out: '' })
      expect(unreachable.err).toBe(`cannot reach http://127.0.0.1:${port} (ECONNREFUSED)\n`)
    })

    it('exits 1 when the address answers something that is not the fake', async () => {
      const other = createHttpServer((_req, res) =>
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}')
      )
      await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve))
      const { port } = other.address() as AddressInfo
      try {
        const notFake = await cli('clients', '--url', `http://127.0.0.1:${port}`)
        expect(notFake.code).toBe(1)
        expect(notFake.err).toContain(`unexpected answer from http://127.0.0.1:${port}`)
      } finally {
        await new Promise((resolve) => other.close(resolve))
      }
    })
  })

  describe('as a process', () => {
    const node = (...argv: string[]) => execFileAsync(process.execPath, [CLI_PATH, ...argv])

    it('runs under Node type stripping and prints its help', async () => {
      const { stdout } = await node('--help')
      expect(stdout).toContain('example: yarn fake clients')
    })

    it('reads the running fake and prints JSON', async () => {
      const { stdout } = await node('--url', url, 'clients', '--json')
      expect(JSON.parse(stdout)).toEqual((await request(server).get('/__fake/clients')).body)
    })

    it('exits 2 on bad usage', async () => {
      await expect(node('nonsense')).rejects.toMatchObject({ code: 2 })
    })
  })
})
