import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationRequestStatus } from '@/constants'
import { AppEventCode } from '@/events/appEventCode'
import { BCDispatchAction, BCSCSecureState, BCState, initialState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { getAuthorizationRequest, NativeAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { useVerificationRequest } from './useVerificationRequest'

const renderWithRequest = (bcscSecure: Partial<BCSCSecureState> = {}) =>
  renderHook(
    () => ({
      request: useVerificationRequest(),
      dispatch: useStore<BCState>()[1],
      logger: useServices([TOKENS.UTIL_LOGGER])[0],
    }),
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...bcscSecure } }}>
          {children}
        </BasicAppContext>
      ),
    }
  )

const cancelledRequest = {
  verificationRequestId: 'request-a',
  verificationRequestSha: 'sha-a',
  verificationRequestStatus: VerificationRequestStatus.CANCELLED,
  verificationRequestStatusMessage: 'Photo unclear',
}

const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

describe('useVerificationRequest', () => {
  afterEach(() => {
    jest.mocked(getAuthorizationRequest).mockReset()
    jest.mocked(setAuthorizationRequest).mockReset().mockResolvedValue(true)
  })

  describe('while a save is pending', () => {
    it.each([
      [
        'updateVerificationRequest',
        (request: ReturnType<typeof useVerificationRequest>) => request.updateVerificationRequest('request-b', 'sha-b'),
        (request: ReturnType<typeof useVerificationRequest>) =>
          expect([request.verificationRequestId, request.verificationRequestSha]).toEqual(['request-b', 'sha-b']),
      ],
      [
        'updateVerificationOptions',
        (request: ReturnType<typeof useVerificationRequest>) =>
          request.updateVerificationOptions([DeviceVerificationOption.SELF]),
        (request: ReturnType<typeof useVerificationRequest>) =>
          expect(request.verificationOptions).toEqual([DeviceVerificationOption.SELF]),
      ],
    ])('%s shows the new values before the save settles', async (_name, write, expectNewValues) => {
      let releaseSave: (saved: boolean) => void = () => {}
      jest.mocked(setAuthorizationRequest).mockReturnValue(new Promise<boolean>((resolve) => (releaseSave = resolve)))
      const { result } = renderWithRequest()
      let settled = false

      let pending: Promise<void> = Promise.resolve()
      act(() => {
        pending = write(result.current.request).then(() => {
          settled = true
        })
      })

      expectNewValues(result.current.request)

      await act(async () => {})

      expect(settled).toBe(false)

      releaseSave(true)
      await act(async () => pending)

      expect(settled).toBe(true)
    })
  })

  describe('reads', () => {
    it('returns the stored request', () => {
      const { result } = renderWithRequest({
        ...cancelledRequest,
        verificationOptions: [DeviceVerificationOption.SEND_VIDEO, DeviceVerificationOption.IN_PERSON],
      })

      expect(result.current.request).toEqual(
        expect.objectContaining({
          ...cancelledRequest,
          verificationOptions: [DeviceVerificationOption.SEND_VIDEO, DeviceVerificationOption.IN_PERSON],
        })
      )
    })

    it('has no options when none are stored', () => {
      const { result } = renderWithRequest({ verificationOptions: undefined })

      expect(result.current.request.verificationOptions).toEqual([])
    })

    it('keeps the same object after an unrelated store write', () => {
      const { result } = renderWithRequest(cancelledRequest)
      const before = result.current.request

      act(() => {
        result.current.dispatch({ type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS, payload: ['a@example.com'] })
      })

      expect(result.current.request).toBe(before)
    })
  })

  describe('updateVerificationRequest', () => {
    it('returns the new ID and SHA', async () => {
      const { result } = renderWithRequest()

      await act(async () => result.current.request.updateVerificationRequest('request-b', 'sha-b'))

      expect(result.current.request.verificationRequestId).toBe('request-b')
      expect(result.current.request.verificationRequestSha).toBe('sha-b')
    })

    it('clears the previous status when the ID changes', async () => {
      const { result } = renderWithRequest(cancelledRequest)

      await act(async () => result.current.request.updateVerificationRequest('request-b', 'sha-b'))

      expect(result.current.request.verificationRequestStatus).toBeUndefined()
      expect(result.current.request.verificationRequestStatusMessage).toBeUndefined()
    })

    it('keeps the status when the ID is the same', async () => {
      const { result } = renderWithRequest(cancelledRequest)

      await act(async () => result.current.request.updateVerificationRequest('request-a', 'sha-b'))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.CANCELLED)
      expect(result.current.request.verificationRequestStatusMessage).toBe('Photo unclear')
    })

    it('clears the whole request when given no ID', async () => {
      const { result } = renderWithRequest(cancelledRequest)

      await act(async () => result.current.request.updateVerificationRequest(undefined, null))

      expect(result.current.request.verificationRequestId).toBeUndefined()
      expect(result.current.request.verificationRequestSha).toBeUndefined()
      expect(result.current.request.verificationRequestStatus).toBeUndefined()
      expect(result.current.request.verificationRequestStatusMessage).toBeUndefined()
    })

    it('resolves, keeps the new values and logs the failure once when the save fails', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValue(nativeError('E_SET_AUTH_REQUEST_ERROR'))
      const { result } = renderWithRequest()
      const warn = jest.spyOn(result.current.logger, 'warn').mockImplementation(() => {})
      const error = jest.spyOn(result.current.logger, 'error').mockImplementation(() => {})

      await act(async () => {
        await expect(result.current.request.updateVerificationRequest('request-b', 'sha-b')).resolves.toBeUndefined()
      })

      expect(result.current.request.verificationRequestId).toBe('request-b')
      expect(error).toHaveBeenCalledTimes(1)
      expect(warn).not.toHaveBeenCalled()
    })
  })

  describe('updateVerificationOptions', () => {
    it('returns the new options', async () => {
      const { result } = renderWithRequest()

      await act(async () => result.current.request.updateVerificationOptions([DeviceVerificationOption.SELF]))

      expect(result.current.request.verificationOptions).toEqual([DeviceVerificationOption.SELF])
    })

    it('rejects and keeps the new options when the save fails', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValue(nativeError('E_SET_AUTH_REQUEST_ERROR'))
      const { result } = renderWithRequest()

      await act(async () => {
        await expect(
          result.current.request.updateVerificationOptions([DeviceVerificationOption.SELF])
        ).rejects.toMatchObject({ appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED })
      })

      expect(result.current.request.verificationOptions).toEqual([DeviceVerificationOption.SELF])
    })
  })

  describe('recordVerificationRequestStatus', () => {
    it('records a cancelled status with its message', () => {
      const { result } = renderWithRequest({ verificationRequestStatus: VerificationRequestStatus.PENDING })

      act(() => result.current.request.recordVerificationRequestStatus(VerificationRequestStatus.CANCELLED, 'Reason'))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.CANCELLED)
      expect(result.current.request.verificationRequestStatusMessage).toBe('Reason')
    })

    it('discards the message of a status that is not cancelled', () => {
      const { result } = renderWithRequest()

      act(() => result.current.request.recordVerificationRequestStatus(VerificationRequestStatus.PENDING, 'Reason'))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.PENDING)
      expect(result.current.request.verificationRequestStatusMessage).toBeUndefined()
    })

    it('lets a decision replace a pending status', () => {
      const { result } = renderWithRequest({ verificationRequestStatus: VerificationRequestStatus.PENDING })

      act(() => result.current.request.recordVerificationRequestStatus(VerificationRequestStatus.VERIFIED))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.VERIFIED)
    })

    it('ignores a late pending status after a verified decision', () => {
      const { result } = renderWithRequest({ verificationRequestStatus: VerificationRequestStatus.VERIFIED })

      act(() => result.current.request.recordVerificationRequestStatus(VerificationRequestStatus.PENDING))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.VERIFIED)
    })

    it('ignores a late pending status after a cancelled decision and keeps its reason', () => {
      const { result } = renderWithRequest(cancelledRequest)

      act(() => result.current.request.recordVerificationRequestStatus(VerificationRequestStatus.PENDING, 'Other'))

      expect(result.current.request.verificationRequestStatus).toBe(VerificationRequestStatus.CANCELLED)
      expect(result.current.request.verificationRequestStatusMessage).toBe('Photo unclear')
    })
  })

  describe('clearVerificationRequestStatus', () => {
    it('clears the status and its message and keeps the ID', () => {
      const { result } = renderWithRequest(cancelledRequest)

      act(() => result.current.request.clearVerificationRequestStatus())

      expect(result.current.request.verificationRequestStatus).toBeUndefined()
      expect(result.current.request.verificationRequestStatusMessage).toBeUndefined()
      expect(result.current.request.verificationRequestId).toBe('request-a')
    })

    it('clears a status held without a request ID', () => {
      const { result } = renderWithRequest({
        verificationRequestId: undefined,
        verificationRequestStatus: VerificationRequestStatus.VERIFIED,
      })

      act(() => result.current.request.clearVerificationRequestStatus())

      expect(result.current.request.verificationRequestStatus).toBeUndefined()
    })
  })

  // Pins what hydration reads back on relaunch; deleted when the request moves out of native storage.
  describe('native save', () => {
    it('saves the ID as backCheckVerificationId and leaves the SHA out', async () => {
      jest
        .mocked(getAuthorizationRequest)
        .mockResolvedValue({ deviceCode: 'device-code' } as NativeAuthorizationRequest)
      const { result } = renderWithRequest()

      await act(async () => result.current.request.updateVerificationRequest('request-b', 'sha-b'))

      expect(setAuthorizationRequest).toHaveBeenCalledWith({
        deviceCode: 'device-code',
        backCheckVerificationId: 'request-b',
      })
    })

    it('removes the saved ID when the request is cleared', async () => {
      jest.mocked(getAuthorizationRequest).mockResolvedValue({
        deviceCode: 'device-code',
        backCheckVerificationId: 'request-a',
      } as NativeAuthorizationRequest)
      const { result } = renderWithRequest()

      await act(async () => result.current.request.updateVerificationRequest(undefined, null))

      expect(setAuthorizationRequest).toHaveBeenCalledTimes(1)
      const saved = jest.mocked(setAuthorizationRequest).mock.calls[0][0]
      expect(saved.backCheckVerificationId).toBeUndefined()
      expect(saved.deviceCode).toBe('device-code')
    })

    it('saves the options as one space-separated string', async () => {
      jest
        .mocked(getAuthorizationRequest)
        .mockResolvedValue({ deviceCode: 'device-code' } as NativeAuthorizationRequest)
      const { result } = renderWithRequest()

      await act(async () =>
        result.current.request.updateVerificationOptions([
          DeviceVerificationOption.SEND_VIDEO,
          DeviceVerificationOption.IN_PERSON,
        ])
      )

      expect(setAuthorizationRequest).toHaveBeenCalledWith({
        deviceCode: 'device-code',
        verificationOptions: 'back_check counter',
      })
    })
  })
})
