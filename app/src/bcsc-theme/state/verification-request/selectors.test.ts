import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationRequestStatus } from '@/constants'
import { BCState, initialState } from '@/store'
import { selectVerificationRequest } from './selectors'

const stateWith = (bcscSecure: Partial<BCState['bcscSecure']>): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectVerificationRequest', () => {
  it('maps the state to the five request fields', () => {
    const request = selectVerificationRequest(
      stateWith({
        verificationRequestId: 'request-1',
        verificationRequestSha: 'sha-1',
        verificationRequestStatus: VerificationRequestStatus.CANCELLED,
        verificationRequestStatusMessage: 'Photo unclear',
        verificationOptions: [DeviceVerificationOption.SEND_VIDEO],
      })
    )

    expect(request).toEqual({
      verificationRequestId: 'request-1',
      verificationRequestSha: 'sha-1',
      verificationRequestStatus: VerificationRequestStatus.CANCELLED,
      verificationRequestStatusMessage: 'Photo unclear',
      verificationOptions: [DeviceVerificationOption.SEND_VIDEO],
    })
  })

  it('has no options when none are stored', () => {
    expect(selectVerificationRequest(stateWith({ verificationOptions: undefined })).verificationOptions).toEqual([])
  })

  it('returns the same empty options every time', () => {
    const state = stateWith({ verificationOptions: undefined })

    expect(selectVerificationRequest(state).verificationOptions).toBe(
      selectVerificationRequest(stateWith({ verificationOptions: undefined })).verificationOptions
    )
  })
})
