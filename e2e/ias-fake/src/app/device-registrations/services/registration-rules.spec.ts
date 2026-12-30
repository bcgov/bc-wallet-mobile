import { ClientRegistration, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus } from '../../../common/store/device-code.store.js'
import { effectiveStatus, isActivated, isDecidable, isRegistered, registeredIdentityId } from './registration-rules.js'

const code = (status: DeviceCodeStatus, identityId?: string): DeviceCodeRecord => ({
  deviceCode: `dc-${status}-${identityId ?? 'none'}`,
  userCode: 'UC',
  clientId: 'c',
  status,
  identityId,
  expiresAt: new Date(0),
})

describe('registeredIdentityId', () => {
  it('takes the newest registered code', () => {
    expect(
      registeredIdentityId([code(DeviceCodeStatus.Completed, 'old'), code(DeviceCodeStatus.Approved, 'new')])
    ).toBe('new')
  })

  it('is undefined with nothing registered', () => {
    expect(registeredIdentityId([code(DeviceCodeStatus.Pending, 'x')])).toBeUndefined()
  })
})

describe('isRegistered', () => {
  it.each([
    [DeviceCodeStatus.Approved, true],
    [DeviceCodeStatus.Completed, true],
    [DeviceCodeStatus.Pending, false],
    [DeviceCodeStatus.Denied, false],
  ])('reads a %s code as %s', (status, expected) => {
    expect(isRegistered(code(status))).toBe(expected)
  })

  it('counts no code as not registered', () => {
    expect(isRegistered(undefined)).toBe(false)
  })
})

describe('isDecidable', () => {
  it.each([
    [DeviceCodeStatus.Pending, true],
    [DeviceCodeStatus.Approved, true],
    [DeviceCodeStatus.Denied, true],
    [DeviceCodeStatus.Completed, false],
  ])('reads a %s code as %s', (status, expected) => {
    expect(isDecidable(code(status))).toBe(expected)
  })

  it('counts no code as not decidable', () => {
    expect(isDecidable(undefined)).toBe(false)
  })
})

const EXPIRES_AT = new Date('2030-01-01T00:00:00Z')
const client = (mobileApp?: ClientRegistration['mobileApp']): ClientRegistration => ({
  clientId: 'c',
  registrationAccessToken: 'rat',
  metadata: {},
  jwks: { keys: [] },
  createdAt: new Date(0),
  mobileApp,
})

describe('effectiveStatus', () => {
  it.each([undefined, { status: MobileAppStatus.Activated }])('reads %j with no expiry as Activated', (mobileApp) => {
    expect(effectiveStatus(client(mobileApp), EXPIRES_AT)).toBe(MobileAppStatus.Activated)
  })

  it.each([MobileAppStatus.Suspended, MobileAppStatus.Expired])(
    'returns a stored %s unchanged past its expiry',
    (status) => {
      expect(effectiveStatus(client({ status, expiresAt: EXPIRES_AT }), new Date(EXPIRES_AT.getTime() + 1))).toBe(
        status
      )
    }
  )
})

describe('a stored Suspended or Expired app', () => {
  const FUTURE = new Date(EXPIRES_AT.getTime() + 1000)

  it.each([MobileAppStatus.Suspended, MobileAppStatus.Expired])(
    'reads %s as stored, with no expiry or a future one',
    (status) => {
      expect(effectiveStatus(client({ status }), EXPIRES_AT)).toBe(status)
      expect(effectiveStatus(client({ status, expiresAt: FUTURE }), EXPIRES_AT)).toBe(status)
    }
  )

  it.each([MobileAppStatus.Suspended, MobileAppStatus.Expired])('is not Activated when %s', (status) => {
    expect(isActivated(client({ status }), EXPIRES_AT)).toBe(false)
    expect(isActivated(client({ status, expiresAt: FUTURE }), EXPIRES_AT)).toBe(false)
  })
})

describe('isActivated', () => {
  it('counts no client as not Activated', () => {
    expect(isActivated(undefined, EXPIRES_AT)).toBe(false)
  })
})
