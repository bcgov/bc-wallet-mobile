import * as ReactNavigationNative from '@react-navigation/native'
import { renderHook } from '@testing-library/react-native'
import { useStepBackWithoutInput } from './useStepBackWithoutInput'

type Props = { missing: boolean; stepBack?: () => void }

describe('useStepBackWithoutInput', () => {
  let isFocusedSpy: jest.SpyInstance
  const report = jest.fn()
  const stepBack = jest.fn()

  // Callbacks written inline, so new on every render, as a screen passes them
  const renderGuard = (initialProps: Props) =>
    renderHook(
      (props: Props) =>
        useStepBackWithoutInput(props.missing, {
          report: () => report(),
          stepBack: props.stepBack ?? (() => stepBack()),
        }),
      { initialProps }
    )

  beforeEach(() => {
    isFocusedSpy = jest.spyOn(ReactNavigationNative, 'useIsFocused').mockReturnValue(true)
  })

  afterEach(() => {
    isFocusedSpy.mockRestore()
  })

  it('does nothing while the screen has what it needs', () => {
    const { rerender } = renderGuard({ missing: false })

    rerender({ missing: false })

    expect(report).not.toHaveBeenCalled()
    expect(stepBack).not.toHaveBeenCalled()
  })

  it('reports and steps back when the screen opens without it', () => {
    renderGuard({ missing: true })

    expect(report).toHaveBeenCalledTimes(1)
    expect(stepBack).toHaveBeenCalledTimes(1)
  })

  it('reports and steps back once, however often the screen renders', () => {
    const { rerender } = renderGuard({ missing: true })

    rerender({ missing: true })
    rerender({ missing: true })

    expect(report).toHaveBeenCalledTimes(1)
    expect(stepBack).toHaveBeenCalledTimes(1)
  })

  it('reports and steps back when it goes missing under the mounted screen', () => {
    const { rerender } = renderGuard({ missing: false })

    rerender({ missing: true })

    expect(report).toHaveBeenCalledTimes(1)
    expect(stepBack).toHaveBeenCalledTimes(1)
  })

  it('reports again when it goes missing a second time', () => {
    const { rerender } = renderGuard({ missing: true })

    rerender({ missing: false })
    rerender({ missing: true })

    expect(report).toHaveBeenCalledTimes(2)
    expect(stepBack).toHaveBeenCalledTimes(2)
  })

  it('reports at once, but steps back only when the screen comes into view', () => {
    isFocusedSpy.mockReturnValue(false)
    const { rerender } = renderGuard({ missing: true })

    expect(report).toHaveBeenCalledTimes(1)
    expect(stepBack).not.toHaveBeenCalled()

    isFocusedSpy.mockReturnValue(true)
    rerender({ missing: true })

    expect(report).toHaveBeenCalledTimes(1)
    expect(stepBack).toHaveBeenCalledTimes(1)
  })

  it('does not step back from a screen that got its input before it came into view', () => {
    isFocusedSpy.mockReturnValue(false)
    const { rerender } = renderGuard({ missing: true })

    rerender({ missing: false })
    isFocusedSpy.mockReturnValue(true)
    rerender({ missing: false })

    expect(stepBack).not.toHaveBeenCalled()
  })

  it('steps back with the callback from the latest render', () => {
    const first = jest.fn()
    const latest = jest.fn()
    isFocusedSpy.mockReturnValue(false)
    const { rerender } = renderGuard({ missing: true, stepBack: first })

    isFocusedSpy.mockReturnValue(true)
    rerender({ missing: true, stepBack: latest })

    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledTimes(1)
  })
})
