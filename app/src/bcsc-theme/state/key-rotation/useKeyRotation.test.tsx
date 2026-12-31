import { useKeyRotation } from '@/bcsc-theme/state/key-rotation/useKeyRotation'
import { BCDispatchAction, BCSCState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const previousAttempt = '2026-01-01T00:00:00.000Z'
const now = '2026-02-03T04:05:06.789Z'

const renderWithRotation = (bcsc: Partial<BCSCState> = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { rotation: useKeyRotation(), dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...bcsc } }}>{children}</BasicAppContext>
      ),
    }
  )

describe('useKeyRotation', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date(now))
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('returns no attempt when none was recorded', () => {
    const { result } = renderWithRotation()

    expect(result.current.rotation.lastKeyRotationAttemptAt).toBeUndefined()
  })

  it('returns the saved attempt', () => {
    const { result } = renderWithRotation({ lastKeyRotationAttemptAt: previousAttempt })

    expect(result.current.rotation.lastKeyRotationAttemptAt).toBe(previousAttempt)
  })

  it('returns the time of the call once an attempt is recorded, replacing the previous one', () => {
    const { result } = renderWithRotation({ lastKeyRotationAttemptAt: previousAttempt })

    act(() => {
      result.current.rotation.recordKeyRotationAttempt()
    })
    expect(result.current.rotation.lastKeyRotationAttemptAt).toBe(now)

    // The time is read on each call, not when the hook rendered
    jest.setSystemTime(new Date('2026-02-10T04:05:06.789Z'))
    act(() => {
      result.current.rotation.recordKeyRotationAttempt()
    })
    expect(result.current.rotation.lastKeyRotationAttemptAt).toBe('2026-02-10T04:05:06.789Z')
  })

  it('clears the attempt on an app reset', () => {
    const { result } = renderWithRotation({ lastKeyRotationAttemptAt: previousAttempt })

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC })
    })

    expect(result.current.rotation.lastKeyRotationAttemptAt).toBeUndefined()
  })

  it('keeps its identity when other data changes', () => {
    const { result } = renderWithRotation({ lastKeyRotationAttemptAt: previousAttempt })
    const before = result.current

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.SET_INSTALL_ID, payload: ['install-id'] })
    })

    expect(result.current).not.toBe(before) // it did render again
    expect(result.current.rotation).toBe(before.rotation)
  })

  it('keeps the same callback once an attempt is recorded', () => {
    const { result } = renderWithRotation()
    const { recordKeyRotationAttempt } = result.current.rotation

    act(() => {
      recordKeyRotationAttempt()
    })

    expect(result.current.rotation.lastKeyRotationAttemptAt).toBe(now)
    expect(result.current.rotation.recordKeyRotationAttempt).toBe(recordKeyRotationAttempt)
  })
})
