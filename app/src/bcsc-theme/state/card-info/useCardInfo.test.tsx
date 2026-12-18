import { BCDispatchAction, BCSCSecureState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { getAuthorizationRequest, NativeAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { CardProcess } from './card-process'
import { useCardInfo } from './useCardInfo'

const birthdate = new Date('1990-05-17T00:00:00Z')
const laterBirthdate = new Date('1985-01-02T00:00:00Z')

const renderWithCardInfo = (saved: Partial<BCSCSecureState> = {}) =>
  renderHook(() => useCardInfo(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...saved } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useCardInfo', () => {
  afterEach(() => {
    jest.mocked(getAuthorizationRequest).mockReset().mockResolvedValue(null)
    jest.mocked(setAuthorizationRequest).mockReset().mockResolvedValue(true)
  })

  it('returns the saved serial, birthdate and card process', () => {
    const { result } = renderWithCardInfo({ serial: 'S12345678', birthdate, cardProcess: CardProcess.BCSCPhoto })

    expect(result.current.serial).toBe('S12345678')
    expect(result.current.birthdate).toEqual(birthdate)
    expect(result.current.cardProcess).toBe(CardProcess.BCSCPhoto)
  })

  it('returns no card details when none are saved', () => {
    const { result } = renderWithCardInfo()

    expect(result.current.serial).toBeUndefined()
    expect(result.current.birthdate).toBeUndefined()
    expect(result.current.cardProcess).toBeUndefined()
  })

  describe('updateSerialAndBirthdate', () => {
    it('returns the new values once they are saved', async () => {
      const { result } = renderWithCardInfo()

      await act(async () => {
        await result.current.updateSerialAndBirthdate({ serial: 'S12345678', birthdate })
      })

      expect(result.current.serial).toBe('S12345678')
      expect(result.current.birthdate).toEqual(birthdate)
    })

    it('keeps the serial when only the birthdate is saved', async () => {
      const { result } = renderWithCardInfo({ serial: 'S12345678', birthdate })

      await act(async () => {
        await result.current.updateSerialAndBirthdate({ birthdate: laterBirthdate })
      })

      expect(result.current.serial).toBe('S12345678')
      expect(result.current.birthdate).toEqual(laterBirthdate)
    })

    it('shows the new value while the save is still pending', async () => {
      let finishSave: (saved: boolean) => void = () => undefined
      jest.mocked(setAuthorizationRequest).mockReturnValueOnce(new Promise((resolve) => (finishSave = resolve)))
      const { result } = renderWithCardInfo()

      let save: Promise<void> = Promise.resolve()
      act(() => {
        save = result.current.updateSerialAndBirthdate({ serial: 'S12345678' })
      })

      expect(result.current.serial).toBe('S12345678')

      await act(async () => {
        finishSave(true)
        await save
      })
    })

    it('rejects when storage rejects, and the hook then still returns the new value', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
      const { result } = renderWithCardInfo()

      await act(async () => {
        await expect(result.current.updateSerialAndBirthdate({ serial: 'S12345678' })).rejects.toThrow()
      })

      expect(result.current.serial).toBe('S12345678')
    })
  })

  describe('updateCardProcess', () => {
    it('returns the new process once it is saved', async () => {
      const { result } = renderWithCardInfo()

      await act(async () => {
        await result.current.updateCardProcess(CardProcess.NonBCSC)
      })

      expect(result.current.cardProcess).toBe(CardProcess.NonBCSC)
    })

    it('leaves no process when it is cleared with null', async () => {
      const { result } = renderWithCardInfo({ cardProcess: CardProcess.BCSCPhoto })

      await act(async () => {
        await result.current.updateCardProcess(null)
      })

      expect(result.current.cardProcess).toBeUndefined()
    })

    it('rejects when storage rejects, and the hook still returns the previous process', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
      const { result } = renderWithCardInfo({ cardProcess: CardProcess.BCSCPhoto })

      await act(async () => {
        await expect(result.current.updateCardProcess(CardProcess.NonBCSC)).rejects.toThrow()
      })

      expect(result.current.cardProcess).toBe(CardProcess.BCSCPhoto)
    })
  })

  describe('clearSerialAndBirthdate', () => {
    it.each([
      ['both are saved', { serial: 'S12345678', birthdate }],
      ['only a serial is saved', { serial: 'S12345678' }],
      ['only a birthdate is saved', { birthdate }],
    ])('leaves neither, and keeps the card process, when %s', async (_name, saved) => {
      const { result } = renderWithCardInfo({ ...saved, cardProcess: CardProcess.BCSCPhoto })

      await act(async () => {
        await result.current.clearSerialAndBirthdate()
      })

      expect(result.current.serial).toBeUndefined()
      expect(result.current.birthdate).toBeUndefined()
      expect(result.current.cardProcess).toBe(CardProcess.BCSCPhoto)
    })

    it('rejects and keeps both values when storage cannot save the clear', async () => {
      jest.mocked(getAuthorizationRequest).mockResolvedValue({
        csn: 'S12345678',
        birthdate: Math.floor(birthdate.getTime() / 1000),
      } as NativeAuthorizationRequest)
      jest.mocked(setAuthorizationRequest).mockRejectedValue(new Error('storage unavailable'))
      const { result } = renderWithCardInfo({ serial: 'S12345678', birthdate })

      await act(async () => {
        await expect(result.current.clearSerialAndBirthdate()).rejects.toThrow()
      })

      expect(result.current.serial).toBe('S12345678')
      expect(result.current.birthdate).toEqual(birthdate)
    })

    it('resolves without touching storage when nothing is saved', async () => {
      jest.mocked(getAuthorizationRequest).mockRejectedValue(new Error('storage unavailable'))
      jest.mocked(setAuthorizationRequest).mockRejectedValue(new Error('storage unavailable'))
      const { result } = renderWithCardInfo({ cardProcess: CardProcess.BCSCPhoto })

      await act(async () => {
        await expect(result.current.clearSerialAndBirthdate()).resolves.toBeUndefined()
      })

      expect(result.current.cardProcess).toBe(CardProcess.BCSCPhoto)
    })

    it('clears a serial saved after the callback was captured', async () => {
      const { result } = renderWithCardInfo()
      const clearCapturedEarlier = result.current.clearSerialAndBirthdate

      await act(async () => {
        await result.current.updateSerialAndBirthdate({ serial: 'S12345678' })
      })
      expect(result.current.serial).toBe('S12345678')

      await act(async () => {
        await clearCapturedEarlier()
      })

      expect(result.current.serial).toBeUndefined()
    })
  })

  it('keeps the returned object when an unrelated store field changes', () => {
    const { result } = renderHook(() => ({ cardInfo: useCardInfo(), dispatch: useStore<BCState>()[1] }), {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, serial: 'S12345678' } }}>
          {children}
        </BasicAppContext>
      ),
    })
    const before = result.current.cardInfo

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE, payload: ['device-code-1'] })
    })

    expect(result.current.cardInfo).toBe(before)
  })
})
