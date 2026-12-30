import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { DEFAULT_AUTO_LOCK_TIME_MIN } from '@/constants'
import { BCState, initialState } from '@/store'
import { ProofRequestExpirationTime } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const MEDIATOR_A = 'https://mediator-a.example'
const MEDIATOR_B = 'https://mediator-b.example'

const renderWithPreferences = (preferences: Partial<BCState['preferences']> = {}) =>
  renderHook(() => usePreferences(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ preferences: { ...initialState.preferences, ...preferences } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('usePreferences', () => {
  describe('auto-lock time', () => {
    it('defaults when the user never chose one', () => {
      const { result } = renderWithPreferences({ autoLockTime: undefined })

      expect(result.current.autoLockTime).toBe(DEFAULT_AUTO_LOCK_TIME_MIN)
    })

    it('returns the new time after an update', async () => {
      const { result } = renderWithPreferences({ autoLockTime: 5 })

      await act(async () => result.current.updateAutoLockTime(15))

      expect(result.current.autoLockTime).toBe(15)
    })
  })

  describe('proof request expiry', () => {
    it('defaults to 48 hours when the user never chose one', () => {
      const { result } = renderWithPreferences({ proofRequestExpirationMs: undefined })

      expect(result.current.proofRequestExpirationMs).toBe(ProofRequestExpirationTime.FortyEightHours)
    })

    it('returns the new expiry after an update', async () => {
      const { result } = renderWithPreferences()

      await act(async () => result.current.updateProofRequestExpiration(ProofRequestExpirationTime.SevenDays))

      expect(result.current.proofRequestExpirationMs).toBe(ProofRequestExpirationTime.SevenDays)
    })
  })

  describe('mediators', () => {
    it('switches the selected mediator', async () => {
      const { result } = renderWithPreferences({
        selectedMediator: MEDIATOR_A,
        availableMediators: [MEDIATOR_A, MEDIATOR_B],
      })

      await act(async () => result.current.setSelectedMediator(MEDIATOR_B))

      expect(result.current.selectedMediator).toBe(MEDIATOR_B)
    })

    it('adds a mediator to the list once', async () => {
      const { result } = renderWithPreferences({ selectedMediator: MEDIATOR_A, availableMediators: [MEDIATOR_A] })

      await act(async () => result.current.addAvailableMediator(MEDIATOR_B))
      await act(async () => result.current.addAvailableMediator(MEDIATOR_B))

      expect(result.current.availableMediators).toEqual([MEDIATOR_A, MEDIATOR_B])
    })

    it('removes a mediator that is not selected', async () => {
      const { result } = renderWithPreferences({
        selectedMediator: MEDIATOR_A,
        availableMediators: [MEDIATOR_A, MEDIATOR_B],
      })

      await act(async () => result.current.removeAvailableMediator(MEDIATOR_B))

      expect(result.current.availableMediators).toEqual([MEDIATOR_A])
    })

    it('keeps the selected mediator listed', async () => {
      const { result } = renderWithPreferences({
        selectedMediator: MEDIATOR_A,
        availableMediators: [MEDIATOR_A, MEDIATOR_B],
      })

      await act(async () => result.current.removeAvailableMediator(MEDIATOR_A))

      expect(result.current.availableMediators).toEqual([MEDIATOR_A, MEDIATOR_B])
    })
  })

  describe('wallet name', () => {
    it("labels the wallet 'BC Wallet' when it has no name", () => {
      const { result } = renderWithPreferences({ walletName: '' })

      expect(result.current.walletLabel).toBe('BC Wallet')
    })

    it('labels the wallet with its new name after an update', async () => {
      const { result } = renderWithPreferences({ walletName: '' })

      await act(async () => result.current.updateWalletName('Work wallet'))

      expect(result.current.walletLabel).toBe('Work wallet')
    })
  })

  describe('developer mode', () => {
    it('turns developer mode on and off', async () => {
      const { result } = renderWithPreferences({ developerModeEnabled: false })

      await act(async () => result.current.updateDeveloperMode(true))
      expect(result.current.developerModeEnabled).toBe(true)

      await act(async () => result.current.updateDeveloperMode(false))
      expect(result.current.developerModeEnabled).toBe(false)
    })
  })
})
