import { ChallengeSource, encryptJWE, getDeviceInfo, NativeDeviceInfo, signJWT } from 'react-native-bcsc-core'
import uuid from 'react-native-uuid'
import { createPairingAssertion, createQuickLoginToken, PairingAssertionParams } from './device-assertions'

const issuer = 'https://idsit.gov.bc.ca/device/'
const jwk = { kty: 'RSA', e: 'AQAB', kid: 'server-key', alg: 'RS256', n: 'modulus' }
// Date.now() at 1764590123.999s: iat truncates to whole seconds
const now = 1764590123999

const device: NativeDeviceInfo = {
  systemName: 'Android',
  systemVersion: '15',
  deviceName: 'Shared Pixel',
  deviceId: 'device-id',
  deviceModel: 'Pixel 9',
  appVersion: '4.3.0',
  appBuild: '1234',
  appSetId: 'app-set-id',
}

const deviceClaims = {
  system_name: 'Android',
  system_version: '15',
  device_name: 'Shared Pixel',
  device_id: 'device-id',
  device_model: 'Pixel 9',
  device_token: '',
  fcm_device_token: 'fcm-token',
  mobile_id_version: '4.3.0',
  mobile_id_build: '1234',
  app_set_id: 'app-set-id',
  has_other_accounts: false,
}

const quickLogin = {
  accessToken: 'access-token',
  clientId: 'Client-ID',
  issuer,
  clientRefId: 'service-ref',
  jwk,
  tokens: { fcmDeviceToken: 'fcm-token', deviceToken: null },
}

const pairing: PairingAssertionParams = {
  code: '123456',
  issuer,
  clientId: 'Client-ID',
  challengeSource: ChallengeSource.RemotePairingCode,
  tokens: { fcmDeviceToken: 'fcm-token', deviceToken: 'apns-token' },
}

// The claims a call sent to signJWT, parsed from the JSON text
const signedClaims = (call = 0) => JSON.parse(jest.mocked(signJWT).mock.calls[call][0])

describe('device assertions', () => {
  let nowSpy: jest.SpyInstance

  beforeEach(() => {
    jest.mocked(getDeviceInfo).mockResolvedValue(device)
    jest.mocked(signJWT).mockResolvedValue('signed-jwt')
    jest.mocked(encryptJWE).mockResolvedValue('encrypted-jwt')
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now)
  })

  afterEach(() => {
    nowSpy.mockRestore()
  })

  describe('createQuickLoginToken', () => {
    it('signs the claims as JSON, then encrypts the signed token to the server key', async () => {
      await expect(createQuickLoginToken(quickLogin)).resolves.toBe('encrypted-jwt')

      expect(signJWT).toHaveBeenCalledTimes(1)
      expect(encryptJWE).toHaveBeenCalledWith('signed-jwt', jwk)
    })

    it('carries the device claims and the login claims, with the client ID lowercased', async () => {
      const jwtId = '0b7c3e2a-5f4d-4c1e-9a8b-7d6e5f4c3b2a'
      // v4 is overloaded, so the spy is typed by its number[] overload; the builder uses the string one
      const uuidSpy = jest.spyOn(uuid, 'v4').mockImplementationOnce((() => jwtId) as typeof uuid.v4)

      await createQuickLoginToken(quickLogin)

      uuidSpy.mockRestore()
      expect(signedClaims()).toEqual({
        ...deviceClaims,
        aud: issuer,
        iss: 'client-id',
        client_ref_id: 'service-ref',
        // HMAC-SHA256 of 'client-id' + jti keyed with 'access-token', computed independently with openssl
        nonce: 'KIvq1BViiJYP32eh9OhGJ2OSdzsDQPX+nGbUp4korxI=',
        iat: 1764590123,
        jti: jwtId,
      })
    })

    it('uses a new lowercase UUID as the JWT ID for every token', async () => {
      await createQuickLoginToken(quickLogin)
      await createQuickLoginToken(quickLogin)

      const first = signedClaims(0).jti
      expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(signedClaims(1).jti).not.toBe(first)
    })

    it.each([
      ['the access token', { accessToken: '' }],
      ['the client ID', { clientId: '' }],
      ['the issuer', { issuer: '' }],
      ['the client reference ID', { clientRefId: '' }],
      ['the FCM token', { tokens: { fcmDeviceToken: '', deviceToken: null } }],
    ])('rejects without signing when %s is empty', async (_, missing) => {
      await expect(createQuickLoginToken({ ...quickLogin, ...missing })).rejects.toThrow('Quick login needs')

      expect(signJWT).not.toHaveBeenCalled()
    })

    it('passes a signing rejection through without encrypting', async () => {
      const nativeError = Object.assign(new Error('No keys available'), { code: 'E_NO_KEYS_FOUND' })
      jest.mocked(signJWT).mockRejectedValue(nativeError)

      await expect(createQuickLoginToken(quickLogin)).rejects.toBe(nativeError)

      expect(encryptJWE).not.toHaveBeenCalled()
    })
  })

  describe('createPairingAssertion', () => {
    it('signs the device claims and the challenge, with the client ID as given', async () => {
      await expect(createPairingAssertion(pairing)).resolves.toBe('signed-jwt')

      expect(signedClaims()).toEqual({
        ...deviceClaims,
        device_token: 'apns-token',
        aud: issuer,
        iss: 'Client-ID',
        iat: 1764590123,
        challenge: '123456',
        challenge_source: 'remote_pairing_code',
        apns_token: 'apns-token',
      })
      expect(encryptJWE).not.toHaveBeenCalled()
    })

    it('sends empty APNS tokens when there is none', async () => {
      await createPairingAssertion({ ...pairing, tokens: { fcmDeviceToken: 'fcm-token', deviceToken: null } })

      expect(signedClaims()).toMatchObject({ apns_token: '', device_token: '' })
    })
  })
})
