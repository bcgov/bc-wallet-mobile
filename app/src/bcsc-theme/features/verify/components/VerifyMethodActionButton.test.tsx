import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import React from 'react'
import { ActivityIndicator } from 'react-native'
import VerifyMethodActionButton from './VerifyMethodActionButton'

const renderButton = (props: { onPress?: () => void; disabled?: boolean; loading?: boolean } = {}) => {
  const view = (next: typeof props) => (
    <BasicAppContext>
      <VerifyMethodActionButton
        title="Send a video"
        description="Record a short video"
        icon="video-outline"
        testIDKey={TestIds.verify.methodSelection.sendVideo}
        onPress={next.onPress ?? jest.fn()}
        disabled={next.disabled}
        loading={next.loading}
      />
    </BasicAppContext>
  )
  const result = render(view(props))
  return { ...result, rerenderWith: (next: typeof props) => result.rerender(view({ ...props, ...next })) }
}

const button = () => screen.getByTestId(testIdWithKey(TestIds.verify.methodSelection.sendVideo))
const spinner = () => screen.UNSAFE_queryByType(ActivityIndicator)

describe('VerifyMethodActionButton', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('calls onPress when pressed', () => {
    const onPress = jest.fn()
    renderButton({ onPress })

    fireEvent.press(button())

    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('ignores presses while disabled', () => {
    const onPress = jest.fn()
    renderButton({ onPress, disabled: true })

    fireEvent.press(button())

    expect(onPress).not.toHaveBeenCalled()
    expect(button().props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: false }))
  })

  it('ignores presses while loading', () => {
    const onPress = jest.fn()
    renderButton({ onPress, loading: true })

    fireEvent.press(button())

    expect(onPress).not.toHaveBeenCalled()
    expect(button().props.accessibilityState).toEqual(expect.objectContaining({ disabled: true, busy: true }))
  })

  it('shows no spinner before the delay', () => {
    const { rerenderWith } = renderButton()

    rerenderWith({ loading: true })

    act(() => {
      jest.advanceTimersByTime(499)
    })

    expect(spinner()).toBeNull()
  })

  it('shows the spinner once loading lasts the delay', () => {
    const { rerenderWith } = renderButton()

    rerenderWith({ loading: true })

    act(() => {
      jest.advanceTimersByTime(500)
    })

    expect(spinner()).not.toBeNull()
  })

  it('hides the spinner as soon as loading ends', () => {
    const { rerenderWith } = renderButton()
    rerenderWith({ loading: true })
    act(() => {
      jest.advanceTimersByTime(500)
    })

    rerenderWith({ loading: false })

    expect(spinner()).toBeNull()
  })

  it('never shows the spinner for a press shorter than the delay', () => {
    const { rerenderWith } = renderButton()
    rerenderWith({ loading: true })
    act(() => {
      jest.advanceTimersByTime(300)
    })

    rerenderWith({ loading: false })
    act(() => {
      jest.advanceTimersByTime(500)
    })

    expect(spinner()).toBeNull()
  })
})
