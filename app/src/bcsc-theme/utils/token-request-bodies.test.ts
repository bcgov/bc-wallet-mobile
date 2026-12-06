import { AppEventCode } from '@/events/appEventCode'
import { Platform } from 'react-native'
import { getDeviceInfo, NativeDeviceInfo, signJWT } from 'react-native-bcsc-core'
import { v4 as uuidv4 } from 'uuid'
import { createDeviceCodeRequestBody, createRefreshTokenRequestBody } from './token-request-bodies'

// Real UUIDs unless a test pins one
jest.mock('uuid', () => ({ v4: jest.fn(jest.requireActual('uuid').v4) }))

const issuer = 'https://idsit.gov.bc.ca/device/'
// Date.now() at 1764590123.999s: iat truncates to whole seconds
const now = 1764590123999
const androidJwtId = '0b7c3e2a-5f4d-4c1e-9a8b-7d6e5f4c3b2a'
const vendorId = 'E621E1F8-C36C-495A-93FC-0C247A3E6E5F'

const refresh = { issuer, clientId: 'client-id', refreshToken: 'refresh-token' }
const deviceCode = { issuer, clientId: 'client-id', deviceCode: 'device-code', confirmationCode: 'ABCDEF' }

const refreshBody =
  'grant_type=refresh_token&client_id=client-id&client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer&client_assertion=signed-jwt&refresh_token=refresh-token'
const deviceCodeBody =
  'grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=device-code&code=ABCDEF&client_id=client-id&client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer&client_assertion=signed-jwt'

const signedClaims = (call = 0) => JSON.parse(jest.mocked(signJWT).mock.calls[call][0])

describe('token request bodies', () => {
  let nowSpy: jest.SpyInstance

  beforeEach(() => {
    jest.mocked(getDeviceInfo).mockResolvedValue({ appSetId: vendorId } as NativeDeviceInfo)
    jest.mocked(signJWT).mockResolvedValue('signed-jwt')
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now)
  })

  afterEach(() => {
    nowSpy.mockRestore()
    jest.mocked(uuidv4).mockClear()
    jest.mocked(getDeviceInfo).mockClear()
  })

  describe.each(['android', 'ios'])('on %s', (os) => {
    // The jti is the one claim that differs by platform
    const jwtId = os === 'ios' ? vendorId : androidJwtId

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', os as typeof Platform.OS)
      jest.mocked(uuidv4).mockReturnValue(androidJwtId as never)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    describe('createRefreshTokenRequestBody', () => {
      it('builds the form body with the signed assertion in the fixed order', async () => {
        await expect(createRefreshTokenRequestBody(refresh)).resolves.toBe(refreshBody)
      })

      it('signs the client assertion claims', async () => {
        await createRefreshTokenRequestBody(refresh)

        expect(signJWT).toHaveBeenCalledTimes(1)
        expect(signedClaims()).toEqual({
          aud: issuer,
          iss: 'client-id',
          sub: 'client-id',
          iat: 1764590123,
          exp: 1764593723,
          jti: jwtId,
        })
      })
    })

    describe('createDeviceCodeRequestBody', () => {
      it('builds the form body with the signed assertion in the fixed order', async () => {
        await expect(createDeviceCodeRequestBody(deviceCode)).resolves.toBe(deviceCodeBody)
      })

      it('signs the client assertion claims with the confirmation code', async () => {
        await createDeviceCodeRequestBody(deviceCode)

        expect(signJWT).toHaveBeenCalledTimes(1)
        expect(signedClaims()).toEqual({
          aud: issuer,
          iss: 'client-id',
          sub: 'client-id',
          iat: 1764590123,
          exp: 1764593723,
          jti: jwtId,
          code: 'ABCDEF',
        })
      })
    })

    it('sends form-sensitive values as written and keeps their case in the claims', async () => {
      const params = {
        issuer,
        clientId: 'Client-ID',
        deviceCode: 'dev+code%2F=',
        confirmationCode: 'aB+c%d=',
      }

      await expect(createDeviceCodeRequestBody(params)).resolves.toBe(
        'grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=dev+code%2F=&code=aB+c%d=&client_id=Client-ID&client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer&client_assertion=signed-jwt'
      )
      expect(signedClaims()).toMatchObject({ iss: 'Client-ID', sub: 'Client-ID', code: 'aB+c%d=' })

      await expect(
        createRefreshTokenRequestBody({ issuer, clientId: 'Client-ID', refreshToken: 'r+t%2F=' })
      ).resolves.toBe(
        'grant_type=refresh_token&client_id=Client-ID&client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer&client_assertion=signed-jwt&refresh_token=r+t%2F='
      )
      expect(signedClaims(1)).toMatchObject({ iss: 'Client-ID', sub: 'Client-ID' })
    })

    it.each([
      ['refresh issuer', () => createRefreshTokenRequestBody({ ...refresh, issuer: '' })],
      ['refresh client ID', () => createRefreshTokenRequestBody({ ...refresh, clientId: '' })],
      ['refresh token', () => createRefreshTokenRequestBody({ ...refresh, refreshToken: '' })],
      ['device code issuer', () => createDeviceCodeRequestBody({ ...deviceCode, issuer: '' })],
      ['device code client ID', () => createDeviceCodeRequestBody({ ...deviceCode, clientId: '' })],
      ['device code', () => createDeviceCodeRequestBody({ ...deviceCode, deviceCode: '' })],
      ['confirmation code', () => createDeviceCodeRequestBody({ ...deviceCode, confirmationCode: '' })],
    ])('rejects an empty %s without signing', async (_name, build) => {
      await expect(build()).rejects.toThrow('required')

      expect(signJWT).not.toHaveBeenCalled()
    })

    it('passes a signing rejection to the caller unchanged', async () => {
      const failure = Object.assign(new Error('native failure'), { code: 'E_JWT_SIGN_FAILED' })
      jest.mocked(signJWT).mockRejectedValueOnce(failure)

      await expect(createRefreshTokenRequestBody(refresh)).rejects.toBe(failure)

      jest.mocked(signJWT).mockRejectedValueOnce(failure)

      await expect(createDeviceCodeRequestBody(deviceCode)).rejects.toBe(failure)
    })
  })

  describe('jti on Android', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android')
      jest.mocked(uuidv4).mockImplementation(jest.requireActual('uuid').v4)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('is a new lowercase v4 UUID on every call and never reads the device info', async () => {
      await createRefreshTokenRequestBody(refresh)
      await createRefreshTokenRequestBody(refresh)

      const [first, second] = [signedClaims(0).jti, signedClaims(1).jti]
      expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(second).not.toBe(first)
      expect(getDeviceInfo).not.toHaveBeenCalled()
    })
  })

  describe('jti on iOS', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios')
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('is the vendor ID with its case unchanged, the same on every call, and no UUID is generated', async () => {
      await createRefreshTokenRequestBody(refresh)
      await createDeviceCodeRequestBody(deviceCode)

      expect(signedClaims(0).jti).toBe(vendorId)
      expect(signedClaims(1).jti).toBe(vendorId)
      expect(uuidv4).not.toHaveBeenCalled()
    })

    it.each([
      ['refresh', () => createRefreshTokenRequestBody(refresh)],
      ['device code', () => createDeviceCodeRequestBody(deviceCode)],
    ])('rejects the %s body without signing when the device has no vendor ID', async (_name, build) => {
      jest.mocked(getDeviceInfo).mockResolvedValue({ appSetId: '' } as NativeDeviceInfo)

      await expect(build()).rejects.toMatchObject({
        appEvent: AppEventCode.UUID_NOT_FOUND,
        cause: { code: 'E_UUID_NOT_FOUND' },
      })
      expect(signJWT).not.toHaveBeenCalled()
    })
  })
})
