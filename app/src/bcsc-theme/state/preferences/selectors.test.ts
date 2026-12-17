import { DEFAULT_AUTO_LOCK_TIME_MIN } from '@/constants'
import { BCState, initialState } from '@/store'
import { ProofRequestExpirationTime } from '@bifold/core'
import {
  DEFAULT_WALLET_LABEL,
  selectAutoLockTime,
  selectAvailableMediators,
  selectDeveloperModeEnabled,
  selectProofRequestExpirationMs,
  selectSelectedMediator,
  selectWalletLabel,
} from './selectors'

const stateWith = (preferences: Partial<BCState['preferences']>): BCState => ({
  ...initialState,
  preferences: { ...initialState.preferences, ...preferences },
})

describe('preferences selectors', () => {
  describe('selectAutoLockTime', () => {
    it('reads the chosen auto-lock time', () => {
      expect(selectAutoLockTime(stateWith({ autoLockTime: 15 }))).toBe(15)
    })

    it('keeps a choice of 0 minutes', () => {
      expect(selectAutoLockTime(stateWith({ autoLockTime: 0 }))).toBe(0)
    })

    it('falls back to the default when none is chosen', () => {
      expect(selectAutoLockTime(stateWith({ autoLockTime: undefined }))).toBe(DEFAULT_AUTO_LOCK_TIME_MIN)
    })
  })

  describe('selectProofRequestExpirationMs', () => {
    it('reads the chosen expiry', () => {
      const state = stateWith({ proofRequestExpirationMs: ProofRequestExpirationTime.SevenDays })

      expect(selectProofRequestExpirationMs(state)).toBe(ProofRequestExpirationTime.SevenDays)
    })

    it('keeps 0, which means requests never expire', () => {
      expect(selectProofRequestExpirationMs(stateWith({ proofRequestExpirationMs: 0 }))).toBe(0)
    })

    it('falls back to 48 hours when none is chosen', () => {
      const state = stateWith({ proofRequestExpirationMs: undefined })

      expect(selectProofRequestExpirationMs(state)).toBe(ProofRequestExpirationTime.FortyEightHours)
    })
  })

  describe('mediators', () => {
    it('reads the selected mediator and the list to choose from', () => {
      const state = stateWith({
        selectedMediator: 'https://a.example',
        availableMediators: ['https://a.example', 'https://b.example'],
      })

      expect(selectSelectedMediator(state)).toBe('https://a.example')
      expect(selectAvailableMediators(state)).toEqual(['https://a.example', 'https://b.example'])
    })
  })

  describe('selectWalletLabel', () => {
    it('reads the wallet name', () => {
      expect(selectWalletLabel(stateWith({ walletName: 'My wallet' }))).toBe('My wallet')
    })

    it('falls back to the default label when the name is empty', () => {
      expect(selectWalletLabel(stateWith({ walletName: '' }))).toBe(DEFAULT_WALLET_LABEL)
    })
  })

  describe('selectDeveloperModeEnabled', () => {
    it.each([true, false])('reads developer mode as %s', (developerModeEnabled) => {
      expect(selectDeveloperModeEnabled(stateWith({ developerModeEnabled }))).toBe(developerModeEnabled)
    })
  })
})
