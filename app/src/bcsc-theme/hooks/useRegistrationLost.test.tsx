import * as deviceRegistration from '@/bcsc-theme/services/device-registration'
import { BCDispatchAction, BCState, initialState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import React from 'react'
import { useRegistrationLost } from './useRegistrationLost'

const readRegistrationLost = jest.spyOn(deviceRegistration, 'readRegistrationLost')

/** A read each test settles itself, to see the hook before and after the answer */
const deferRead = () => {
  let answer: (lost: boolean) => void = () => {}
  let fail: (error: Error) => void = () => {}
  readRegistrationLost.mockReturnValueOnce(
    new Promise<boolean>((resolve, reject) => {
      answer = resolve
      fail = reject
    })
  )
  return {
    answer: (lost: boolean) => act(async () => answer(lost)),
    fail: (error: Error) => act(async () => fail(error)),
  }
}

const renderCheck = ({ stateLoaded = true, hasAccount = true } = {}) => {
  const initialStateOverride: Partial<BCState> = { stateLoaded, bcsc: { ...initialState.bcsc, hasAccount } }

  return renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      const [logger] = useServices([TOKENS.UTIL_LOGGER])
      return { registrationLost: useRegistrationLost(), dispatch, logger }
    },
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <BasicAppContext initialStateOverride={initialStateOverride}>{children}</BasicAppContext>
      ),
    }
  )
}

describe('useRegistrationLost', () => {
  beforeEach(() => {
    readRegistrationLost.mockReset().mockResolvedValue(false)
  })

  it('says so once the read finds the registration lost, and not before', async () => {
    const read = deferRead()
    const { result } = renderCheck()
    expect(result.current.registrationLost).toBe(false)

    await read.answer(true)

    expect(result.current.registrationLost).toBe(true)
  })

  it('is false for a phone that still holds its registration, read once', async () => {
    const read = deferRead()
    const { result, rerender } = renderCheck()

    await read.answer(false)
    rerender({})

    expect(result.current.registrationLost).toBe(false)
    expect(readRegistrationLost).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the state has not loaded', { stateLoaded: false }],
    ['there is no account', { hasAccount: false }],
  ])('does not read while %s', (_name, state) => {
    renderCheck(state)

    expect(readRegistrationLost).not.toHaveBeenCalled()
  })

  it('is false, and logs it, when the read cannot tell', async () => {
    const read = deferRead()
    const { result } = renderCheck()
    const warn = jest.spyOn(result.current.logger, 'warn').mockImplementation(() => {})
    const error = new Error('keychain locked')

    await read.fail(error)

    expect(result.current.registrationLost).toBe(false)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[useRegistrationLost]'), { error })
  })

  it('starts over for the account set up after a reset, with no relaunch in between', async () => {
    const read = deferRead()
    const { result } = renderCheck()
    await read.answer(true)

    act(() => result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC }))
    expect(result.current.registrationLost).toBe(false)

    await act(async () => result.current.dispatch({ type: BCDispatchAction.SUCCESSFUL_AUTH }))

    expect(readRegistrationLost).toHaveBeenCalledTimes(2)
    expect(result.current.registrationLost).toBe(false)
  })

  it('drops an answer about an account that was removed in the meantime', async () => {
    const read = deferRead()
    const { result } = renderCheck()
    act(() => result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC }))

    await read.answer(true)

    expect(result.current.registrationLost).toBe(false)
  })
})
