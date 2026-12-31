import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCDispatchAction, BCSCSecureState, BCState, CredentialMetadata, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BCSCCardType, getAccount, setCredential } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { useBCSCCredential } from './useBCSCCredential'

const savedMetadata: CredentialMetadata = {
  fullName: 'Test User',
  bcscEvent: 'Authorization',
  bcscReason: 'Approved by Agent',
  deviceCount: 1,
  deviceLimit: 5,
  cardType: 'BC Services Card Photo',
  lastUpdated: 1_700_000_000,
}

const newerMetadata: CredentialMetadata = { ...savedMetadata, bcscEvent: 'Renewal', lastUpdated: 1_800_000_000 }

interface Seed {
  credentialMetadata?: CredentialMetadata
  secure?: Partial<BCSCSecureState>
}

const renderWithCredential = ({ credentialMetadata, secure = {} }: Seed = {}) =>
  renderHook(
    () => {
      const [store, dispatch] = useStore<BCState>()
      return { credential: useBCSCCredential(), store, dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext
          initialStateOverride={{
            bcsc: { ...initialState.bcsc, credentialMetadata },
            bcscSecure: { ...initialState.bcscSecure, ...secure },
          }}
        >
          {children}
        </BasicAppContext>
      ),
    }
  )

const registeredAccount = { id: 'account-1', issuer: 'https://idsit.gov.bc.ca/device/', clientID: 'client-1' }

describe('useBCSCCredential', () => {
  beforeEach(() => {
    jest.mocked(getAccount).mockResolvedValue(registeredAccount as any)
    jest.mocked(setCredential).mockResolvedValue(undefined as any)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  describe('reads', () => {
    it('returns the saved account details and the facts about the record', () => {
      const { result } = renderWithCredential({
        credentialMetadata: savedMetadata,
        secure: { hasCredentialRecord: true, credentialDeactivated: true },
      })

      expect(result.current.credential).toEqual(
        expect.objectContaining({
          credentialMetadata: savedMetadata,
          hasCredentialRecord: true,
          credentialDeactivated: true,
        })
      )
    })

    it('keeps the same object after an unrelated store write', () => {
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata })
      const before = result.current.credential

      act(() => {
        result.current.dispatch({ type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS, payload: ['a@example.com'] })
      })

      expect(result.current.credential).toBe(before)
    })
  })

  describe('saveCredentialRecord', () => {
    it('records an active credential, ends the verify flow and clears the old account details', async () => {
      const { result } = renderWithCredential({
        credentialMetadata: savedMetadata,
        secure: { credentialDeactivated: true, inVerifyFlow: true },
      })

      await act(async () => result.current.credential.saveCredentialRecord())

      expect(result.current.credential.hasCredentialRecord).toBe(true)
      expect(result.current.credential.credentialDeactivated).toBe(false)
      expect(result.current.credential.credentialMetadata).toBeUndefined()
      // The verify flow isn't this hook's data, so it is read from the store
      expect(result.current.store.bcscSecure.inVerifyFlow).toBe(false)
    })

    // Pins the native record the next unlock reads; goes when the record moves out of native storage (#5309)
    it('writes an active record for the registered account, typed from the card process the user went through', async () => {
      const { result } = renderWithCredential({ secure: { cardProcess: CardProcess.BCSCNonPhoto } })

      await act(async () => result.current.credential.saveCredentialRecord())

      expect(setCredential).toHaveBeenCalledTimes(1)
      expect(setCredential).toHaveBeenCalledWith(
        expect.objectContaining({
          issuer: registeredAccount.issuer,
          subject: registeredAccount.clientID,
          bcscEvent: 'Authorization',
          cardType: BCSCCardType.NonPhotoCard,
        })
      )
    })

    it('rejects and changes nothing when the native write fails', async () => {
      jest.mocked(setCredential).mockRejectedValueOnce(new Error('write failed'))
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata, secure: { inVerifyFlow: true } })

      await act(async () => {
        await expect(result.current.credential.saveCredentialRecord()).rejects.toThrow('write failed')
      })

      expect(result.current.credential.hasCredentialRecord).toBe(false)
      expect(result.current.credential.credentialMetadata).toEqual(savedMetadata)
      expect(result.current.store.bcscSecure.inVerifyFlow).toBe(true)
    })

    it('rejects and changes nothing when there is no account', async () => {
      jest.mocked(getAccount).mockResolvedValueOnce(null as any)
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata, secure: { inVerifyFlow: true } })

      await act(async () => {
        await expect(result.current.credential.saveCredentialRecord()).rejects.toThrow('no account found')
      })

      expect(setCredential).not.toHaveBeenCalled()
      expect(result.current.credential.hasCredentialRecord).toBe(false)
      expect(result.current.credential.credentialMetadata).toEqual(savedMetadata)
      expect(result.current.store.bcscSecure.inVerifyFlow).toBe(true)
    })

    it('rejects and changes nothing when the account has no registration', async () => {
      jest.mocked(getAccount).mockResolvedValueOnce({ id: 'account-1', issuer: registeredAccount.issuer } as any)
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata, secure: { inVerifyFlow: true } })

      await act(async () => {
        await expect(result.current.credential.saveCredentialRecord()).rejects.toThrow(
          'the account has no registration'
        )
      })

      expect(setCredential).not.toHaveBeenCalled()
      expect(result.current.credential.hasCredentialRecord).toBe(false)
      expect(result.current.credential.credentialMetadata).toEqual(savedMetadata)
      expect(result.current.store.bcscSecure.inVerifyFlow).toBe(true)
    })
  })

  describe('replaceCredentialMetadataIfUnchanged', () => {
    it('saves the new account details while the saved ones are still the ones read', () => {
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata })

      act(() => result.current.credential.replaceCredentialMetadataIfUnchanged(savedMetadata, newerMetadata))

      expect(result.current.credential.credentialMetadata).toEqual(newerMetadata)
    })

    it('saves the first account details when none were saved', () => {
      const { result } = renderWithCredential()

      act(() => result.current.credential.replaceCredentialMetadataIfUnchanged(undefined, newerMetadata))

      expect(result.current.credential.credentialMetadata).toEqual(newerMetadata)
    })

    it('keeps newer account details saved since the caller read them', () => {
      const { result } = renderWithCredential({ credentialMetadata: newerMetadata })

      act(() =>
        result.current.credential.replaceCredentialMetadataIfUnchanged(savedMetadata, {
          ...savedMetadata,
          bcscEvent: 'Replace',
        })
      )

      expect(result.current.credential.credentialMetadata).toEqual(newerMetadata)
    })

    it('does not bring back account details cleared since the caller read them', () => {
      const { result } = renderWithCredential({ credentialMetadata: savedMetadata })

      act(() => result.current.credential.clearCredentialMetadata())
      act(() => result.current.credential.replaceCredentialMetadataIfUnchanged(savedMetadata, newerMetadata))

      expect(result.current.credential.credentialMetadata).toBeUndefined()
    })
  })

  describe('clearCredentialMetadata', () => {
    it('removes the saved account details and leaves the record alone', () => {
      const { result } = renderWithCredential({
        credentialMetadata: savedMetadata,
        secure: { hasCredentialRecord: true },
      })

      act(() => result.current.credential.clearCredentialMetadata())

      expect(result.current.credential.credentialMetadata).toBeUndefined()
      expect(result.current.credential.hasCredentialRecord).toBe(true)
    })
  })
})
