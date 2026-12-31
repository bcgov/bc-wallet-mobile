import { BCState, CredentialMetadata, initialState } from '@/store'
import { selectBCSCCredential } from './selectors'

const savedMetadata: CredentialMetadata = {
  fullName: 'Test User',
  bcscEvent: 'Authorization',
  bcscReason: 'Approved by Agent',
  deviceCount: 1,
  deviceLimit: 5,
  cardType: 'BC Services Card Photo',
  lastUpdated: 1_700_000_000,
}

const stateWith = (
  credentialMetadata: CredentialMetadata | undefined,
  bcscSecure: Partial<BCState['bcscSecure']> = {}
): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, credentialMetadata },
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectBCSCCredential', () => {
  it('maps the state to the three credential fields', () => {
    const credential = selectBCSCCredential(
      stateWith(savedMetadata, { hasCredentialRecord: true, credentialDeactivated: true })
    )

    expect(credential).toEqual({
      credentialMetadata: savedMetadata,
      hasCredentialRecord: true,
      credentialDeactivated: true,
    })
  })

  it('has no record and no account details on a device that never verified', () => {
    expect(selectBCSCCredential(stateWith(undefined))).toEqual({
      credentialMetadata: undefined,
      hasCredentialRecord: false,
      credentialDeactivated: false,
    })
  })
})
