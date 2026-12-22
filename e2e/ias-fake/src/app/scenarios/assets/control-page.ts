import { createHash } from 'node:crypto'

import { STYLE } from './control-page.style.js'

// The page is one string, served as is with no runtime dependency; its style is Tailwind compiled ahead of time from
// control-page.css. The scripts and the style are separate constants because the policy below names each by hash, so a
// script that is not byte for byte this one cannot run. They are String.raw templates: no backtick and no dollar-brace
// inside, and a backslash reaches the browser as written.

const MARKUP = `
<header class="border-b-4 border-accent bg-header-bg shadow-header">
  <div class="mx-auto flex max-w-page flex-wrap items-center gap-6 px-6 py-2.5">
    <span class="rounded-box bg-white px-2 py-1"><img class="block h-logo w-auto" src="ui/assets/bc-logo.png" alt="Government of British Columbia"></span>
    <span class="h-9 w-px bg-border" aria-hidden="true"></span>
    <span class="text-app-title font-bold">IAS fake</span>
    <div class="ml-auto flex items-center gap-3"><button id="refresh" class="btn btn-secondary" type="button">Refresh</button></div>
  </div>
</header>
<nav class="border-b border-border bg-surface-subtle" aria-label="Sections">
  <ul class="mx-auto flex max-w-page flex-wrap gap-1 px-6">
    <li><a class="nav-link" href="#versions-title">App versions</a></li>
    <li><a class="nav-link" href="#notice-title">Service notice</a></li>
    <li><a class="nav-link" href="#limit-title">Device limit</a></li>
    <li><a class="nav-link" href="#clients-title">Clients</a></li>
    <li><a class="nav-link" href="#responses-title">Responses</a></li>
    <li><a class="nav-link" href="#scenarios-title">Active scenarios</a></li>
    <li><a class="nav-link" href="#calls-title">Recent calls</a></li>
  </ul>
</nav>
<main class="mx-auto max-w-page px-6">
  <h1 class="mt-8 text-display font-bold">IAS fake control</h1>
  <p class="mt-1 max-w-measure text-lede text-text-secondary">Choose a client to see what the fake answers it, set a fault on one of its routes, and read its recent calls.</p>
  <p class="callout callout-not-production" role="note"><strong>NOT PRODUCTION.</strong> No sign-in: anyone who can reach this address can change what the fake answers.</p>
  <section aria-labelledby="versions-title">
    <h2 id="versions-title">App versions</h2>
    <p class="hint">What the status call tells every client. A minimum build above the app's forces an update, decided only at a cold launch of a BCSC build. A newer supported version offers one, at launch or on return to the foreground. Refresh shows what the fake holds and discards a value typed but not set.</p>
    <div class="version-row" role="group" aria-label="iOS">
      <span class="font-bold">iOS</span>
      <label class="version-label">Minimum build <input id="ios-build" class="field" type="number" min="1"></label>
      <label class="version-label">Supported versions, lowest first <input id="ios-versions" class="field" type="text"></label>
      <button id="ios-set" class="btn btn-secondary btn-sm" type="button" aria-label="Set iOS versions">Set</button>
    </div>
    <div class="version-row" role="group" aria-label="Android">
      <span class="font-bold">Android</span>
      <label class="version-label">Minimum build <input id="android-build" class="field" type="number" min="1"></label>
      <label class="version-label">Supported versions, lowest first <input id="android-versions" class="field" type="text"></label>
      <button id="android-set" class="btn btn-secondary btn-sm" type="button" aria-label="Set Android versions">Set</button>
    </div>
    <div class="mt-3"><button id="versions-clear" class="btn btn-secondary" type="button">Restore defaults</button></div>
    <div class="my-2 min-h-6 text-body-sm"><span id="versions-status" role="status"></span></div>
  </section>
  <section aria-labelledby="notice-title">
    <h2 id="notice-title">Service notice</h2>
    <p class="hint">A message the status call gives every client, which the app shows as a warning banner. An empty message field means none is published. Clear, not publishing a blank, removes the notice on both platforms. The link is optional. An outage fault wins over a notice. Refresh shows what the fake holds and discards a value typed but not published.</p>
    <div class="notice-row" role="group" aria-label="iOS notice">
      <span class="font-bold">iOS</span>
      <label class="version-label">Message <textarea id="ios-notice-message" class="field" rows="2"></textarea></label>
      <label class="version-label">Contact link (optional) <input id="ios-notice-link" class="field" type="url"></label>
      <button id="ios-notice-set" class="btn btn-secondary btn-sm" type="button" aria-label="Publish iOS notice">Publish</button>
    </div>
    <div class="notice-row" role="group" aria-label="Android notice">
      <span class="font-bold">Android</span>
      <label class="version-label">Message <textarea id="android-notice-message" class="field" rows="2"></textarea></label>
      <label class="version-label">Contact link (optional) <input id="android-notice-link" class="field" type="url"></label>
      <button id="android-notice-set" class="btn btn-secondary btn-sm" type="button" aria-label="Publish Android notice">Publish</button>
    </div>
    <div class="mt-3"><button id="notice-clear" class="btn btn-secondary" type="button" aria-label="Clear service notice">Clear</button></div>
    <div class="my-2 min-h-6 text-body-sm"><span id="notice-status" role="status"></span></div>
  </section>
  <section aria-labelledby="limit-title">
    <h2 id="limit-title">Device limit</h2>
    <p class="hint">The limit every id_token reports as bcsc_max_devices. The app shows its device limit banner on Home when a person's device count reaches it, so 1 is enough with one enrolled phone. The app sees a new limit at its next id_token: close it, open it and unlock. Refresh shows what the fake holds and discards a value typed but not set.</p>
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <input id="device-limit" class="field" type="number" min="1" aria-label="Device limit">
      <button id="device-limit-set" class="btn btn-secondary" type="button" aria-label="Set device limit">Set</button>
      <button id="device-limit-clear" class="btn btn-secondary" type="button">Restore default</button>
    </div>
    <div class="my-2 min-h-6 text-body-sm"><span id="device-limit-status" role="status"></span></div>
  </section>
  <div class="mt-8 grid items-start gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
    <section aria-labelledby="clients-title">
      <h2 id="clients-title">Clients</h2>
      <div id="clients" class="mt-3 flex flex-col gap-2"></div>
    </section>
    <section aria-labelledby="target">
      <h2 id="target">Choose a client</h2>
      <p id="warning" class="callout callout-warn" hidden>Every client is the target. Setting or clearing a global scenario changes what the fake answers every client, and the status, discovery and JWKS calls that carry no client.</p>
      <div class="my-2 min-h-6 text-body-sm"><span id="status" role="status"></span></div>
      <h3 id="responses-title">Responses</h3>
      <p class="hint">A route with no handler yet never fires.</p>
      <div id="routes" class="mt-2 border-t border-border"></div>
      <h3 id="scenarios-title">Active scenarios</h3>
      <ul id="scenarios" class="log"></ul>
      <div class="mt-3 flex flex-wrap items-center gap-3"><button id="clear" class="btn btn-secondary" type="button">Clear</button> <span id="clear-note" class="hint">Clears every scenario on this target, not one route's. A global scenario still fires for a client afterwards.</span></div>
      <h3 id="calls-title">Recent calls</h3>
      <p id="calls-note" class="hint" hidden>Calls the fake could not attribute to a client. A call a global fault hit appears under its own client.</p>
      <ul id="calls" class="log"></ul>
    </section>
  </div>
</main>
<footer class="mt-12 border-t-4 border-accent bg-footer-bg text-on-footer">
  <p class="mx-auto max-w-page p-6 text-hint">IAS fake. NOT PRODUCTION: synthetic personas and fake keys only, and every restart resets its state.</p>
</footer>
`

const API_SCRIPT = `
// Built-ins only, so a test can run it with no DOM and no global fetch.
const createApi = function (fetchFn, base) {
  const messageOf = function (body, status) {
    if (body !== null && typeof body === 'object') {
      if (typeof body.error_description === 'string' && body.error_description !== '') return body.error_description
      if (typeof body.error === 'string' && body.error !== '') return body.error
    }
    return 'HTTP ' + status
  }
  const query = function (target) {
    return target.global ? 'global=true' : 'client_id=' + encodeURIComponent(target.client_id)
  }
  const fetchOrThrow = async function (method, path, body) {
    const init =
      body === undefined
        ? { method: method }
        : { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    try {
      return await fetchFn(base + path, init)
    } catch (error) {
      throw new Error('Could not reach the fake.')
    }
  }
  const readJson = async function (res) {
    try {
      return { parsed: JSON.parse(await res.text()), readable: true }
    } catch (error) {
      return { parsed: undefined, readable: false }
    }
  }
  const send = async function (method, path, body) {
    const res = await fetchOrThrow(method, path, body)
    if (res.status === 204) return undefined
    const answer = await readJson(res)
    if (!res.ok) throw new Error(messageOf(answer.parsed, res.status))
    if (!answer.readable) throw new Error('The fake answered with a body that is not JSON.')
    return answer.parsed
  }
  const isScenario = function (value) {
    return typeof value === 'object' && value !== null && typeof value.id === 'string'
  }
  const isPlatformVersions = function (value) {
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof value.min_build === 'number' &&
      Array.isArray(value.supported_versions)
    )
  }
  const versionsOf = function (value) {
    if (!value || !isPlatformVersions(value.ios) || !isPlatformVersions(value.android)) {
      throw new Error('The fake answered with something that is not the app versions.')
    }
    return value
  }
  const isPlatformNotice = function (value) {
    if (value === null) return true
    return (
      typeof value === 'object' &&
      typeof value.message === 'string' &&
      (value.contact_link === undefined || typeof value.contact_link === 'string')
    )
  }
  const noticeOf = function (value) {
    if (!value || !isPlatformNotice(value.ios) || !isPlatformNotice(value.android)) {
      throw new Error('The fake answered with something that is not the service notice.')
    }
    return value
  }
  const limitOf = function (value) {
    if (typeof value?.max_devices !== 'number') {
      throw new Error('The fake answered with something that is not the device limit.')
    }
    return value
  }
  return {
    clients: async function () {
      return (await send('GET', 'clients')).clients
    },
    catalogue: async function () {
      return (await send('GET', 'catalogue')).routes
    },
    scenarios: async function (target) {
      return (await send('GET', 'scenarios?' + query(target))).scenarios
    },
    setScenario: async function (target, route, response, lifetime) {
      const who = target.global ? { global: true } : { client_id: target.client_id }
      const set = await send('PUT', 'scenarios', Object.assign({ route: route }, who, { fault: response, lifetime: lifetime }))
      if (!isScenario(set)) {
        throw new Error('The fake answered Set with something that is not a scenario.')
      }
      return set
    },
    clear: async function (target) {
      if ((await send('DELETE', 'scenarios?' + query(target))) !== undefined) {
        throw new Error('The fake answered Clear with something other than 204.')
      }
    },
    versions: async function () {
      return versionsOf(await send('GET', 'app-versions'))
    },
    setVersions: async function (os, build, supported) {
      return versionsOf(await send('PUT', 'app-versions', { os: os, min_build: build, supported_versions: supported }))
    },
    clearVersions: async function () {
      if ((await send('DELETE', 'app-versions')) !== undefined) {
        throw new Error('The fake answered Restore defaults with something other than 204.')
      }
    },
    notice: async function () {
      return noticeOf(await send('GET', 'service-notice'))
    },
    publishNotice: async function (os, message, link) {
      // JSON drops an undefined value, so an empty link sends no contact_link.
      const body = { os: os, message: message, contact_link: link || undefined }
      return noticeOf(await send('PUT', 'service-notice', body))
    },
    clearNotice: async function () {
      if ((await send('DELETE', 'service-notice')) !== undefined) {
        throw new Error('The fake answered Clear with something other than 204.')
      }
    },
    deviceLimit: async function () {
      return limitOf(await send('GET', 'device-limit'))
    },
    setDeviceLimit: async function (limit) {
      return limitOf(await send('PUT', 'device-limit', { max_devices: limit }))
    },
    clearDeviceLimit: async function () {
      if ((await send('DELETE', 'device-limit')) !== undefined) {
        throw new Error('The fake answered Restore default with something other than 204.')
      }
    },
    calls: async function (target) {
      const selector = target.global ? 'unattributed=true' : query(target)
      return (await send('GET', 'requests?' + selector)).requests
    },
  }
}
`

const CONTROLLER_SCRIPT = `
// Holds the selected target and the rules for a request in flight. It draws nothing: the view does.
const createController = function (api, view) {
  let target = null
  let inFlight = 0

  const track = async function (work) {
    inFlight += 1
    view.setBusy(true)
    try {
      return await work()
    } finally {
      inFlight -= 1
      view.setBusy(inFlight > 0)
    }
  }

  const vanished = function (asked, clients) {
    if (asked === null || asked.global) return false
    return !clients.some(function (client) { return client.client_id === asked.client_id })
  }

  let catalogueShown = false
  const loadCatalogue = async function () {
    if (catalogueShown) return undefined
    try {
      view.showCatalogue(await api.catalogue())
      catalogueShown = true
      return undefined
    } catch (error) {
      return 'Could not load the catalogue: ' + error.message
    }
  }

  // Resolves to false when the answer went stale because another target was chosen meanwhile.
  const loadTarget = async function (asked) {
    const clients = await api.clients()
    if (target !== asked) return false
    if (vanished(asked, clients)) {
      target = null
      view.showTarget(null)
      view.status('The selected client is no longer listed.', true)
    }
    view.showClients(clients, target)
    const current = target
    if (current === null) return true
    const results = await Promise.all([api.scenarios(current), api.calls(current)])
    if (target !== current) return false
    view.showScenarios(results[0])
    view.showCalls(results[1])
    return true
  }

  // Read-only. Resolves to undefined when the view is current, to an error message, or to null when the answer went
  // stale: a stale answer, good or bad, must not touch the status line.
  const load = async function () {
    const asked = target
    const missing = await loadCatalogue()
    try {
      return (await loadTarget(asked)) ? missing : null
    } catch (error) {
      return target === asked ? error.message : null
    }
  }

  const loadVersions = async function () {
    try {
      view.showVersions(await api.versions())
      view.versionsStatus('', false)
    } catch (error) {
      view.versionsStatus('Could not load the app versions: ' + error.message, true)
    }
  }

  const loadNotice = async function () {
    try {
      view.showNotice(await api.notice())
      view.noticeStatus('', false)
    } catch (error) {
      view.noticeStatus('Could not load the service notice: ' + error.message, true)
    }
  }

  const loadDeviceLimit = async function () {
    try {
      view.showDeviceLimit(await api.deviceLimit())
      view.deviceLimitStatus('', false)
    } catch (error) {
      view.deviceLimitStatus('Could not load the device limit: ' + error.message, true)
    }
  }

  const refresh = function () {
    return track(async function () {
      const before = target
      const problem = await load()
      if (problem === null) return
      if (problem !== undefined) view.status('Refresh failed: ' + problem, true)
      else if (before === null || target !== null) view.status('Refreshed.', false)
    })
  }

  const where = function (asked) {
    return asked.global ? 'every client' : 'client ' + asked.client_id
  }

  // The tester may have chosen another target while the request ran: say which one this was for.
  const report = function (message, asked, isError) {
    view.status(target === asked ? message : 'For ' + where(asked) + ': ' + message, isError)
  }

  const mutate = function (work, done) {
    if (target === null || inFlight > 0) return Promise.resolve()
    const asked = target
    return track(async function () {
      try {
        await work(asked)
      } catch (error) {
        report(error.message, asked, true)
        return
      }
      report(done, asked, false)
      const problem = await load()
      if (typeof problem === 'string') report(done + ' Refresh failed: ' + problem, asked, true)
    })
  }

  // The versions, notice and device limit belong to no client, so need no target. The work resolves to what to report.
  const mutatePlatforms = function (showStatus, work) {
    if (inFlight > 0) return Promise.resolve()
    return track(async function () {
      try {
        showStatus(await work(), false)
      } catch (error) {
        showStatus(error.message, true)
      }
    })
  }

  const platformName = function (os) {
    return os === 'ios' ? 'iOS' : 'Android'
  }

  const describe = function (response) {
    if (typeof response === 'string') return response
    return response.kind === 'drop' ? 'a dropped connection' : 'HTTP ' + response.status
  }

  return {
    start: function () {
      return track(async function () {
        await loadVersions()
        await loadNotice()
        await loadDeviceLimit()
        const problem = await load()
        if (typeof problem === 'string') view.status('Refresh failed: ' + problem, true)
      })
    },
    select: function (next) {
      target = next
      view.showTarget(next)
      return refresh()
    },
    set: function (route, response, lifetime) {
      return mutate(function (asked) {
        return api.setScenario(asked, route, response, lifetime)
      }, 'Set ' + describe(response) + ' on ' + route + ' (' + lifetime + ').')
    },
    clear: function () {
      return mutate(function (asked) {
        return api.clear(asked)
      }, 'Cleared every scenario on this target.')
    },
    setVersions: function (os, build, supported) {
      return mutatePlatforms(view.versionsStatus, async function () {
        // Only this platform's inputs: the other's may hold a value typed but not set.
        view.showVersions(await api.setVersions(os, build, supported), [os])
        return 'Set the ' + platformName(os) + ' versions.'
      })
    },
    clearVersions: function () {
      return mutatePlatforms(view.versionsStatus, async function () {
        await api.clearVersions()
        const restored = 'Restored the default app versions.'
        try {
          view.showVersions(await api.versions())
        } catch (error) {
          throw new Error(restored + ' Could not load them: ' + error.message)
        }
        return restored
      })
    },
    publishNotice: function (os, message, link) {
      return mutatePlatforms(view.noticeStatus, async function () {
        // Only this platform's inputs: the other's may hold a notice typed but not published.
        view.showNotice(await api.publishNotice(os, message, link), [os])
        return 'Published the ' + platformName(os) + ' service notice.'
      })
    },
    clearNotice: function () {
      return mutatePlatforms(view.noticeStatus, async function () {
        await api.clearNotice()
        const cleared = 'Cleared the service notice.'
        try {
          view.showNotice(await api.notice())
        } catch (error) {
          throw new Error(cleared + ' Could not load it: ' + error.message)
        }
        return cleared
      })
    },
    setDeviceLimit: function (limit) {
      return mutatePlatforms(view.deviceLimitStatus, async function () {
        view.showDeviceLimit(await api.setDeviceLimit(limit))
        return 'Set the device limit.'
      })
    },
    clearDeviceLimit: function () {
      return mutatePlatforms(view.deviceLimitStatus, async function () {
        await api.clearDeviceLimit()
        const restored = 'Restored the default device limit.'
        try {
          view.showDeviceLimit(await api.deviceLimit())
        } catch (error) {
          throw new Error(restored + ' Could not load it: ' + error.message)
        }
        return restored
      })
    },
    // Choosing a client does not reload the versions, notice or device limit, so a value being typed there stays.
    refresh: function () {
      return Promise.all([track(loadVersions), track(loadNotice), track(loadDeviceLimit), refresh()])
    },
  }
}
`

const PAGE_SCRIPT = String.raw`
// Every value from the fake reaches the page through textContent, value or className, never as markup.
const bind = function (doc, fetchFn, pathname) {
  const api = createApi(fetchFn, pathname.replace(/ui\/?$/, ''))
  const byId = function (id) {
    return doc.getElementById(id)
  }
  const make = function (tag, className, text) {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }
  const option = function (value, text) {
    const node = make('option', '', text)
    node.value = value
    return node
  }
  const listOf = function (id, lines, empty) {
    const items = lines.length === 0 ? [empty] : lines
    byId(id).replaceChildren.apply(byId(id), items.map(function (line) { return make('li', '', line) }))
  }

  const PLATFORMS = ['ios', 'android']
  const PLATFORM_CONTROLS = ['versions-clear', 'notice-clear', 'device-limit', 'device-limit-set', 'device-limit-clear']
  PLATFORMS.forEach(function (os) {
    PLATFORM_CONTROLS.push(os + '-build', os + '-versions', os + '-set')
    PLATFORM_CONTROLS.push(os + '-notice-message', os + '-notice-link', os + '-notice-set')
  })
  const setButtons = []
  let busy = false
  let hasTarget = false
  let controller

  const applyDisabled = function () {
    const off = busy || !hasTarget
    setButtons.forEach(function (button) { button.disabled = off })
    byId('clear').disabled = off
    byId('refresh').disabled = busy
    // The inputs too, so an answer cannot overwrite a newer edit.
    PLATFORM_CONTROLS.forEach(function (id) { byId(id).disabled = busy })
  }

  const clientButton = function (text, selected, target) {
    const button = make('button', selected ? 'client selected' : 'client', text)
    button.type = 'button'
    button.ariaPressed = selected ? 'true' : 'false'
    button.addEventListener('click', function () { return controller.select(target) })
    return button
  }

  const responseOf = function (menu, amount) {
    if (menu.value === 'status') return { status: Number(amount.value) }
    if (menu.value === 'drop') return { kind: 'drop' }
    return menu.value.slice('fault:'.length)
  }

  const routeRow = function (entry) {
    const menu = make('select', 'menu field')
    menu.ariaLabel = 'Response for ' + entry.route
    entry.faults.forEach(function (fault) {
      menu.appendChild(option('fault:' + fault.name, fault.name + ' (' + fault.status + ')'))
    })
    menu.appendChild(option('status', 'HTTP status...'))
    menu.appendChild(option('drop', 'Drop connection'))
    menu.value = entry.faults.length === 0 ? 'status' : 'fault:' + entry.faults[0].name
    const amount = make('input', 'amount field')
    amount.type = 'number'
    amount.value = '404'
    amount.ariaLabel = 'HTTP status'
    amount.hidden = menu.value !== 'status'
    menu.addEventListener('change', function () { amount.hidden = menu.value !== 'status' })
    const lifetime = make('select', 'lifetime field')
    lifetime.ariaLabel = 'Lifetime'
    lifetime.appendChild(option('once', 'once'))
    lifetime.appendChild(option('sticky', 'sticky'))
    lifetime.value = 'once'
    const set = make('button', 'set btn btn-secondary btn-sm', 'Set')
    set.type = 'button'
    set.disabled = true
    set.addEventListener('click', function () {
      return controller.set(entry.route, responseOf(menu, amount), lifetime.value)
    })
    setButtons.push(set)
    const row = make('div', 'row')
    const parts = [make('span', 'route', entry.route), menu, amount, lifetime, set]
    parts.forEach(function (part) { row.appendChild(part) })
    return row
  }

  const describeScenario = function (scenario) {
    let what = ''
    if (scenario.sequence) what = 'sequence of ' + scenario.sequence.length
    else if (scenario.fault) what = String(scenario.fault.name || scenario.fault.kind || scenario.fault.status)
    const left = scenario.remaining === null ? 'sticky' : scenario.remaining + ' left'
    return scenario.route + ': ' + what + ' (' + left + ')'
  }

  const describeCall = function (call) {
    const status = call.status === null ? '-' : String(call.status)
    return [call.time, call.method, call.route, call.path, status, call.scenario || ''].join(' ').trim()
  }

  const report = function (id, message, isError) {
    const node = byId(id)
    node.textContent = message
    node.className = isError ? 'error' : ''
  }

  const view = {
    setBusy: function (flag) {
      busy = flag
      applyDisabled()
    },
    status: function (message, isError) {
      report('status', message, isError)
    },
    versionsStatus: function (message, isError) {
      report('versions-status', message, isError)
    },
    noticeStatus: function (message, isError) {
      report('notice-status', message, isError)
    },
    deviceLimitStatus: function (message, isError) {
      report('device-limit-status', message, isError)
    },
    showCatalogue: function (routes) {
      const rows = routes.map(routeRow)
      byId('routes').replaceChildren.apply(byId('routes'), rows)
      applyDisabled()
    },
    showClients: function (clients, target) {
      const entries = [clientButton('Every client (global)', target !== null && target.global === true, { global: true })]
      clients.forEach(function (client) {
        const text = [
          client.client_name === null ? '(unnamed)' : client.client_name,
          client.client_id,
          client.enrolled ? 'enrolled' : 'not enrolled',
          client.last_call === null ? 'no calls' : 'last call ' + client.last_call,
        ].join(' | ')
        const selected = target !== null && target.global !== true && target.client_id === client.client_id
        entries.push(clientButton(text, selected, { client_id: client.client_id }))
      })
      byId('clients').replaceChildren.apply(byId('clients'), entries)
    },
    showTarget: function (target) {
      hasTarget = target !== null
      const global = target !== null && target.global === true
      byId('target').textContent =
        target === null ? 'Choose a client' : global ? 'Every client (global)' : 'Client ' + target.client_id
      byId('warning').hidden = !global
      byId('calls-title').textContent = global ? 'Unattributed calls' : 'Recent calls'
      byId('calls-note').hidden = !global
      byId('scenarios').replaceChildren()
      byId('calls').replaceChildren()
      applyDisabled()
    },
    showVersions: function (versions, platforms) {
      ;(platforms || PLATFORMS).forEach(function (os) {
        byId(os + '-build').value = String(versions[os].min_build)
        byId(os + '-versions').value = versions[os].supported_versions.join(', ')
      })
    },
    showNotice: function (notices, platforms) {
      ;(platforms || PLATFORMS).forEach(function (os) {
        const notice = notices[os] || {}
        byId(os + '-notice-message').value = notice.message || ''
        byId(os + '-notice-link').value = notice.contact_link || ''
      })
    },
    showDeviceLimit: function (limit) {
      byId('device-limit').value = String(limit.max_devices)
    },
    showScenarios: function (scenarios) {
      listOf('scenarios', scenarios.map(describeScenario), 'No scenarios.')
    },
    showCalls: function (calls) {
      listOf('calls', calls.map(describeCall), 'No calls.')
    },
  }

  controller = createController(api, view)
  PLATFORMS.forEach(function (os) {
    byId(os + '-set').addEventListener('click', function () {
      const supported = byId(os + '-versions').value.split(',').map(function (version) { return version.trim() })
      return controller.setVersions(os, Number(byId(os + '-build').value), supported)
    })
    byId(os + '-notice-set').addEventListener('click', function () {
      return controller.publishNotice(os, byId(os + '-notice-message').value, byId(os + '-notice-link').value)
    })
  })
  byId('versions-clear').addEventListener('click', function () { return controller.clearVersions() })
  byId('notice-clear').addEventListener('click', function () { return controller.clearNotice() })
  byId('device-limit-set').addEventListener('click', function () {
    return controller.setDeviceLimit(Number(byId('device-limit').value))
  })
  byId('device-limit-clear').addEventListener('click', function () { return controller.clearDeviceLimit() })
  byId('clear').addEventListener('click', function () { return controller.clear() })
  byId('refresh').addEventListener('click', function () { return controller.refresh() })
  return controller.start()
}

if (typeof window !== 'undefined') bind(window.document, window.fetch.bind(window), window.location.pathname)
`

const sha256 = (text: string): string => `'sha256-${createHash('sha256').update(text).digest('base64')}'`

/** The page, exactly as served: the hashes in `CONTROL_PAGE_CSP` are of the constants it embeds. */
export const CONTROL_PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>IAS fake control</title>
<style>${STYLE}</style>
</head>
<body>${MARKUP}
<script id="api">${API_SCRIPT}</script>
<script id="controller">${CONTROLLER_SCRIPT}</script>
<script id="page">${PAGE_SCRIPT}</script>
</body>
</html>
`

// Limits what the page itself loads and requests. It does not protect the control API, which is unauthenticated by design.
export const CONTROL_PAGE_CSP = [
  "default-src 'none'",
  `script-src ${[API_SCRIPT, CONTROLLER_SCRIPT, PAGE_SCRIPT].map(sha256).join(' ')}`,
  `style-src ${sha256(STYLE)}`,
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')
