import { Buffer } from 'buffer'
import { Platform } from 'react-native'
import { getDeviceInfo, getRegistrationKey, KeyPublicInfo, NativeDeviceInfo } from 'react-native-bcsc-core'
import { createRegistrationBody, createRegistrationUpdateBody, RegistrationBodyParams } from './registration-body'

// The device_info headers each platform has always sent: {"alg":"none"} and {"alg":"none","typ":"JWT"}
const IOS_HEADER = 'eyJhbGciOiJub25lIn0'
const ANDROID_HEADER = 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0'

const iosDevice: NativeDeviceInfo = {
  systemName: 'iOS',
  systemVersion: '18.1',
  deviceName: 'Alex’s iPhone',
  deviceId: 'device-id',
  deviceModel: 'iPhone',
  appVersion: '4.3.0',
  appBuild: '1234',
  appSetId: 'vendor-id',
}

const androidDevice: NativeDeviceInfo = {
  ...iosDevice,
  systemName: 'Android',
  systemVersion: '15',
  deviceName: 'Shared Pixel',
  deviceModel: 'Pixel 9',
  appSetId: 'app-set-id',
}

// Each platform's encoding, passed through untouched: iOS standard base64 with the DER sign byte, Android base64url
const iosKey: KeyPublicInfo = {
  id: 'https://idsit.gov.bc.ca/device/0B7C3E2A-5F4D-4C1E-9A8B-7D6E5F4C3B2A/1',
  n: 'AMhT+/Zm9k3Q==',
  e: 'AQAB',
}
const androidKey: KeyPublicInfo = { id: 'rsa3', n: 'yFP-_2Zr9k3Q', e: 'AQAB' }

const params: RegistrationBodyParams = {
  tokens: { fcmDeviceToken: 'fcm-token', deviceToken: 'apns-token' },
  attestation: 'attestation',
}

const deviceClaims = (device: NativeDeviceInfo, deviceToken: string) => ({
  system_name: device.systemName,
  system_version: device.systemVersion,
  device_name: device.deviceName,
  device_id: device.deviceId,
  device_model: device.deviceModel,
  device_token: deviceToken,
  fcm_device_token: 'fcm-token',
  mobile_id_version: device.appVersion,
  mobile_id_build: device.appBuild,
  app_set_id: device.appSetId,
  has_other_accounts: false,
})

const decodeSegment = (segment: string) =>
  Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

/** The device_info JWT's three segments, with its claims decoded */
const deviceInfoJWT = (jwt: string) => {
  const [header, claims, signature] = jwt.split('.')
  return { header, claims: JSON.parse(decodeSegment(claims)), claimsSegment: claims, signature }
}

describe('registration body', () => {
  const originalOS = Platform.OS

  beforeEach(() => {
    jest.mocked(getDeviceInfo).mockResolvedValue(iosDevice)
    jest.mocked(getRegistrationKey).mockResolvedValue(iosKey)
  })

  afterEach(() => {
    Platform.OS = originalOS
  })

  describe('createRegistrationBody', () => {
    it('builds the body iOS has always sent', async () => {
      Platform.OS = 'ios'

      const body = await createRegistrationBody(params)

      expect(body).toEqual({
        client_name: 'Alex’s iPhone',
        redirect_uris: ['http://localhost:8080/'],
        grant_types: ['authorization_code'],
        token_endpoint_auth_method: 'private_key_jwt',
        jwks: { keys: [{ kty: 'RSA', e: 'AQAB', n: 'AMhT+/Zm9k3Q==', kid: iosKey.id, alg: 'RS512' }] },
        device_info: expect.any(String),
        application_type: 'native',
      })
      expect(deviceInfoJWT(body.device_info)).toMatchObject({
        header: IOS_HEADER,
        claims: { ...deviceClaims(iosDevice, 'apns-token'), attestation: 'attestation' },
        signature: '',
      })
    })

    it('builds the body Android has always sent, with typ in the device_info header', async () => {
      Platform.OS = 'android'
      jest.mocked(getDeviceInfo).mockResolvedValue(androidDevice)
      jest.mocked(getRegistrationKey).mockResolvedValue(androidKey)

      const body = await createRegistrationBody({
        ...params,
        tokens: { fcmDeviceToken: 'fcm-token', deviceToken: null },
      })

      expect(body.client_name).toBe('Shared Pixel')
      expect(body.jwks).toEqual({ keys: [{ kty: 'RSA', e: 'AQAB', n: 'yFP-_2Zr9k3Q', kid: 'rsa3', alg: 'RS512' }] })
      expect(deviceInfoJWT(body.device_info)).toMatchObject({
        header: ANDROID_HEADER,
        claims: { ...deviceClaims(androidDevice, ''), attestation: 'attestation' },
        signature: '',
      })
    })

    it.each([
      ['a nickname', 'My Wallet', 'My Wallet'],
      ['an empty nickname', '', 'Alex’s iPhone'],
      ['no nickname', undefined, 'Alex’s iPhone'],
    ])('names the client with %s, else the device name', async (_, nickname, clientName) => {
      const body = await createRegistrationBody({ ...params, nickname })

      expect(body.client_name).toBe(clientName)
      // The device claims keep the device's own name
      expect(deviceInfoJWT(body.device_info).claims.device_name).toBe('Alex’s iPhone')
    })

    it.each([
      ['null', null],
      ['empty', ''],
    ])('leaves attestation out of the claims when it is %s', async (_, attestation) => {
      const body = await createRegistrationBody({ ...params, attestation })

      expect(deviceInfoJWT(body.device_info).claims).toEqual(deviceClaims(iosDevice, 'apns-token'))
    })

    it('encodes the claims as unpadded base64url of their UTF-8 JSON', async () => {
      jest.mocked(getDeviceInfo).mockResolvedValue({ ...iosDevice, deviceName: 'Café ✓ 🚀 >?>' })

      const { claims, claimsSegment } = deviceInfoJWT((await createRegistrationBody(params)).device_info)

      expect(claimsSegment).toMatch(/^[A-Za-z0-9_-]+$/)
      expect(decodeSegment(claimsSegment)).toBe(JSON.stringify(claims))
      expect(claims.device_name).toBe('Café ✓ 🚀 >?>')
    })

    it('passes a native key rejection through', async () => {
      const nativeError = Object.assign(new Error('Keychain locked'), { code: 'E_120_KEYCHAIN_UNAVAILABLE_ERROR' })
      jest.mocked(getRegistrationKey).mockRejectedValue(nativeError)

      await expect(createRegistrationBody(params)).rejects.toBe(nativeError)
    })
  })

  describe('createRegistrationUpdateBody', () => {
    it('adds the client ID and scope to the registration body', async () => {
      const body = await createRegistrationUpdateBody('client-id', { ...params, nickname: 'My Wallet' })

      expect(body).toEqual({
        ...(await createRegistrationBody({ ...params, nickname: 'My Wallet' })),
        client_id: 'client-id',
        scope: 'openid profile email address offline_access',
      })
    })
  })
})
