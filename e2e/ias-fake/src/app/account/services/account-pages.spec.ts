import { MobileAppStatus } from '../../../common/store/client.store.js'
import type { DeviceRow } from '../dto/device-row.dto.js'
import { devicesPage } from './account-pages.js'

const row = (overrides: Partial<DeviceRow> = {}): DeviceRow => ({
  nickname: 'Phone',
  setUpOn: new Date('2020-01-02T23:59:59Z'),
  status: MobileAppStatus.Activated,
  current: false,
  ...overrides,
})

// One zone behind UTC and one ahead, so a renderer that used local dates fails in at least one of them.
const ZONES = ['America/Vancouver', 'Pacific/Auckland']

const items = (html: string): string[] => html.split('\n').filter((line) => line.startsWith('<li>'))

describe('devicesPage', () => {
  it('escapes all five HTML-significant characters in a nickname', () => {
    const html = devicesPage([row({ nickname: `a&b<c>d"e'f` })])

    expect(items(html)).toEqual(['<li>a&amp;b&lt;c&gt;d&quot;e&#39;f, set up 2020-01-02, Activated</li>'])
  })

  it('renders the empty state', () => {
    const html = devicesPage([])

    expect(html).toContain('No devices')
    expect(items(html)).toEqual([])
  })

  it('renders no expiry or marker when the row has none', () => {
    const [item] = items(devicesPage([row()]))

    expect(item).not.toContain('expires')
    expect(item).not.toContain('(this device)')
  })

  it.each([[undefined], ['   ']])('labels the nickname %j as an unnamed device', (nickname) => {
    expect(items(devicesPage([row({ nickname })]))[0]).toContain('Unnamed device')
  })
})

describe.each(ZONES)('devicesPage dates in %s', (zone) => {
  const originalZone = process.env.TZ

  beforeAll(() => {
    process.env.TZ = zone
  })

  afterAll(() => {
    if (originalZone === undefined) delete process.env.TZ
    else process.env.TZ = originalZone
  })

  it('renders the status, the UTC dates and the current-device marker', () => {
    const [item] = items(
      devicesPage([
        row({
          status: MobileAppStatus.Expired,
          setUpOn: new Date('2020-01-02T03:00:00Z'),
          expiresOn: new Date('2031-03-04T20:00:00Z'),
          current: true,
        }),
      ])
    )

    expect(item).toContain('Expired')
    expect(item).toContain('set up 2020-01-02')
    expect(item).toContain('expires 2031-03-04')
    expect(item).toContain('(this device)')
  })
})
