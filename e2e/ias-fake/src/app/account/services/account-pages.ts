import type { DeviceRow } from '../dto/device-row.dto.js'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

// Every stored value goes through this: `client_name` is caller-supplied and the app's WebView runs JavaScript.
const escapeHtml = (value: string): string => value.replaceAll(/[&<>"']/g, (char) => ENTITIES[char])

const utcDate = (date: Date): string => date.toISOString().slice(0, 10)

const document = (title: string, body: string): string =>
  `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n</head>\n<body>\n${body}\n</body>\n</html>\n`

export const accountPage = (): string =>
  document(
    'ias-fake: account',
    '<h1>ias-fake: account</h1>\n<p>NOT PRODUCTION. This is a fake of the identity provider account page, for tests.</p>'
  )

export const unauthorizedPage = (): string =>
  document('ias-fake: 401 Unauthorized', '<h1>ias-fake: 401 Unauthorized</h1>\n<p>NOT PRODUCTION.</p>')

const deviceItem = ({ nickname, setUpOn, status, expiresOn, current }: DeviceRow): string => {
  const label = nickname === undefined || nickname.trim() === '' ? 'Unnamed device' : nickname
  const parts = [escapeHtml(label), `set up ${utcDate(setUpOn)}`, escapeHtml(status)]
  if (expiresOn !== undefined) parts.push(`expires ${utcDate(expiresOn)}`)
  if (current) parts.push('(this device)')
  return `<li>${parts.join(', ')}</li>`
}

export const devicesPage = (devices: DeviceRow[]): string => {
  const list = devices.length === 0 ? '<p>No devices</p>' : `<ul>\n${devices.map(deviceItem).join('\n')}\n</ul>`
  return document(
    'ias-fake: devices',
    `<h1>ias-fake: devices</h1>\n<p>NOT PRODUCTION. Devices registered to your account.</p>\n${list}`
  )
}
