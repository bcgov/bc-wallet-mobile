import type { Request } from 'express'
import { UnsecuredJWT } from 'jose'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { InMemoryDeviceCodeStore } from '../../../common/store/device-code.store.js'
import { InMemoryPairingCodeStore } from '../../../common/store/pairing-code.store.js'
import { InMemoryTokenStore } from '../../../common/store/token.store.js'
import { AppConfig } from '../../../config/app-config.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import type { ClientMetadata } from '../../client-metadata/dto/client-metadata.dto.js'
import { clientList } from '../../client-metadata/services/client-list.js'
import { newPairingCode, PAIRING_CODE_ALPHABET, PAIRING_CODE_LENGTH } from './pairing-code.js'
import type { ClientList } from './pairing-service-entry.js'
import { PairingService } from './pairing.service.js'

const ACCESS_TOKEN = 'access-token-a'
const ALPHA_REF = '00000000-0000-4000-8000-000000000002'

const requestWith = (authorization?: string): Request =>
  ({ protocol: 'http', host: 'localhost:3000', headers: { authorization } }) as unknown as Request

const assertionFor = (challenge: string, challengeSource?: string): { assertion: string } => ({
  assertion: new UnsecuredJWT({ challenge, challenge_source: challengeSource }).encode(),
})

describe('newPairingCode', () => {
  it('draws six characters from the user-friendly alphabet', () => {
    // Written out, so a change to the constant fails here.
    expect(PAIRING_CODE_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ')
    for (let i = 0; i < 50; i++) {
      const code = newPairingCode(() => false)
      expect(code).toHaveLength(PAIRING_CODE_LENGTH)
      expect([...code].every((char) => PAIRING_CODE_ALPHABET.includes(char))).toBe(true)
    }
  })

  it('redraws a code the store already holds', () => {
    const picks = [...Array<number>(PAIRING_CODE_LENGTH).fill(0), ...Array<number>(PAIRING_CODE_LENGTH).fill(1)]
    const pick = () => picks.shift() ?? 2
    expect(newPairingCode((code) => code === 'AAAAAA', pick)).toBe('BBBBBB')
    expect(picks).toHaveLength(0)
  })
})

describe('PairingService', () => {
  let codes: InMemoryPairingCodeStore
  let deviceCodes: InMemoryDeviceCodeStore
  let tokens: InMemoryTokenStore

  const serviceWith = (clients: ClientList = clientList) =>
    new PairingService(
      new PublicUrlService(AppConfig.fromEnv({})),
      codes,
      new BearerAuthService(tokens),
      deviceCodes,
      clients
    )

  const bearer = () => requestWith(`Bearer ${ACCESS_TOKEN}`)

  beforeEach(() => {
    codes = new InMemoryPairingCodeStore()
    deviceCodes = new InMemoryDeviceCodeStore()
    tokens = new InMemoryTokenStore()
    tokens.saveAccessToken({
      accessToken: ACCESS_TOKEN,
      clientId: 'client-a',
      identityId: 'velma',
      expiresAt: new Date(Date.now() + 3_600_000),
      grantExpiresAt: new Date(Date.now() + 3_600_000),
    })
  })

  it('issues a code for the client and resolves Sample Service Alpha with both optional URIs', () => {
    const issued = serviceWith().issue(bearer(), { client_id: 'client-a' })

    expect(issued.pairing_code).toMatch(new RegExp(`^[${PAIRING_CODE_ALPHABET}]{${PAIRING_CODE_LENGTH}}$`))
    expect(issued.client_name).toBe('Sample Service Alpha')
    expect(codes.get(issued.pairing_code)?.clientId).toBe('client-a')

    const body = serviceWith().login(bearer(), assertionFor(issued.pairing_code))
    expect(body).toMatchObject({
      client_ref_id: ALPHA_REF,
      client_name: 'Sample Service Alpha',
      initiate_login_uri: 'http://localhost:3000/login/initiate',
      policy_uri: 'https://alpha.example.test/privacy',
    })
  })

  it('builds usage_date from the injected clock, without a zone', () => {
    const { pairing_code } = serviceWith().issue(bearer(), { client_id: 'client-a' })
    const body = serviceWith().login(bearer(), assertionFor(pairing_code), new Date('2026-03-04T05:06:07.089Z'))
    expect(body.usage_date).toBe('2026-03-04T05:06:07.089')
  })

  describe('a client list that cannot serve the login', () => {
    const without = (omit: (client: ClientMetadata) => ClientMetadata | undefined): ClientList => {
      return (urlFor) => clientList(urlFor).flatMap((client) => omit(client) ?? [])
    }

    it('saves no code when the list has no Alpha', () => {
      const save = vi.spyOn(codes, 'save')
      const noAlpha = without((client) => (client.client_ref_id === ALPHA_REF ? undefined : client))
      expect(() => serviceWith(noAlpha).issue(bearer(), { client_id: 'client-a' })).toThrow(/no Sample Service Alpha/)
      expect(save).not.toHaveBeenCalled()
    })

    it('keeps the code when Alpha has no policy_uri, and answers it once the real list is back', () => {
      const { pairing_code } = serviceWith().issue(bearer(), { client_id: 'client-a' })
      const noPolicy = without(({ policy_uri: _dropped, ...client }) => client)

      expect(() => serviceWith(noPolicy).login(bearer(), assertionFor(pairing_code))).toThrow(
        /lacks initiate_login_uri or policy_uri/
      )
      expect(codes.get(pairing_code)).toBeDefined()
      expect(serviceWith().login(bearer(), assertionFor(pairing_code)).client_ref_id).toBe(ALPHA_REF)
    })
  })
})
