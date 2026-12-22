import { HttpException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import type { Request } from 'express'
import { UnsecuredJWT } from 'jose'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import {
  DeviceCodeRecord,
  DeviceCodeStatus,
  DeviceCodeStore,
  InMemoryDeviceCodeStore,
} from '../../../common/store/device-code.store.js'
import { CardStatus, CardType, IdentityStore } from '../../../common/store/identity.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { AppConfig } from '../../../config/app-config.js'
import { AppConfigModule } from '../../../config/app-config.module.js'
import { DeviceRegistrationsModule } from '../../device-registrations/device-registrations.module.js'
import type { DeviceAuthorizationResponse } from '../dto/device-authorization-response.dto.js'
import { DeviceAuthorizationService } from './device-authorization.service.js'

// Expected process strings are the app's BCSCCardProcess (bcsc-core NativeBcscCore.ts).
const PHOTO = 'IDIM L3 Remote BCSC Photo Identity Verification'
const NON_PHOTO = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const SHAGGY = { card_serial_number: 'C42606379', birth_date: '1998-11-14' }

// Records every save, since DeviceCodeStore cannot be listed.
class RecordingDeviceCodeStore extends InMemoryDeviceCodeStore {
  readonly saved: DeviceCodeRecord[] = []

  save(record: DeviceCodeRecord) {
    this.saved.push(record)
    super.save(record)
  }
}

const NON_BCSC = 'IDIM L3 Remote Non-BCSC Identity Verification'
// The hint is never verified, so it is unsigned here.
const HINT_CLAIMS = {
  iss: 'client-a',
  sub: 'client-a',
  family_name: 'Jones',
  given_name: 'Fred',
  birthdate: '1968-09-18',
  address: {
    street_address: '2 Mystery Lane',
    postal_code: 'V8W 0A0',
    locality: 'Victoria',
    region: 'BC',
    country: 'CA',
  },
  gender: 'unknown',
}
const HINT = new UnsecuredJWT(HINT_CLAIMS).encode()

const REQ = { protocol: 'http', host: 'localhost:3000' } as unknown as Request
const EVIDENCE_URI = 'http://localhost:3000/evidence'

describe('DeviceAuthorizationService', () => {
  let service: DeviceAuthorizationService
  let identities: IdentityStore
  let deviceCodes: RecordingDeviceCodeStore
  let publicUrls: PublicUrlService
  const now = new Date('2026-01-01T00:00:00Z')

  const lookup = (fields: Record<string, unknown>, clientId = 'client-a') =>
    service.authorize(REQ, { response_type: 'device_code', client_id: clientId, scope: 'openid', ...fields }, now)

  const identified = (fields: Record<string, unknown>, clientId?: string): DeviceAuthorizationResponse => {
    const response = lookup(fields, clientId)
    if (!('process' in response)) throw new Error('expected an identified response')
    return response
  }

  const thrown = (fn: () => unknown): HttpException => {
    try {
      fn()
    } catch (error) {
      return error as HttpException
    }
    throw new Error('expected the lookup to throw')
  }

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, AppConfigModule, DeviceRegistrationsModule],
      providers: [DeviceAuthorizationService],
    })
      .overrideProvider(AppConfig)
      .useValue(AppConfig.fromEnv({}))
      .overrideProvider(DeviceCodeStore)
      .useClass(RecordingDeviceCodeStore)
      .compile()
    service = moduleRef.get(DeviceAuthorizationService)
    identities = moduleRef.get(IdentityStore)
    deviceCodes = moduleRef.get<RecordingDeviceCodeStore>(DeviceCodeStore)
    publicUrls = moduleRef.get(PublicUrlService)
  })

  const saveIdentity = (fields: Record<string, unknown>) =>
    identities.save({
      id: 'extra',
      cardType: CardType.Standalone,
      csn: 'C11111111',
      birthdate: '1990-01-01',
      givenName: 'Extra',
      familyName: 'Person',
      address: {
        streetAddress: '1 Fake Street',
        locality: 'Victoria',
        region: 'BC',
        postalCode: 'V8W 0A0',
        country: 'CA',
      },
      ...fields,
    })
  const EXTRA = { card_serial_number: 'C11111111', birth_date: '1990-01-01' }

  describe('a match', () => {
    it.each([
      ['Shaggy', 'C42606379', '1998-11-14', PHOTO],
      ['Velma', 'C82643367', '1995-12-17', PHOTO],
      ['Daphne', 'C26444539', '1980-09-22', NON_PHOTO],
      ['Scrappy', 'C30397560', '2020-01-01', PHOTO],
    ])('answers %s with the fields the app reads', (name, csn, dob, process) => {
      const res = identified({ card_serial_number: csn, birth_date: dob })
      expect(res.process).toBe(process)
      expect(res.user_code).toMatch(/^[A-HJ-NP-Z]{8}$/)
      expect(res.device_code).toEqual(expect.any(String))
      expect(res.expires_in).toBe(604800)
      expect(res).not.toHaveProperty('verified_email')
      expect(res.evidence_upload_uri).toBe(EVIDENCE_URI)
      expect(res).not.toHaveProperty('verification_uri_video')
      if (name === 'Shaggy') expect(res.video_service_hours).toBeDefined()
      else expect(res).not.toHaveProperty('video_service_hours')
    })

    it('matches a lowercase serial number', () => {
      expect(identified({ card_serial_number: 'c42606379', birth_date: '1998-11-14' }).process).toBe(PHOTO)
    })

    it('finds an identity added through the store', () => {
      saveIdentity({ cardType: CardType.NonPhoto })
      expect(identified(EXTRA).process).toBe(NON_PHOTO)
    })
  })

  describe('the pending registration', () => {
    it('is found by device code and user code, linked to the identity and client', () => {
      const res = lookup(SHAGGY, 'client-a')
      const record = deviceCodes.get(res.device_code)
      expect(deviceCodes.getByUserCode(res.user_code)).toBe(record)
      expect(record).toEqual({
        deviceCode: res.device_code,
        userCode: res.user_code,
        clientId: 'client-a',
        identityId: 'shaggy',
        status: DeviceCodeStatus.Pending,
        expiresAt: new Date(now.getTime() + 604_800_000),
      })
    })

    it('gives each lookup its own record', () => {
      const first = lookup(SHAGGY)
      const second = lookup(SHAGGY)
      expect(second.device_code).not.toBe(first.device_code)
      expect(second.user_code).not.toBe(first.user_code)
      expect(deviceCodes.saved).toHaveLength(2)
    })
  })

  describe('no match', () => {
    it.each([
      ['an unknown serial number', { card_serial_number: 'C00000000', birth_date: '1998-11-14' }],
      ['another persona birthdate', { card_serial_number: 'C42606379', birth_date: '1995-12-17' }],
      ['the N/A serial number', { card_serial_number: 'N/A', birth_date: '1968-09-18' }],
      ['a valid leap day that matches no one', { card_serial_number: 'C42606379', birth_date: '2000-02-29' }],
    ])('answers card_not_found for %s and saves nothing', (_name, fields) => {
      const error = thrown(() => lookup(fields))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
      expect(deviceCodes.saved).toEqual([])
    })

    it('answers card_not_found for a NA identity that has a serial number', () => {
      saveIdentity({ cardType: CardType.NA })
      expect(thrown(() => lookup(EXTRA)).getResponse()).toEqual({
        error: 'invalid_request',
        error_description: 'card_not_found',
      })
      expect(deviceCodes.saved).toEqual([])
    })
  })

  describe('invalid parameters', () => {
    it.each([
      ['a compact date', { ...SHAGGY, birth_date: '19981114' }],
      ['a slashed date', { ...SHAGGY, birth_date: '1998/11/14' }],
      ['an impossible calendar date', { ...SHAGGY, birth_date: '1998-02-30' }],
      ['a missing birth date', { card_serial_number: 'C42606379' }],
      ['a missing serial number', { birth_date: '1998-11-14' }],
      ['a missing client_id', { ...SHAGGY, client_id: undefined }],
    ])('rejects %s and saves nothing', (_name, fields) => {
      const error = thrown(() => lookup(fields))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'invalid_parameter' })
      expect(deviceCodes.saved).toEqual([])
    })
  })

  describe('verification_options', () => {
    it('returns the persona data, defaulting to back_check counter', () => {
      expect(lookup(SHAGGY).verification_options).toBe('video_call back_check counter')
      expect(lookup({ card_serial_number: 'C82643367', birth_date: '1995-12-17' }).verification_options).toBe(
        'back_check counter'
      )
      expect(lookup({ card_serial_number: 'C30397560', birth_date: '2020-01-01' }).verification_options).toBe('counter')
      saveIdentity({})
      expect(lookup(EXTRA).verification_options).toBe('back_check counter')
    })
  })

  describe('video_call fields', () => {
    it('sends the hours when video_call is offered, whatever its position', () => {
      saveIdentity({ verificationOptions: 'counter video_call' })
      expect(identified(EXTRA).video_service_hours?.time_zone).toBe('America/Vancouver')
    })

    it.each([
      ['no options (the default)', undefined],
      ['a near-miss token', 'video_call_later counter'],
      ['a token inside another word', 'no_video_call counter'],
    ])('sends the evidence URI but no hours for %s', (_name, verificationOptions) => {
      saveIdentity({ verificationOptions })
      const res = identified(EXTRA)
      expect(res.evidence_upload_uri).toBe(EVIDENCE_URI)
      expect(res).not.toHaveProperty('video_service_hours')
    })
  })

  describe('verified_email', () => {
    it.each([
      ['scooby.doo@example.test', 's********o@example.test'],
      ['  scooby.doo@example.test  ', 's********o@example.test'],
      ['abc@example.test', '****@example.test'],
    ])('masks %j as %s', (verifiedEmail, masked) => {
      saveIdentity({ verifiedEmail })
      expect(identified(EXTRA).verified_email).toBe(masked)
    })

    it.each(['', '   ', 'no-at-sign', 'abc@', 'a@b@c'])('omits %j', (verifiedEmail) => {
      saveIdentity({ verifiedEmail })
      expect(lookup(EXTRA)).not.toHaveProperty('verified_email')
    })

    describe('from a registration', () => {
      const confirm = (clientId: string, verifiedEmail: string, deviceCode: string, identityId = 'extra') =>
        deviceCodes.save({
          deviceCode,
          userCode: deviceCode,
          clientId,
          identityId,
          status: DeviceCodeStatus.Pending,
          verifiedEmail,
          expiresAt: new Date('2030-01-01T00:00:00Z'),
        })

      beforeEach(() => saveIdentity({}))

      it("masks the requesting client's confirmed address", () => {
        confirm('client-a', 'scooby.doo@example.test', 'a1')
        expect(identified(EXTRA, 'client-a').verified_email).toBe('s********o@example.test')
      })

      it("ignores another client's address and the same client's address for another identity", () => {
        confirm('client-b', 'scooby.doo@example.test', 'b1')
        confirm('client-a', 'shaggy@example.test', 'a1', 'shaggy')
        confirm('client-c', 'scooby.doo@example.test', 'c1')
        expect(identified(EXTRA, 'client-c').verified_email).toBe('s********o@example.test')
        expect(lookup(EXTRA, 'client-a')).not.toHaveProperty('verified_email')
      })

      it('uses the newest confirmed address and lets it beat a seeded one', () => {
        saveIdentity({ verifiedEmail: 'seeded.person@example.test' })
        confirm('client-a', 'scooby.doo@example.test', 'a1')
        confirm('client-a', 'velma.dink@example.test', 'a2')
        expect(identified(EXTRA, 'client-a').verified_email).toBe('v********k@example.test')
      })
    })
  })

  describe('the request form', () => {
    const SEEDED = 5
    const INVALID = { error: 'invalid_request', error_description: 'invalid_parameter' }

    it.each([
      ['a hint and a card serial number', { ...SHAGGY, id_token_hint: HINT }],
      ['a hint and a birth date', { birth_date: '1998-11-14', id_token_hint: HINT }],
      ['a hint and a serial number', { card_serial_number: 'C42606379', id_token_hint: HINT }],
      ['a hint that is not a JWT', { id_token_hint: 'x.y.z' }],
      ['a hint that is a JWE', { id_token_hint: 'a.b.c.d.e' }],
      ['a hint with a malformed header', { id_token_hint: `.${btoa(JSON.stringify(HINT_CLAIMS))}.` }],
      [
        'a hint with an impossible birthdate',
        { id_token_hint: new UnsecuredJWT({ birthdate: '1968-02-30' }).encode() },
      ],
      ['a hint with no birthdate', { id_token_hint: new UnsecuredJWT({ family_name: 'Jones' }).encode() }],
      ['a card serial number alone', { card_serial_number: 'C42606379' }],
    ])('answers 400 invalid_parameter for %s and writes nothing', (_name, fields) => {
      const error = thrown(() => lookup(fields))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual(INVALID)
      expect(deviceCodes.saved).toEqual([])
      expect(identities.list()).toHaveLength(SEEDED)
    })

    it.each([
      ['nothing', {}],
      ['an empty hint', { id_token_hint: '' }],
      ['an empty hint and empty card fields', { id_token_hint: '', card_serial_number: '', birth_date: '' }],
    ])('answers the transfer form for %s with one pending record and no identity', (_name, fields) => {
      const res = lookup(fields)
      expect(Object.keys(res).sort()).toEqual(['device_code', 'expires_in', 'user_code', 'verification_options'])
      expect(res).toMatchObject({ expires_in: 604800, verification_options: 'self' })
      expect(res.user_code).toMatch(/^[A-HJ-NP-Z]{8}$/)
      expect(deviceCodes.saved).toEqual([
        {
          deviceCode: res.device_code,
          userCode: res.user_code,
          clientId: 'client-a',
          identityId: undefined,
          status: DeviceCodeStatus.Pending,
          expiresAt: new Date(now.getTime() + 604_800_000),
        },
      ])
      expect(identities.list()).toHaveLength(SEEDED)
    })

    it('treats an empty hint as absent and looks the card up', () => {
      expect(identified({ ...SHAGGY, id_token_hint: '' }).process).toBe(PHOTO)
    })

    it('answers a hint with no card field with the non-BCSC process and the card form body', () => {
      const res = identified({ id_token_hint: HINT })
      expect(res.process).toBe(NON_BCSC)
      expect(res.verification_options).toBe('back_check counter')
      expect(res.user_code).toMatch(/^[A-HJ-NP-Z]{8}$/)
      expect(res.expires_in).toBe(604800)
      expect(res.evidence_upload_uri).toBe(EVIDENCE_URI)
      expect(res).not.toHaveProperty('verified_email')
      expect(res).not.toHaveProperty('video_service_hours')
    })

    it('links a new NA identity built from the claims to the client', () => {
      const res = lookup({ id_token_hint: HINT }, 'client-a')
      const record = deviceCodes.get(res.device_code)
      expect(record).toMatchObject({ clientId: 'client-a', status: DeviceCodeStatus.Pending })
      const identity = identities.get(record?.identityId ?? '')
      expect(identity).toMatchObject({
        cardType: CardType.NA,
        familyName: 'Jones',
        givenName: 'Fred',
        birthdate: '1968-09-18',
        gender: 'U',
      })
      expect(identities.list()).toHaveLength(SEEDED + 1)
    })

    it('never reads the seeded Fred, and gives each call its own identity', () => {
      const first = lookup({ id_token_hint: HINT })
      const second = lookup({ id_token_hint: HINT })
      const ids = [first, second].map((res) => deviceCodes.get(res.device_code)?.identityId)
      expect(ids[0]).not.toBe(ids[1])
      expect(ids).not.toContain('fred')
      expect(deviceCodes.saved).toHaveLength(2)
    })

    it('creates an identity with no serial number, so no card lookup can reach it', () => {
      const res = lookup({ id_token_hint: HINT })
      const created = identities.get(deviceCodes.get(res.device_code)?.identityId ?? '')
      expect(created).toMatchObject({ cardType: CardType.NA, birthdate: '1968-09-18' })
      expect(created).not.toHaveProperty('csn')
      for (const csn of ['C42606379', 'C82643367', 'C26444539', 'C30397560']) {
        const error = thrown(() => lookup({ card_serial_number: csn, birth_date: '1968-09-18' }))
        expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
      }
    })
  })

  describe('authorizeBarcodes', () => {
    const scan = (serial: string, birthdate: string, clientId = 'client-a') =>
      service.authorizeBarcodes(
        REQ,
        clientId,
        {
          barcodes: [
            { type: 'PDF_417', birthdate },
            { type: 'CODE_128', value: serial },
          ],
        },
        now
      )

    it('registers the matched card for the path client', () => {
      const res = scan('c42606379', '1998-11-14', 'client-b')
      expect(res.process).toBe(PHOTO)
      expect(deviceCodes.get(res.device_code)).toMatchObject({ clientId: 'client-b', identityId: 'shaggy' })
    })

    it.each([
      ['no card', 'C00000000', '1998-11-14'],
      ['another birthdate', 'C42606379', '1995-12-17'],
    ])('answers card_not_found for %s and saves nothing', (_name, serial, birthdate) => {
      const error = thrown(() => scan(serial, birthdate))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
      expect(deviceCodes.saved).toEqual([])
    })

    it('answers a suspended card card_inactive and saves nothing', () => {
      saveIdentity({ card: { status: CardStatus.Suspended } })
      expect(thrown(() => scan('C11111111', '1990-01-01')).getResponse()).toEqual({
        error: 'invalid_request',
        error_description: 'card_inactive',
      })
      expect(deviceCodes.saved).toEqual([])
    })
  })

  describe('a write that cannot complete', () => {
    it.each([
      ['a card lookup', SHAGGY],
      ['a non-BCSC hint', { id_token_hint: HINT }],
    ])('leaves both stores as they were when the response cannot be built for %s', (_name, fields) => {
      vi.spyOn(publicUrls, 'urlFor').mockImplementation(() => {
        throw new Error('no host')
      })
      expect(() => lookup(fields)).toThrow('no host')
      expect(deviceCodes.saved).toEqual([])
      expect(identities.list()).toHaveLength(5)
    })
  })

  describe('check order', () => {
    it('rejects a missing client_id before reading the hint', () => {
      const error = thrown(() => lookup({ id_token_hint: HINT, client_id: undefined }))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'invalid_parameter' })
      expect(deviceCodes.saved).toEqual([])
      expect(identities.list()).toHaveLength(5)
    })

    it('rejects a missing client_id before the transfer form', () => {
      const error = thrown(() => lookup({ client_id: undefined }))
      expect(error.getStatus()).toBe(400)
      expect(deviceCodes.saved).toEqual([])
    })

    it('rejects an impossible date before looking up the card', () => {
      const getByCsn = vi.spyOn(identities, 'getByCsn')
      const error = thrown(() => lookup({ card_serial_number: 'C00000000', birth_date: '1998-02-30' }))
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'invalid_parameter' })
      expect(getByCsn).not.toHaveBeenCalled()
      expect(deviceCodes.saved).toEqual([])
    })
  })

  describe('the card status', () => {
    const answer = (status: CardStatus | undefined, fields: Record<string, unknown> = EXTRA) => {
      saveIdentity({ card: { status } })
      return thrown(() => lookup(fields))
    }

    it.each([
      [CardStatus.Suspended, 'card_inactive'],
      [CardStatus.Deactivated, 'card_cancelled'],
    ])('answers a %s card invalid_request / %s and saves nothing', (status, description) => {
      const error = answer(status)
      expect(error.getStatus()).toBe(400)
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: description })
      expect(deviceCodes.saved).toEqual([])
    })

    it.each([undefined, CardStatus.Activated])('serves a card whose status is %s', (status) => {
      saveIdentity({ card: { status } })
      expect(lookup(EXTRA).user_code).toMatch(/^[A-HJ-NP-Z]{8}$/)
    })

    it('checks the birthdate first: a wrong one is still card_not_found', () => {
      const error = answer(CardStatus.Deactivated, { ...EXTRA, birth_date: '1991-01-01' })
      expect(error.getResponse()).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
    })
  })
})
