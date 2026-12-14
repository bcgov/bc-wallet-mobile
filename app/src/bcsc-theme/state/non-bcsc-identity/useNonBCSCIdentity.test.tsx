import { useNonBCSCIdentity } from '@/bcsc-theme/state/non-bcsc-identity/useNonBCSCIdentity'
import { BCSCSecureState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const name = { first: 'JANE', last: 'DOE', middle: 'ALEX' }
const address = {
  streetAddress: '123 Main St',
  streetAddress2: 'Unit 4',
  city: 'Victoria',
  province: 'BC' as const,
  postalCode: 'V8W 1A1',
  country: 'CA' as const,
}
const draft = { streetAddress: '9 Elm St', streetAddress2: '', city: '', province: null, postalCode: '' }

const renderWithIdentity = (identity: Partial<BCSCSecureState> = {}) =>
  renderHook(() => useNonBCSCIdentity(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...identity } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useNonBCSCIdentity', () => {
  it('returns the saved name, address and address form draft', () => {
    const { result } = renderWithIdentity({ userMetadata: { name, address }, residentialAddressDraft: draft })

    expect(result.current.userMetadata).toEqual({ name, address })
    expect(result.current.residentialAddressDraft).toEqual(draft)
  })

  it('returns no name, address or draft when none is saved', () => {
    const { result } = renderWithIdentity()

    expect(result.current.userMetadata).toBeUndefined()
    expect(result.current.residentialAddressDraft).toBeUndefined()
  })

  it('saves a new name and keeps the saved address', async () => {
    const { result } = renderWithIdentity({ userMetadata: { name: { first: 'OLD', last: 'NAME' }, address } })

    await act(async () => {
      await result.current.updateUserMetadata({ name })
    })

    expect(result.current.userMetadata).toEqual({ name, address })
  })

  it('saves a new address and keeps the saved name', async () => {
    const { result } = renderWithIdentity({
      userMetadata: { name, address: { ...address, streetAddress: '1 Old Rd' } },
    })

    await act(async () => {
      await result.current.updateUserMetadata({ address })
    })

    expect(result.current.userMetadata).toEqual({ name, address })
  })

  it('keeps both parts when two saves run before a re-render', async () => {
    const { result } = renderWithIdentity()

    await act(async () => {
      const { updateUserMetadata } = result.current
      await updateUserMetadata({ name })
      await updateUserMetadata({ address })
    })

    expect(result.current.userMetadata).toEqual({ name, address })
  })

  it('removes the saved address when a save gives it as undefined', async () => {
    const scannedName = { first: 'JOHN', last: 'ROE' }
    const { result } = renderWithIdentity({ userMetadata: { name, address } })

    await act(async () => {
      await result.current.updateUserMetadata({ name: scannedName, address: undefined })
    })

    expect(result.current.userMetadata?.name).toEqual(scannedName)
    expect(result.current.userMetadata?.address).toBeUndefined()
  })

  it('rejects a save that native storage cannot keep, after updating what callers read', async () => {
    jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithIdentity()

    await act(async () => {
      await expect(result.current.updateUserMetadata({ name })).rejects.toThrow()
    })

    expect(result.current.userMetadata).toEqual({ name })
  })

  it('clears the name and address at once and keeps the draft', () => {
    const { result } = renderWithIdentity({ userMetadata: { name, address }, residentialAddressDraft: draft })

    act(() => result.current.clearUserMetadata())

    expect(result.current.userMetadata).toBeUndefined()
    expect(result.current.residentialAddressDraft).toEqual(draft)
  })

  it('does not bring a cleared address back when a save follows in the same handler', async () => {
    const scannedName = { first: 'JOHN', last: 'ROE' }
    const { result } = renderWithIdentity({ userMetadata: { name, address } })

    await act(async () => {
      const { clearUserMetadata, updateUserMetadata } = result.current
      clearUserMetadata()
      await updateUserMetadata({ name: scannedName })
    })

    expect(result.current.userMetadata).toEqual({ name: scannedName })
  })

  it('keeps an address form draft at once while a name or address is saved', () => {
    const { result } = renderWithIdentity({ userMetadata: { name } })

    act(() => result.current.updateResidentialAddressDraft(draft))

    expect(result.current.residentialAddressDraft).toEqual(draft)
  })

  it('refuses an address form draft while no name or address is saved', () => {
    const { result } = renderWithIdentity()

    act(() => result.current.updateResidentialAddressDraft(draft))

    expect(result.current.residentialAddressDraft).toBeUndefined()
  })

  it('discards the draft when given none', () => {
    const { result } = renderWithIdentity({ userMetadata: { name }, residentialAddressDraft: draft })

    act(() => result.current.updateResidentialAddressDraft(undefined))

    expect(result.current.residentialAddressDraft).toBeUndefined()
  })
})
