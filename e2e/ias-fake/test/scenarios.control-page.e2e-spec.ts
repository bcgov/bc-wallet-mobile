import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import vm from 'node:vm'

import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { createTestApp } from './support/app.js'

const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const SHAGGY = { card_serial_number: 'C42606379', birth_date: '1998-11-14' }

// The smallest document `bind` draws on: it records listeners and what the page writes, and runs nothing.
type Node = {
  tag: string
  children: Node[]
  listeners: Record<string, () => Promise<void> | undefined>
  textContent: string
  value: string
  className: string
  ariaPressed?: string
  disabled: boolean
  hidden: boolean
  type: string
  appendChild: (child: Node) => Node
  replaceChildren: (...nodes: Node[]) => void
  addEventListener: (type: string, listener: () => Promise<void> | undefined) => void
}
const node = (tag: string): Node => {
  let chosen = ''
  const self: Node = {
    tag,
    children: [],
    listeners: {},
    textContent: '',
    // A select takes only the value of one of its options, as a browser does; anything else leaves it empty.
    get value() {
      return chosen
    },
    set value(next: string) {
      chosen = tag !== 'select' || self.children.some((option) => option.value === next) ? next : ''
    },
    className: '',
    disabled: false,
    hidden: false,
    type: '',
    appendChild: (child) => (self.children.push(child), child),
    replaceChildren: (...nodes) => void (self.children = nodes),
    addEventListener: (type, listener) => void (self.listeners[type] = listener),
  }
  return self
}
const stubDocument = () => {
  const byId = new Map<string, Node>()
  return {
    byId,
    getElementById: (id: string) => byId.get(id) ?? (byId.set(id, node('element')), byId.get(id)),
    createElement: node,
  }
}
const texts = (parent: Node | undefined) => (parent?.children ?? []).map((child) => child.textContent)

const within = (parent: Node, className: string): Node | undefined => {
  for (const child of parent.children) {
    if (child.className.split(' ').includes(className)) return child
    const found = within(child, className)
    if (found) return found
  }
  return undefined
}

type Api = {
  clients: () => Promise<{ client_id: string; client_name: string | null }[]>
  catalogue: () => Promise<{ route: string; faults: { name: string; status: number }[] }[]>
  scenarios: (target: object) => Promise<unknown[]>
  setScenario: (target: object, route: string, response: unknown, lifetime: string) => Promise<unknown>
  clear: (target: object) => Promise<unknown>
  calls: (target: object) => Promise<{ status: number | null; scenario: string | null }[]>
  versions: () => Promise<unknown>
  setVersions: (os: string, build: number, supported: string[]) => Promise<unknown>
  clearVersions: () => Promise<unknown>
  notice: () => Promise<unknown>
  publishNotice: (os: string, message: string, link: string) => Promise<unknown>
  clearNotice: () => Promise<unknown>
  deviceLimit: () => Promise<unknown>
  setDeviceLimit: (limit: number) => Promise<unknown>
  clearDeviceLimit: () => Promise<unknown>
}
type FetchFn = (path: string, init?: RequestInit) => Promise<Response>

describe('the control page (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let origin: string
  let html: string
  let scripts: Record<string, string>
  let style: string

  const scriptsOf = (page: string) =>
    Object.fromEntries([...page.matchAll(/<script id="(\w+)">([\s\S]*?)<\/script>/g)].map((m) => [m[1], m[2]]))

  const seed = (clientId: string, name: string) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: { client_name: name },
      jwks: { keys: [] },
      createdAt: new Date(),
    })
  const lookup = (clientId: string) =>
    request(server)
      .post('/device/devicecode')
      .type('form')
      .send({ response_type: 'device_code', client_id: clientId, scope: 'openid', ...SHAGGY })
  const scenarioCount = async (clientId: string) =>
    ((await request(server).get(`/__fake/scenarios?client_id=${clientId}`)).body as { scenarios: unknown[] }).scenarios
      .length
  const discovery = () => request(server).get('/device/.well-known/openid-configuration')

  // The page's own scripts, as served, in a context with no DOM and no fetch.
  const load = () => {
    const context = vm.createContext({})
    for (const id of ['api', 'controller', 'page']) vm.runInContext(scripts[id], context)
    return context
  }
  const fetchFn: FetchFn = (path, init) => fetch(`${origin}${path}`, init)
  const createApi = () => vm.runInContext('createApi', load()) as (f: FetchFn, base: string) => Api
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    html = (await request(server).get('/__fake/ui')).text
    scripts = scriptsOf(html)
    style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  describe('GET /__fake/ui', () => {
    it('answers HTML with the headers that keep it same-origin, uncached and unsniffed', async () => {
      const res = await request(server).get('/__fake/ui')
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers['x-content-type-options']).toBe('nosniff')
      expect(res.headers['referrer-policy']).toBe('no-referrer')
      expect(res.headers['access-control-allow-origin']).toBeUndefined()
    })

    it('names each inline script and the style by hash in a policy that allows nothing else', async () => {
      const csp = (await request(server).get('/__fake/ui')).headers['content-security-policy']
      expect(Object.keys(scripts).sort()).toEqual(['api', 'controller', 'page'])
      const [scriptSrc] = /script-src ([^;]*)/.exec(csp) ?? []
      for (const script of Object.values(scripts)) expect(scriptSrc).toContain(sha256(script))
      expect(csp).toContain(`style-src ${sha256(style)}`)
      expect(csp).toMatch(/^default-src 'none'; /)
      expect(csp).toContain("connect-src 'self'")
      expect(csp).toContain("font-src 'self'")
      expect(csp).toContain("img-src 'self'")
      expect(csp).toContain("frame-ancestors 'none'")
      expect(csp).not.toContain('unsafe')
    })

    it('has the containers and controls the scripts use, and nothing that loads from elsewhere', () => {
      for (const id of ['clients', 'routes', 'scenarios', 'clear', 'calls', 'refresh', 'status', 'target', 'warning']) {
        expect(html).toContain(`id="${id}"`)
      }
      const versionIds = ['ios-build', 'ios-versions', 'ios-set', 'android-build', 'android-versions', 'android-set']
      for (const id of [...versionIds, 'versions-clear', 'versions-status']) expect(html).toContain(`id="${id}"`)
      const noticeIds = ['ios', 'android'].flatMap((os) =>
        ['message', 'link', 'set'].map((part) => `${os}-notice-${part}`)
      )
      for (const id of [...noticeIds, 'notice-clear', 'notice-status']) expect(html).toContain(`id="${id}"`)
      const limitIds = ['device-limit', 'device-limit-set', 'device-limit-clear', 'device-limit-status']
      for (const id of limitIds) expect(html).toContain(`id="${id}"`)
      // A text input drops line breaks, and the stub document below does not.
      for (const os of ['ios', 'android']) expect(html).toContain(`<textarea id="${os}-notice-message"`)
      expect(html).toContain('<h2 id="target">Choose a client</h2>')
      expect(html).toMatch(/id="warning"[^>]*\shidden>/)
      expect(html).not.toMatch(/<(link|iframe|form)\b|\s(style|on\w+)=/i)
      const urls = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1])
      expect(urls.length).toBeGreaterThan(0)
      for (const url of urls) expect(url).toMatch(/^(#[\w-]+|ui\/assets\/[\w.-]+)$/)
      for (const url of style.match(/url\([^)]*\)/g) ?? []) expect(url).toMatch(/^url\("?ui\/assets\//)
    })

    it('sends the trailing-slash path back to the page, relative so a path prefix survives', async () => {
      const res = await request(server).get('/__fake/ui/').expect(302)
      expect(res.headers.location).toBe('../ui')
    })

    it('serves every asset the page and its style name, and nothing else under assets', async () => {
      const names = [...`${html}${style}`.matchAll(/\bui\/assets\/([\w.-]+)/g)].map((m) => m[1])
      expect(new Set(names)).toEqual(new Set(['bc-logo.png', 'BCSans-Regular.woff2', 'BCSans-Bold.woff2']))
      for (const name of names) {
        const res = await request(server).get(`/__fake/ui/assets/${name}`).buffer(true)
        expect(res.status, name).toBe(200)
        expect(res.headers['content-type'], name).toBe(name.endsWith('.png') ? 'image/png' : 'font/woff2')
        expect(res.headers['x-content-type-options'], name).toBe('nosniff')
        expect(Number(res.headers['content-length']), name).toBeGreaterThan(0)
      }
      await request(server).get('/__fake/ui/assets/control-page.css').expect(404)
      await request(server).get('/__fake/ui/assets/..%2Fcontrol-page.ts').expect(404)
    })

    it('has scripts that compile and use no markup-writing or evaluating API', () => {
      for (const [id, script] of Object.entries(scripts)) {
        expect(() => new vm.Script(script), id).not.toThrow()
        expect(script, id).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/)
      }
    })

    it('is never faulted or logged', async () => {
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'discovery', global: true, fault: { status: 503 }, lifetime: 'sticky' })
        .expect(200)
      await request(server).get('/__fake/ui').expect(200)
      expect((await request(server).get('/__fake/requests?unattributed=true')).body).toEqual({ requests: [] })
    })
  })

  describe('the page request code', () => {
    it('reads the clients and the catalogue, and rejects with the fake own description', async () => {
      seed('a', 'Pixel 9')
      const api = createApi()(fetchFn, '/__fake/')
      expect(plain(await api.clients()).map((client) => client.client_id)).toEqual(['a'])
      const routes = plain(await api.catalogue())
      expect(routes.find((entry) => entry.route === 'device_authorization')?.faults).toContainEqual({
        name: 'card_expired',
        status: 400,
      })
      await expect(api.setScenario({ client_id: 'a' }, 'token', 'card_expired', 'once')).rejects.toThrow(
        'fault card_expired is not for route token'
      )
      await expect(api.clear({ client_id: 'a' })).resolves.toBeUndefined()
      const ok200 = () => Promise.resolve(Response.json({}))
      await expect(createApi()(ok200, '/__fake/').clear({ client_id: 'a' })).rejects.toThrow('other than 204')
      await expect(createApi()(ok200, '/__fake/').setScenario({ global: true }, 'token', 'x', 'once')).rejects.toThrow(
        'not a scenario'
      )
      await expect(api.scenarios({ client_id: 'a' })).resolves.toEqual([])
    })

    it('reads, sets and restores the app versions, and rejects an answer of the wrong shape', async () => {
      const api = createApi()(fetchFn, '/__fake/')
      const defaults = { min_build: 1, supported_versions: ['1.0.0'] }
      expect(plain(await api.versions())).toEqual({ ios: defaults, android: defaults })
      expect(plain(await api.setVersions('android', 9, ['2.0.0']))).toEqual({
        ios: defaults,
        android: { min_build: 9, supported_versions: ['2.0.0'] },
      })
      await expect(api.clearVersions()).resolves.toBeUndefined()
      expect(plain(await api.versions())).toEqual({ ios: defaults, android: defaults })

      const make = createApi()
      const answering = (body: unknown) => () => Promise.resolve(Response.json(body))
      const wrong = [
        {},
        { ios: defaults },
        { ios: defaults, android: {} },
        { ios: { ...defaults, min_build: '1' }, android: defaults },
        { ios: defaults, android: { ...defaults, supported_versions: '1.0.0' } },
      ]
      for (const body of wrong) {
        await expect(make(answering(body), '/__fake/').versions()).rejects.toThrow('not the app versions')
      }
      await expect(make(answering({}), '/__fake/').setVersions('ios', 1, ['1.0.0'])).rejects.toThrow(
        'not the app versions'
      )
      await expect(make(answering({}), '/__fake/').clearVersions()).rejects.toThrow('other than 204')
    })

    it('reads, publishes and clears the service notice, and rejects an answer of the wrong shape', async () => {
      const api = createApi()(fetchFn, '/__fake/')
      const link = 'https://example.test/notice'
      expect(plain(await api.notice())).toEqual({ ios: null, android: null })
      expect(plain(await api.publishNotice('ios', 'Slow today.', link))).toEqual({
        ios: { message: 'Slow today.', contact_link: link },
        android: null,
      })
      expect(plain(await api.publishNotice('ios', 'Still slow.', ''))).toEqual({
        ios: { message: 'Still slow.' },
        android: null,
      })
      await expect(api.clearNotice()).resolves.toBeUndefined()
      expect(plain(await api.notice())).toEqual({ ios: null, android: null })

      const make = createApi()
      const answering = (body: unknown) => () => Promise.resolve(Response.json(body))
      const wrong = [
        {},
        { ios: null },
        { ios: null, android: {} },
        { ios: { message: 1 }, android: null },
        { ios: null, android: 'Slow today.' },
        { ios: { message: 'x', contact_link: 1 }, android: null },
        { ios: null, android: { message: 'x', contact_link: null } },
      ]
      for (const body of wrong) {
        await expect(make(answering(body), '/__fake/').notice()).rejects.toThrow('not the service notice')
      }
      await expect(make(answering({}), '/__fake/').publishNotice('ios', 'x', '')).rejects.toThrow(
        'not the service notice'
      )
      await expect(make(answering({}), '/__fake/').clearNotice()).rejects.toThrow('other than 204')
    })

    it('reads, sets and restores the device limit, and rejects an answer of the wrong shape', async () => {
      const api = createApi()(fetchFn, '/__fake/')
      expect(plain(await api.deviceLimit())).toEqual({ max_devices: 5 })
      expect(plain(await api.setDeviceLimit(1))).toEqual({ max_devices: 1 })
      await expect(api.clearDeviceLimit()).resolves.toBeUndefined()
      expect(plain(await api.deviceLimit())).toEqual({ max_devices: 5 })

      const make = createApi()
      const answering = (body: unknown) => () => Promise.resolve(Response.json(body))
      const empty = () => Promise.resolve(new Response(null, { status: 204 }))
      for (const answer of [answering({}), answering({ max_devices: '1' }), answering(null), empty]) {
        await expect(make(answer, '/__fake/').deviceLimit()).rejects.toThrow('not the device limit')
      }
      await expect(make(answering({}), '/__fake/').setDeviceLimit(1)).rejects.toThrow('not the device limit')
      await expect(make(answering({}), '/__fake/').clearDeviceLimit()).rejects.toThrow('other than 204')
    })

    it('names an unreachable fake, an error-only body and a body that is not JSON', async () => {
      const make = createApi()
      await expect(make(() => Promise.reject(new Error('boom')), '/__fake/').clients()).rejects.toThrow(
        'Could not reach the fake.'
      )
      await expect(make(fetchFn, '/__fake/nowhere/').clients()).rejects.toThrow('not_implemented')
      const html502 = () => Promise.resolve(new Response('<html>', { status: 502 }))
      await expect(make(html502, '/__fake/').clients()).rejects.toThrow('HTTP 502')
      const html200 = () => Promise.resolve(new Response('<html>', { status: 200 }))
      await expect(make(html200, '/__fake/').clients()).rejects.toThrow('not JSON')
    })
  })

  describe('the page, driven through its own scripts and a stub document', () => {
    let doc: ReturnType<typeof stubDocument>
    const el = (id: string) => doc.getElementById(id) as Node
    const clientButton = (index: number) => el('clients').children[index]
    const row = (route: string) =>
      el('routes').children.find((child) => child.children[0].textContent === route) as Node
    const click = (target: Node) => target.listeners.click()

    const open = async (fetchOverride: FetchFn = fetchFn) => {
      doc = stubDocument()
      const bind = vm.runInContext('bind', load()) as (d: object, f: FetchFn, path: string) => Promise<void>
      await bind(doc, fetchOverride, '/__fake/ui')
    }

    const choose = (choice: { route: string; menu: string; lifetime: string; amount?: string }) => {
      const target = row(choice.route)
      const menu = within(target, 'menu')!
      menu.value = choice.menu
      expect(menu.value, `${choice.route} offers ${choice.menu}`).toBe(choice.menu)
      void menu.listeners.change?.()
      within(target, 'lifetime')!.value = choice.lifetime
      expect(within(target, 'lifetime')!.value).toBe(choice.lifetime)
      if (choice.amount) within(target, 'amount')!.value = choice.amount
      return within(target, 'set')!
    }

    it('lists the clients and one row per catalogue route, with nothing to set until a target is chosen', async () => {
      seed('a', 'Pixel 9')
      await open()
      expect(texts(el('clients'))).toEqual(['Every client (global)', 'Pixel 9 | a | not enrolled | no calls'])
      const catalogue = (await request(server).get('/__fake/catalogue')).body as { routes: { route: string }[] }
      expect(el('routes').children.map((child) => child.children[0].textContent)).toEqual(
        catalogue.routes.map((entry) => entry.route)
      )
      const menu = within(row('device_authorization'), 'menu')!
      expect(texts(menu)).toContain('card_expired (400)')
      expect(texts(menu).slice(-2)).toEqual(['HTTP status...', 'Drop connection'])
      expect(within(row('token'), 'set')!.disabled).toBe(true)
      expect(el('clear').disabled).toBe(true)
    })

    it('sets a once-only fault on one client: its next call gets it, the call after does not, another client is untouched', async () => {
      seed('a', 'Pixel 9')
      seed('b', 'iPhone 15')
      await open()
      await click(clientButton(1))
      expect(el('target').textContent).toBe('Client a')
      expect(clientButton(1).className).toBe('client selected')
      expect(clientButton(1).ariaPressed).toBe('true')
      expect(clientButton(0).ariaPressed).toBe('false')

      await click(choose({ route: 'device_authorization', menu: 'fault:card_expired', lifetime: 'once' }))
      expect(el('status').textContent).toBe('Set card_expired on device_authorization (once).')
      expect(texts(el('scenarios'))).toEqual(['device_authorization: card_expired (1 left)'])

      expect((await lookup('b')).status).toBe(200)
      const faulted = await lookup('a')
      expect(faulted.status).toBe(400)
      expect(faulted.body).toEqual({ error: 'invalid_request', error_description: 'card_expired' })
      expect((await lookup('a')).status).toBe(200)

      await click(el('refresh'))
      expect(texts(el('scenarios'))).toEqual(['No scenarios.'])
      const [newest, older] = texts(el('calls'))
      expect(newest).toMatch(/ POST device_authorization \/device\/devicecode 200$/)
      expect(older).toMatch(/ POST device_authorization \/device\/devicecode 400 \S+$/)
      expect(texts(el('calls'))).toHaveLength(2)
    })

    it('sets a sticky raw status and a dropped connection, and Clear removes them all', async () => {
      seed('a', 'Pixel 9')
      await open()
      await click(clientButton(1))
      await click(choose({ route: 'device_authorization', menu: 'status', lifetime: 'sticky', amount: '404' }))
      expect((await lookup('a')).status).toBe(404)
      expect((await lookup('a')).status).toBe(404)
      await click(choose({ route: 'token', menu: 'drop', lifetime: 'sticky' }))
      expect(texts(el('scenarios')).sort()).toEqual(['device_authorization: 404 (sticky)', 'token: drop (sticky)'])

      await click(el('clear'))
      expect(el('status').textContent).toBe('Cleared every scenario on this target.')
      expect(texts(el('scenarios'))).toEqual(['No scenarios.'])
      expect((await lookup('a')).status).toBe(200)
    })

    it('shows a warning for the global entry, labels its log unattributed, and sets and clears a global scenario', async () => {
      seed('a', 'Pixel 9')
      await open()
      await click(clientButton(0))
      expect(el('target').textContent).toBe('Every client (global)')
      expect(el('warning').hidden).toBe(false)
      expect(el('calls-title').textContent).toBe('Unattributed calls')
      expect(el('calls-note').hidden).toBe(false)

      await click(choose({ route: 'discovery', menu: 'status', lifetime: 'once', amount: '503' }))
      expect((await discovery()).status).toBe(503)
      expect((await discovery()).status).toBe(200)
      await click(choose({ route: 'discovery', menu: 'status', lifetime: 'sticky', amount: '503' }))
      await click(el('clear'))
      expect((await discovery()).status).toBe(200)

      await click(clientButton(1))
      expect(el('warning').hidden).toBe(true)
      expect(el('calls-title').textContent).toBe('Recent calls')
    })

    it('disables the action buttons while a request is in flight and ignores a second click', async () => {
      seed('a', 'Pixel 9')
      let puts = 0
      await open((path, init) => {
        if (init?.method === 'PUT') puts += 1
        return fetchFn(path, init)
      })
      await click(clientButton(1))
      const set = choose({ route: 'device_authorization', menu: 'fault:card_expired', lifetime: 'sticky' })
      const first = click(set)
      expect([set.disabled, el('clear').disabled, el('refresh').disabled]).toEqual([true, true, true])
      await click(choose({ route: 'token', menu: 'status', lifetime: 'sticky', amount: '500' }))
      await click(set)
      await first
      expect([set.disabled, el('clear').disabled, el('refresh').disabled]).toEqual([false, false, false])
      expect(puts).toBe(1)
      expect(await scenarioCount('a')).toBe(1)
    })

    it('reports a failed refresh apart from the mutation that succeeded, and keeps the target', async () => {
      seed('a', 'Pixel 9')
      let failReads = false
      await open((path, init) =>
        failReads && path.includes('/requests') ? Promise.reject(new Error('down')) : fetchFn(path, init)
      )
      await click(clientButton(1))
      failReads = true
      await click(choose({ route: 'device_authorization', menu: 'fault:card_expired', lifetime: 'sticky' }))
      expect(el('status').textContent).toBe(
        'Set card_expired on device_authorization (sticky). Refresh failed: Could not reach the fake.'
      )
      expect(el('status').className).toBe('error')
      expect(await scenarioCount('a')).toBe(1)
      expect(el('target').textContent).toBe('Client a')

      failReads = false
      await click(el('refresh'))
      expect(el('status').textContent).toBe('Refreshed.')
      expect(texts(el('scenarios'))).toEqual(['device_authorization: card_expired (sticky)'])
    })

    it('shows the fake own refusal and leaves the page usable', async () => {
      seed('a', 'Pixel 9')
      await open()
      await click(clientButton(1))
      await click(choose({ route: 'device_authorization', menu: 'status', lifetime: 'once', amount: '99' }))
      expect(el('status').textContent).toBe('fault status must be an integer from 200 to 599')
      expect(el('status').className).toBe('error')
      expect(el('clear').disabled).toBe(false)
    })

    it('clears the selection when the selected client disappears, and never falls back to another', async () => {
      seed('a', 'Pixel 9')
      seed('b', 'iPhone 15')
      await open()
      await click(clientButton(1))
      await request(server).post('/__fake/reset?client_id=a').expect(204)
      await click(el('refresh'))
      expect(el('target').textContent).toBe('Choose a client')
      expect(el('status').textContent).toBe('The selected client is no longer listed.')
      expect(within(row('token'), 'set')!.disabled).toBe(true)
      expect(texts(el('clients'))).toEqual(['Every client (global)', 'iPhone 15 | b | not enrolled | no calls'])
      expect(clientButton(1).className).toBe('client')
      expect(clientButton(1).ariaPressed).toBe('false')
    })

    it('drops the answer of a refresh for a client that is no longer the target', async () => {
      seed('a', 'Pixel 9')
      seed('b', 'iPhone 15')
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'token', client_id: 'b', fault: { status: 500 }, lifetime: 'sticky' })
        .expect(200)
      let release: () => void = () => {}
      let held = false
      const gate = new Promise<void>((resolve) => (release = resolve))
      await open(async (path, init) => {
        if (path.includes('/scenarios?client_id=a')) {
          held = true
          await gate
        }
        return fetchFn(path, init)
      })

      const slow = click(clientButton(1))
      while (!held) await sleep(1)
      await click(clientButton(2))
      expect(el('target').textContent).toBe('Client b')
      expect(texts(el('scenarios'))).toEqual(['token: 500 (sticky)'])

      release()
      await slow
      expect(el('target').textContent).toBe('Client b')
      expect(texts(el('scenarios'))).toEqual(['token: 500 (sticky)'])
    })

    it.each([
      ['a Set', 'fault:card_expired', 'For client a: Set card_expired on device_authorization (once).'],
      ['a refusal', 'status', 'For client a: fault status must be an integer from 200 to 599'],
    ])('names the client %s was for when another client was chosen while it ran', async (_name, menu, message) => {
      seed('a', 'Pixel 9')
      seed('b', 'iPhone 15')
      let release: () => void = () => {}
      let held = false
      const gate = new Promise<void>((resolve) => (release = resolve))
      await open(async (path, init) => {
        if (init?.method === 'PUT') {
          held = true
          await gate
        }
        return fetchFn(path, init)
      })
      await click(clientButton(1))

      const slow = click(choose({ route: 'device_authorization', menu: menu, lifetime: 'once', amount: '99' }))
      while (!held) await sleep(1)
      await click(clientButton(2))
      release()
      await slow

      expect(el('status').textContent).toBe(message)
      expect(el('target').textContent).toBe('Client b')
      expect(texts(el('scenarios'))).toEqual(['No scenarios.'])
    })

    it('loads the catalogue again on Refresh when the first load failed, and clears the error', async () => {
      seed('a', 'Pixel 9')
      let failCatalogue = true
      await open((path, init) =>
        failCatalogue && path.endsWith('/catalogue') ? Promise.reject(new Error('down')) : fetchFn(path, init)
      )
      expect(el('status').textContent).toBe('Refresh failed: Could not load the catalogue: Could not reach the fake.')
      expect(el('status').className).toBe('error')
      expect(el('routes').children).toEqual([])
      expect(texts(el('clients'))).toHaveLength(2)

      failCatalogue = false
      await click(el('refresh'))
      expect(el('status').textContent).toBe('Refreshed.')
      expect(el('status').className).toBe('')
      expect(el('routes').children.length).toBeGreaterThan(0)
      expect(row('device_authorization')).toBeDefined()
    })

    it('shows the amount field only while the HTTP status choice is selected', async () => {
      seed('a', 'Pixel 9')
      await open()
      const amount = within(row('device_authorization'), 'amount')!
      expect(amount.hidden).toBe(true)
      choose({ route: 'device_authorization', menu: 'status', lifetime: 'once' })
      expect(amount.hidden).toBe(false)
      choose({ route: 'device_authorization', menu: 'drop', lifetime: 'once' })
      expect(amount.hidden).toBe(true)
      choose({ route: 'device_authorization', menu: 'status', lifetime: 'once' })
      expect(amount.hidden).toBe(false)
    })

    it.each(['succeeds', 'fails'])(
      'leaves the status alone when a refresh for the previous client %s after the client changed',
      async (outcome) => {
        seed('a', 'Pixel 9')
        seed('b', 'iPhone 15')
        let release: () => void = () => {}
        let held = false
        const gate = new Promise<void>((resolve) => (release = resolve))
        await open(async (path, init) => {
          if (path.includes('/scenarios?client_id=a')) {
            held = true
            await gate
            if (outcome === 'fails') throw new Error('down')
          }
          if (path.includes('/scenarios?client_id=b')) throw new Error('down')
          return fetchFn(path, init)
        })

        const slow = click(clientButton(1))
        while (!held) await sleep(1)
        await click(clientButton(2))
        expect(el('status').textContent).toBe('Refresh failed: Could not reach the fake.')

        release()
        await slow
        expect(el('status').textContent).toBe('Refresh failed: Could not reach the fake.')
        expect(el('status').className).toBe('error')
      }
    )

    it('keeps the client a mutation was for in the message when the refresh after it fails for another client', async () => {
      seed('a', 'Pixel 9')
      seed('b', 'iPhone 15')
      let release: () => void = () => {}
      let held = false
      const gate = new Promise<void>((resolve) => (release = resolve))
      await open(async (path, init) => {
        if (init?.method === 'PUT') {
          held = true
          await gate
        }
        if (path.includes('/scenarios?client_id=b')) throw new Error('down')
        return fetchFn(path, init)
      })
      await click(clientButton(1))

      const slow = click(choose({ route: 'device_authorization', menu: 'fault:card_expired', lifetime: 'once' }))
      while (!held) await sleep(1)
      await click(clientButton(2))
      release()
      await slow

      expect(el('status').textContent).toBe(
        'For client a: Set card_expired on device_authorization (once). Refresh failed: Could not reach the fake.'
      )
      expect(el('status').className).toBe('error')
    })

    const inputs = () => ['ios-build', 'ios-versions', 'android-build', 'android-versions'].map((id) => el(id).value)
    const versionControls = () =>
      [
        'ios-build',
        'ios-versions',
        'ios-set',
        'android-build',
        'android-versions',
        'android-set',
        'versions-clear',
      ].map((id) => el(id).disabled)
    const type = (id: string, value: string) => void (el(id).value = value)
    const iosStatus = async () =>
      (await request(server).get('/cardtap/v3/status/ios/mobile_card')).body as {
        minVersion: string
        supportedVersions: string[]
      }
    const setVersions = (body: object) => request(server).put('/__fake/app-versions').send(body).expect(200)

    it('shows the app versions and sets them with no client chosen', async () => {
      await setVersions({ os: 'android', min_build: 7, supported_versions: ['1.0.0', '2.0.0'] })
      await open()
      expect(inputs()).toEqual(['1', '1.0.0', '7', '1.0.0, 2.0.0'])

      type('ios-build', '2802')
      type('ios-versions', ' 4.3.0 ,4.4.0')
      await click(el('ios-set'))
      expect(await iosStatus()).toMatchObject({ minVersion: '2802', supportedVersions: ['4.3.0', '4.4.0'] })
      expect(el('versions-status').textContent).toBe('Set the iOS versions.')
      expect(el('versions-status').className).toBe('')
      expect(el('status').textContent).toBe('')
      expect(el('target').textContent).toBe('')
      expect(inputs()).toEqual(['2802', '4.3.0, 4.4.0', '7', '1.0.0, 2.0.0'])
    })

    it("shows the fake's refusal and keeps what was typed", async () => {
      await open()
      type('ios-build', '0')
      type('android-versions', '1.0.0,')
      await click(el('ios-set'))
      expect(el('versions-status').textContent).toBe('min_build must be an integer from 1 to 2147483647')
      expect(el('versions-status').className).toBe('error')
      await click(el('android-set'))
      expect(el('versions-status').textContent).toContain('supported_versions must be')
      expect([el('ios-build').value, el('android-versions').value]).toEqual(['0', '1.0.0,'])
      expect((await iosStatus()).minVersion).toBe('1')
    })

    it("keeps a value typed for the other platform when one platform's Set is clicked", async () => {
      await open()
      type('android-build', '88888')
      await click(el('ios-set'))
      expect(el('android-build').value).toBe('88888')
    })

    it('keeps a typed value while a client is chosen and a scenario set, and Refresh replaces it', async () => {
      seed('a', 'Pixel 9')
      await open()
      type('ios-build', '42')
      await click(clientButton(1))
      await click(choose({ route: 'token', menu: 'drop', lifetime: 'sticky' }))
      expect(el('ios-build').value).toBe('42')

      await click(el('refresh'))
      expect(el('ios-build').value).toBe('1')
      expect(el('status').textContent).toBe('Refreshed.')
    })

    it('restores both platforms to the defaults', async () => {
      await setVersions({ min_build: 9, supported_versions: ['2.0.0'] })
      await open()
      await click(el('versions-clear'))
      expect(inputs()).toEqual(['1', '1.0.0', '1', '1.0.0'])
      expect(el('versions-status').textContent).toBe('Restored the default app versions.')
      expect((await iosStatus()).minVersion).toBe('1')
    })

    const noticeFields = () =>
      ['ios-notice-message', 'ios-notice-link', 'android-notice-message', 'android-notice-link'].map(
        (id) => el(id).value
      )
    const noticeControls = () =>
      [
        'ios-notice-message',
        'ios-notice-link',
        'ios-notice-set',
        'android-notice-message',
        'android-notice-link',
        'android-notice-set',
        'notice-clear',
      ].map((id) => el(id).disabled)
    const statusOf = async (os: string) =>
      (await request(server).get(`/cardtap/v3/status/${os}/mobile_card`)).body as {
        statusMessage?: string
        contactLink: string
      }
    const heldNotice = async () => (await request(server).get('/__fake/service-notice')).body as unknown
    const publishNotice = (body: object) => request(server).put('/__fake/service-notice').send(body).expect(200)

    it('shows the service notice of each platform and publishes one with no client chosen', async () => {
      const link = 'https://example.test/notice'
      await publishNotice({ os: 'android', message: 'Android only.', contact_link: link })
      await open()
      expect(noticeFields()).toEqual(['', '', 'Android only.', link])

      type('ios-notice-message', 'Slow today.')
      type('ios-notice-link', 'https://example.test/ios')
      await click(el('ios-notice-set'))
      expect(await statusOf('ios')).toMatchObject({
        statusMessage: 'Slow today.',
        contactLink: 'https://example.test/ios',
      })
      expect(el('notice-status').textContent).toBe('Published the iOS service notice.')
      expect(el('notice-status').className).toBe('')
      expect(el('status').textContent).toBe('')
      expect(el('target').textContent).toBe('')
      expect(noticeFields()).toEqual(['Slow today.', 'https://example.test/ios', 'Android only.', link])
    })

    it('publishes a notice with no contact link when the link is left empty', async () => {
      await open()
      type('android-notice-message', 'Slow today.')
      await click(el('android-notice-set'))
      expect(el('notice-status').textContent).toBe('Published the Android service notice.')
      expect(await heldNotice()).toEqual({ ios: null, android: { message: 'Slow today.' } })
    })

    it("shows the fake's refusal of a notice and keeps what was typed", async () => {
      await open()
      type('ios-notice-link', 'https://example.test/ios')
      await click(el('ios-notice-set'))
      expect(el('notice-status').textContent).toBe('message must be a non-blank string of at most 512 characters')
      expect(el('notice-status').className).toBe('error')
      expect(noticeFields()).toEqual(['', 'https://example.test/ios', '', ''])
      expect(await heldNotice()).toEqual({ ios: null, android: null })
    })

    it("keeps a notice typed for the other platform when one platform's Publish is clicked", async () => {
      await open()
      type('android-notice-message', 'Not yet published.')
      type('ios-notice-message', 'Slow today.')
      await click(el('ios-notice-set'))
      expect(el('android-notice-message').value).toBe('Not yet published.')
    })

    it('keeps a typed notice and device limit while a client is chosen and a scenario set, and Refresh replaces them', async () => {
      seed('a', 'Pixel 9')
      await open()
      type('ios-notice-message', 'Not yet published.')
      type('device-limit', '42')
      await click(clientButton(1))
      await click(choose({ route: 'token', menu: 'drop', lifetime: 'sticky' }))
      expect(el('ios-notice-message').value).toBe('Not yet published.')
      expect(el('device-limit').value).toBe('42')

      await click(el('refresh'))
      expect(el('ios-notice-message').value).toBe('')
      expect(el('device-limit').value).toBe('5')
    })

    it('clears the notice on both platforms', async () => {
      await publishNotice({ message: 'Slow today.', contact_link: 'https://example.test/notice' })
      await open()
      await click(el('notice-clear'))
      expect(noticeFields()).toEqual(['', '', '', ''])
      expect(el('notice-status').textContent).toBe('Cleared the service notice.')
      expect(await statusOf('ios')).not.toHaveProperty('statusMessage')
      expect(await statusOf('android')).not.toHaveProperty('statusMessage')
    })

    const limitControls = () => ['device-limit', 'device-limit-set', 'device-limit-clear'].map((id) => el(id).disabled)
    const heldLimit = async () =>
      ((await request(server).get('/__fake/device-limit')).body as { max_devices: number }).max_devices
    const setLimit = (limit: number) => request(server).put('/__fake/device-limit').send({ max_devices: limit })

    it('shows the device limit and sets it with no client chosen', async () => {
      await setLimit(2).expect(200)
      await open()
      expect(el('device-limit').value).toBe('2')

      type('device-limit', '1')
      await click(el('device-limit-set'))
      expect(await heldLimit()).toBe(1)
      expect(el('device-limit').value).toBe('1')
      expect(el('device-limit-status').textContent).toBe('Set the device limit.')
      expect(el('device-limit-status').className).toBe('')
      expect(el('status').textContent).toBe('')
      expect(el('target').textContent).toBe('')
    })

    it("shows the fake's refusal of an empty device limit and keeps the field as typed", async () => {
      await setLimit(2).expect(200)
      await open()
      type('device-limit', '')
      await click(el('device-limit-set'))
      expect(el('device-limit-status').textContent).toBe('max_devices must be an integer from 1 to 2147483647')
      expect(el('device-limit-status').className).toBe('error')
      expect(el('device-limit').value).toBe('')
      expect(await heldLimit()).toBe(2)
    })

    it('restores the default device limit', async () => {
      await setLimit(2).expect(200)
      await open()
      await click(el('device-limit-clear'))
      expect(el('device-limit').value).toBe('5')
      expect(el('device-limit-status').textContent).toBe('Restored the default device limit.')
      expect(await heldLimit()).toBe(5)
    })

    // The app versions, the service notice and the device limit behave alike around a request.
    it.each([
      { section: 'version', controls: versionControls, first: 'ios-set', second: 'android-set' },
      { section: 'notice', controls: noticeControls, first: 'ios-notice-set', second: 'android-notice-set' },
      { section: 'device limit', controls: limitControls, first: 'device-limit-set', second: 'device-limit-clear' },
    ])('disables the $section inputs and buttons while a request is in flight', async ({ controls, first, second }) => {
      let writes = 0
      await open((path, init) => {
        if (init?.method !== 'GET') writes += 1
        return fetchFn(path, init)
      })
      const { length } = controls()
      expect(controls()).toEqual(Array(length).fill(false))
      const running = click(el(first))
      expect(controls()).toEqual(Array(length).fill(true))
      await click(el(second))
      await running
      expect(controls()).toEqual(Array(length).fill(false))
      expect(writes).toBe(1)
    })

    it.each([
      {
        change: 'a restore',
        arrange: () => setVersions({ min_build: 9 }),
        path: '/app-versions',
        button: 'versions-clear',
        line: 'versions-status',
        message: 'Restored the default app versions. Could not load them: Could not reach the fake.',
        held: async () => (await iosStatus()).minVersion,
        changed: '1',
        field: 'ios-build',
        stale: '9',
        fresh: '1',
      },
      {
        change: 'a notice Clear',
        arrange: () => publishNotice({ message: 'Slow today.' }),
        path: '/service-notice',
        button: 'notice-clear',
        line: 'notice-status',
        message: 'Cleared the service notice. Could not load it: Could not reach the fake.',
        held: async () => (await statusOf('ios')).statusMessage,
        changed: undefined,
        field: 'ios-notice-message',
        stale: 'Slow today.',
        fresh: '',
      },
      {
        change: 'a device limit restore',
        arrange: () => setLimit(9).expect(200),
        path: '/device-limit',
        button: 'device-limit-clear',
        line: 'device-limit-status',
        message: 'Restored the default device limit. Could not load it: Could not reach the fake.',
        held: heldLimit,
        changed: 5,
        field: 'device-limit',
        stale: '9',
        fresh: '5',
      },
    ])('says $change happened when the reload after it fails, and Refresh recovers', async (row) => {
      await row.arrange()
      let failReads = false
      await open((path, init) =>
        failReads && path.endsWith(row.path) && init?.method === 'GET'
          ? Promise.reject(new Error('down'))
          : fetchFn(path, init)
      )
      failReads = true
      await click(el(row.button))
      expect(el(row.line).textContent).toBe(row.message)
      expect(el(row.line).className).toBe('error')
      expect(await row.held()).toBe(row.changed)
      expect(el(row.field).value).toBe(row.stale)

      failReads = false
      await click(el('refresh'))
      expect(el(row.field).value).toBe(row.fresh)
      expect(el(row.line).textContent).toBe('')
      expect(el(row.line).className).toBe('')
    })

    it.each([
      { what: 'app versions', path: '/app-versions', line: 'versions-status', other: 'notice-status' },
      { what: 'service notice', path: '/service-notice', line: 'notice-status', other: 'versions-status' },
      { what: 'device limit', path: '/device-limit', line: 'device-limit-status', other: 'versions-status' },
    ])(
      'reports a failed $what load beside its own section, and still lists the clients',
      async ({ what, path: failing, line, other }) => {
        seed('a', 'Pixel 9')
        await open((path, init) => (path.endsWith(failing) ? Promise.reject(new Error('down')) : fetchFn(path, init)))
        expect(el(line).textContent).toBe(`Could not load the ${what}: Could not reach the fake.`)
        expect(el(line).className).toBe('error')
        expect(el(other).textContent).toBe('')
        expect(el('status').textContent).toBe('')
        expect(texts(el('clients'))).toHaveLength(2)
      }
    )

    it('writes a hostile client name as text and never as markup', async () => {
      const name = '<img src=x onerror=alert(1)>'
      seed('a', name)
      await open()
      expect(clientButton(1).textContent).toBe(`${name} | a | not enrolled | no calls`)
      expect(clientButton(1).children).toEqual([])
    })
  })
})
