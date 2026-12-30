import { Test } from '@nestjs/testing'

import { AppVersionStore, DEFAULT_APP_VERSIONS } from './app-version.store.js'
import { AttestationStore } from './attestation.store.js'
import { ClientStore } from './client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from './device-code.store.js'
import { DeviceLimitStore } from './device-limit.store.js'
import { IdentityStore, SEED_IDENTITIES } from './identity.store.js'
import { PairingCodeStore } from './pairing-code.store.js'
import { DEFAULT_SERVICE_HOURS, ServiceHoursSetting, ServiceHoursStore } from './service-hours.store.js'
import { ServiceNoticeStore } from './service-notice.store.js'
import { StoreResetService } from './store-reset.service.js'
import { StoreModule } from './store.module.js'
import { TokenStore } from './token.store.js'

const inAnHour = () => new Date(Date.now() + 3_600_000)

describe('StoreModule', () => {
  let appVersions: AppVersionStore
  let attestations: AttestationStore
  let clients: ClientStore
  let deviceCodes: DeviceCodeStore
  let deviceLimit: DeviceLimitStore
  let identities: IdentityStore
  let pairingCodes: PairingCodeStore
  let serviceHours: ServiceHoursStore
  let serviceNotices: ServiceNoticeStore
  let tokens: TokenStore
  let resetter: StoreResetService

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule],
    }).compile()
    appVersions = moduleRef.get(AppVersionStore)
    attestations = moduleRef.get(AttestationStore)
    clients = moduleRef.get(ClientStore)
    deviceCodes = moduleRef.get(DeviceCodeStore)
    deviceLimit = moduleRef.get(DeviceLimitStore)
    identities = moduleRef.get(IdentityStore)
    pairingCodes = moduleRef.get(PairingCodeStore)
    serviceHours = moduleRef.get(ServiceHoursStore)
    serviceNotices = moduleRef.get(ServiceNoticeStore)
    tokens = moduleRef.get(TokenStore)
    resetter = moduleRef.get(StoreResetService)
  })

  const seedClient = (clientId: string) => {
    clients.save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    deviceCodes.save({
      deviceCode: `dc-${clientId}`,
      userCode: `UC-${clientId}`,
      clientId,
      status: DeviceCodeStatus.Pending,
      expiresAt: inAnHour(),
    })
    pairingCodes.save({ code: `PC-${clientId}`, transactionId: `tx-${clientId}`, clientId })
    tokens.save({
      refreshToken: `rt-${clientId}`,
      clientId,
      identityId: SEED_IDENTITIES[0].id,
      expiresAt: inAnHour(),
    })
    tokens.saveAccessToken({
      accessToken: `at-${clientId}`,
      clientId,
      identityId: SEED_IDENTITIES[0].id,
      expiresAt: inAnHour(),
      grantExpiresAt: inAnHour(),
    })
  }

  it('seeds the five e2e personas', () => {
    const expected = [
      {
        id: 'shaggy',
        givenName: 'Shaggy',
        familyName: 'Rogers',
        cardType: 'STANDALONE',
        csn: 'C42606379',
        birthdate: '1998-11-14',
        verificationOptions: 'video_call back_check counter',
      },
      {
        id: 'velma',
        givenName: 'Velma',
        familyName: 'Dinkley',
        cardType: 'COMBO',
        csn: 'C82643367',
        birthdate: '1995-12-17',
      },
      {
        id: 'daphne',
        givenName: 'Daphne',
        familyName: 'Blake',
        cardType: 'NONPHOTO',
        csn: 'C26444539',
        birthdate: '1980-09-22',
      },
      { id: 'fred', givenName: 'Fred', familyName: 'Jones', cardType: 'NA', csn: undefined, birthdate: '1968-09-18' },
      {
        id: 'scrappy',
        givenName: 'Scrappy',
        familyName: 'Doo',
        cardType: 'STANDALONE',
        csn: 'C30397560',
        birthdate: '2020-01-01',
        verificationOptions: 'counter',
      },
    ]
    const seeded = identities.list()
    expect(
      seeded.map(({ id, givenName, familyName, cardType, csn, birthdate, verificationOptions }) => ({
        id,
        givenName,
        familyName,
        cardType,
        csn,
        birthdate,
        ...(verificationOptions ? { verificationOptions } : {}),
      }))
    ).toEqual(expected)
    expect(identities.getByCsn('C42606379')?.id).toBe('shaggy')
    expect(identities.getByCsn('N/A')).toBeUndefined()
  })

  it('finds a device code by user code', () => {
    seedClient('a')
    expect(deviceCodes.getByUserCode('UC-a')?.deviceCode).toBe('dc-a')
  })

  it('matches a stored user code in any form', () => {
    seedClient('a')
    expect(deviceCodes.getByUserCode('uca')?.deviceCode).toBe('dc-a')
  })

  it("does not return another client's device code", () => {
    seedClient('a')
    seedClient('b')
    expect(deviceCodes.getByUserCode('uc-b')?.deviceCode).toBe('dc-b')
  })

  const saveBareUserCode = () =>
    deviceCodes.save({
      deviceCode: 'dc-bare',
      userCode: 'ABCDEFGH',
      clientId: 'a',
      status: DeviceCodeStatus.Pending,
      expiresAt: inAnHour(),
    })

  it.each(['abcdefgh', 'ABCD EFGH', ' ABCDEFGH ', 'ABCD\tEFGH', 'ABCD-EFGH', 'abcd-efgh'])(
    'finds a bare user code given as %j',
    (userCode) => {
      saveBareUserCode()
      expect(deviceCodes.getByUserCode(userCode)?.deviceCode).toBe('dc-bare')
    }
  )

  it('finds no device code for an unknown user code', () => {
    saveBareUserCode()
    expect(deviceCodes.getByUserCode('ZZZZZZZZ')).toBeUndefined()
  })

  it('finds an access token by its exact value', () => {
    seedClient('a')
    expect(tokens.getAccessToken('at-a')?.clientId).toBe('a')
    expect(tokens.getAccessToken('at-a ')).toBeUndefined()
    expect(tokens.getAccessToken('rt-a')).toBeUndefined()
    expect(tokens.get('at-a')).toBeUndefined()
  })

  it('reset(clientId) drops only that client', () => {
    seedClient('a')
    seedClient('b')
    resetter.reset('a')
    expect(clients.get('a')).toBeUndefined()
    expect(deviceCodes.get('dc-a')).toBeUndefined()
    expect(pairingCodes.get('PC-a')).toBeUndefined()
    expect(tokens.get('rt-a')).toBeUndefined()
    expect(tokens.getAccessToken('at-a')).toBeUndefined()
    expect(clients.get('b')).toBeDefined()
    expect(deviceCodes.get('dc-b')).toBeDefined()
    expect(pairingCodes.get('PC-b')).toBeDefined()
    expect(tokens.get('rt-b')).toBeDefined()
    expect(tokens.getAccessToken('at-b')).toBeDefined()
  })

  it('resetAll() clears state and restores the seed personas', () => {
    seedClient('a')
    seedClient('b')
    identities.save({ ...SEED_IDENTITIES[0], id: 'extra', csn: 'S99' })
    identities.get(SEED_IDENTITIES[0].id)!.givenName = 'Changed'
    resetter.resetAll()
    expect(clients.list()).toEqual([])
    expect(deviceCodes.get('dc-a')).toBeUndefined()
    expect(pairingCodes.get('PC-a')).toBeUndefined()
    expect(pairingCodes.get('PC-b')).toBeUndefined()
    expect(tokens.get('rt-a')).toBeUndefined()
    expect(tokens.getAccessToken('at-a')).toBeUndefined()
    expect(tokens.getAccessToken('at-b')).toBeUndefined()
    expect(identities.list()).toEqual(SEED_IDENTITIES)
  })

  describe('app versions', () => {
    const saved = { minBuild: 9, supportedVersions: ['2.0.0'] }

    it('reset(clientId) keeps a saved platform, and resetAll() restores the default', () => {
      appVersions.save('ios', saved)
      resetter.reset('a')
      expect(appVersions.get('ios')).toEqual(saved)
      expect(appVersions.get('android')).toEqual(DEFAULT_APP_VERSIONS)
      resetter.resetAll()
      expect(appVersions.get('ios')).toEqual({ minBuild: 1, supportedVersions: ['1.0.0'] })
    })

    it('hands out a copy, so changing it does not change the default', () => {
      appVersions.get('ios').supportedVersions.push('9.9.9')
      expect(appVersions.get('ios').supportedVersions).toEqual(['1.0.0'])
      expect(DEFAULT_APP_VERSIONS.supportedVersions).toEqual(['1.0.0'])
    })
  })

  describe('device limit', () => {
    it('reset(clientId) keeps a saved limit, and resetAll() restores the default', () => {
      deviceLimit.save(2)
      resetter.reset('a')
      expect(deviceLimit.get()).toBe(2)
      resetter.resetAll()
      expect(deviceLimit.get()).toBe(5)
    })
  })

  describe('service notices', () => {
    const saved = { message: 'Planned work on Sunday.', contactLink: 'https://example.test/notice' }

    it('reset(clientId) keeps a notice, and resetAll() clears it', () => {
      serviceNotices.save('ios', saved)
      resetter.reset('a')
      expect(serviceNotices.get('ios')).toEqual(saved)
      expect(serviceNotices.get('android')).toBeUndefined()
      resetter.resetAll()
      expect(serviceNotices.get('ios')).toBeUndefined()
    })

    it('hands out a copy, so changing it does not change the notice', () => {
      serviceNotices.save('ios', saved)
      serviceNotices.get('ios')!.message = 'Changed'
      expect(serviceNotices.get('ios')?.message).toBe('Planned work on Sunday.')
    })
  })

  describe('service hours', () => {
    const saved = (): ServiceHoursSetting => ({
      regularPeriods: [{ startDay: 'MONDAY', endDay: 'FRIDAY', startTime: '07:30', endTime: '17:00' }],
      closures: [{ startDate: 1, endDate: 2, reason: 'HOLIDAY', description: 'Family Day' }],
    })

    it('reset(clientId) keeps saved hours, and resetAll() restores the default', () => {
      serviceHours.save(saved())
      resetter.reset('a')
      expect(serviceHours.get()).toEqual(saved())
      resetter.resetAll()
      expect(serviceHours.get()).toEqual(DEFAULT_SERVICE_HOURS)
      expect(serviceHours.get().regularPeriods).toHaveLength(7)
    })

    it('hands out a copy, so changing it does not change the default', () => {
      serviceHours.get().regularPeriods[0].startTime = '09:00'
      expect(serviceHours.get().regularPeriods[0].startTime).toBe('00:00')
      expect(DEFAULT_SERVICE_HOURS.regularPeriods[0].startTime).toBe('00:00')
    })

    it('copies on the way in and out, so changing either object stores nothing', () => {
      const given = saved()
      serviceHours.save(given)
      given.closures[0].description = 'Changed'
      serviceHours.get().regularPeriods.pop()
      expect(serviceHours.get()).toEqual(saved())
    })
  })

  describe('attestations', () => {
    // X approved the transfer to Y; the control record belongs to neither.
    beforeEach(() => {
      attestations.save({ approverClientId: 'x', jti: 'j1', clientId: 'y' })
      attestations.save({ approverClientId: 'p', jti: 'j2', clientId: 'q' })
    })

    it.each([
      ['the approver', 'x'],
      ['the recipient', 'y'],
    ])('reset(%s) drops the record and keeps the control', (_side, clientId) => {
      resetter.reset(clientId)
      expect(attestations.get('x', 'j1')).toBeUndefined()
      expect(attestations.get('p', 'j2')).toBeDefined()
    })

    it('resetAll() drops both', () => {
      resetter.resetAll()
      expect(attestations.get('x', 'j1')).toBeUndefined()
      expect(attestations.get('p', 'j2')).toBeUndefined()
    })

    it('keys a record by approver and jti', () => {
      expect(attestations.get('x', 'j2')).toBeUndefined()
      expect(attestations.get('p', 'j1')).toBeUndefined()
    })
  })
})
