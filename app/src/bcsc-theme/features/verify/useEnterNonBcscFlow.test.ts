import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { popToThenPush } from '@/bcsc-theme/utils/pop-to-then-navigate'
import * as Bifold from '@bifold/core'
import { useFocusEffect } from '@react-navigation/native'
import { act, renderHook } from '@testing-library/react-native'
import { useEnterNonBcscFlow } from './useEnterNonBcscFlow'

const mockUpdateCardProcess = jest.fn()
const mockClearSerialAndBirthdate = jest.fn()
jest.mock('@/bcsc-theme/state/card-info/useCardInfo', () => ({
  useCardInfo: () => ({
    updateCardProcess: mockUpdateCardProcess,
    clearSerialAndBirthdate: mockClearSerialAndBirthdate,
  }),
}))
const mockFailedToWriteToLocalStorageAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ failedToWriteToLocalStorageAlert: mockFailedToWriteToLocalStorageAlert }),
}))
jest.mock('@/bcsc-theme/utils/pop-to-then-navigate', () => ({ popToThenPush: jest.fn() }))
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: jest.fn(),
}))

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }

const ROUTES = [{ name: BCSCScreens.DualIdentificationRequired }] as const

describe('useEnterNonBcscFlow', () => {
  let navigation: { dispatch: jest.Mock; isFocused: jest.Mock }

  const renderEnter = () => renderHook(() => useEnterNonBcscFlow(navigation, '[Test]')).result
  const enter = (result: ReturnType<typeof renderEnter>) =>
    act(() => result.current.enterNonBcscFlow(ROUTES, 'User chose something'))

  beforeEach(() => {
    jest.clearAllMocks()
    navigation = { dispatch: jest.fn(), isFocused: jest.fn().mockReturnValue(true) }
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as never)
    mockUpdateCardProcess.mockResolvedValue(undefined)
    mockClearSerialAndBirthdate.mockResolvedValue(undefined)
  })

  it('saves the non-BCSC card process, then opens the routes above IdentitySelection', async () => {
    const result = renderEnter()

    await enter(result)

    expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
    expect(popToThenPush).toHaveBeenCalledWith(navigation, BCSCScreens.IdentitySelection, ROUTES)
    expect(mockUpdateCardProcess.mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(popToThenPush).mock.invocationCallOrder[0]
    )
  })

  it('logs the tagged reason', async () => {
    const result = renderEnter()

    await enter(result)

    expect(mockLogger.info).toHaveBeenCalledWith('[Test] User chose something, entering the non-BCSC flow')
  })

  it('asks for the scanned card data to be cleared, then sets the card process', async () => {
    const result = renderEnter()

    await enter(result)

    expect(mockClearSerialAndBirthdate).toHaveBeenCalledTimes(1)
    expect(mockClearSerialAndBirthdate.mock.invocationCallOrder[0]).toBeLessThan(
      mockUpdateCardProcess.mock.invocationCallOrder[0]
    )
  })

  it('waits for the scanned card data to be cleared before setting the card process', async () => {
    let finishClear: () => void = () => undefined
    mockClearSerialAndBirthdate.mockReturnValue(new Promise<void>((resolve) => (finishClear = resolve)))
    const result = renderEnter()

    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.enterNonBcscFlow(ROUTES, 'User chose something')
    })

    expect(mockClearSerialAndBirthdate).toHaveBeenCalledTimes(1)
    expect(mockUpdateCardProcess).not.toHaveBeenCalled()

    await act(async () => {
      finishClear()
      await pending
    })

    expect(mockUpdateCardProcess).toHaveBeenCalledTimes(1)
    expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
  })

  it('navigates once, however often it is called while in flight', async () => {
    const result = renderEnter()

    await act(async () => {
      await Promise.all([
        result.current.enterNonBcscFlow(ROUTES, 'first'),
        result.current.enterNonBcscFlow(ROUTES, 'second'),
      ])
    })

    expect(mockUpdateCardProcess).toHaveBeenCalledTimes(1)
    expect(popToThenPush).toHaveBeenCalledTimes(1)
  })

  it('works again once the screen regains focus, when the screen was left mounted under the flow', async () => {
    const result = renderEnter()

    await enter(result)
    // Still mounted (IdentitySelection was not in the stack); the guard holds until focus returns.
    await enter(result)
    expect(popToThenPush).toHaveBeenCalledTimes(1)

    act(() => {
      jest.mocked(useFocusEffect).mock.calls.at(-1)?.[0]()
    })
    await enter(result)

    expect(popToThenPush).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['saving the card process', () => mockUpdateCardProcess],
    ['clearing scanned card data', () => mockClearSerialAndBirthdate],
  ])('alerts and stays put when %s fails, then allows a retry', async (_, failing) => {
    const error = new Error('write failed')
    failing().mockRejectedValueOnce(error)
    const result = renderEnter()

    // Resolves rather than rejecting, so the press handler never leaves an unhandled rejection.
    await enter(result)

    expect(mockFailedToWriteToLocalStorageAlert).toHaveBeenCalledWith(error)
    expect(mockLogger.error).toHaveBeenCalledWith('[Test] Failed to enter the non-BCSC flow', error)
    expect(popToThenPush).not.toHaveBeenCalled()

    await enter(result)

    expect(popToThenPush).toHaveBeenCalledTimes(1)
  })

  it('reports isEntering while the writes run, and clears it when they fail', async () => {
    let failWrite: (error: Error) => void = () => undefined
    mockUpdateCardProcess.mockReturnValueOnce(new Promise((_, reject) => (failWrite = reject)))
    const result = renderEnter()
    expect(result.current.isEntering).toBe(false)

    let pending: Promise<void> = Promise.resolve()
    act(() => {
      pending = result.current.enterNonBcscFlow(ROUTES, 'User chose something')
    })
    expect(result.current.isEntering).toBe(true)

    await act(async () => {
      failWrite(new Error('write failed'))
      await pending
    })
    expect(result.current.isEntering).toBe(false)
  })

  it('stays entering after navigating, until the screen regains focus', async () => {
    const result = renderEnter()

    await enter(result)
    expect(result.current.isEntering).toBe(true)

    act(() => {
      jest.mocked(useFocusEffect).mock.calls.at(-1)?.[0]()
    })
    expect(result.current.isEntering).toBe(false)
  })

  it('finishes the writes but does not navigate when the user left the screen meanwhile', async () => {
    navigation.isFocused.mockReturnValue(false)
    const result = renderEnter()

    await enter(result)

    expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
    expect(popToThenPush).not.toHaveBeenCalled()
  })
})
