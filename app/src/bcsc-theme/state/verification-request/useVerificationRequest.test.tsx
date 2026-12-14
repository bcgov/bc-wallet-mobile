import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationRequestStatus } from '@/constants'
import { BCDispatchAction, BCSCSecureState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { useVerificationRequest } from './useVerificationRequest'

const renderWithRequest = (bcscSecure: Partial<BCSCSecureState> = {}) =>
  renderHook(
    () => ({
      request: useVerificationRequest(),
      dispatch: useStore<BCState>()[1],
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

describe('useVerificationRequest', () => {
  afterEach(() => {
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
    ])('%s shows the new values before the save settles', (_name, write, expectNewValues) => {
      jest.mocked(setAuthorizationRequest).mockReturnValue(new Promise(() => {}))
      const { result } = renderWithRequest()

      act(() => {
        void write(result.current.request)
      })

      expectNewValues(result.current.request)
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

    it('resolves and keeps the new values when the save fails', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValue(new Error('native failure'))
      const { result } = renderWithRequest()

      await act(async () => {
        await expect(result.current.request.updateVerificationRequest('request-b', 'sha-b')).resolves.toBeUndefined()
      })

      expect(result.current.request.verificationRequestId).toBe('request-b')
    })
  })

  describe('updateVerificationOptions', () => {
    it('returns the new options', async () => {
      const { result } = renderWithRequest()

      await act(async () => result.current.request.updateVerificationOptions([DeviceVerificationOption.SELF]))

      expect(result.current.request.verificationOptions).toEqual([DeviceVerificationOption.SELF])
    })

    it('rejects and keeps the new options when the save fails', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValue(new Error('native failure'))
      const { result } = renderWithRequest()

      await act(async () => {
        await expect(
          result.current.request.updateVerificationOptions([DeviceVerificationOption.SELF])
        ).rejects.toBeDefined()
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
})
