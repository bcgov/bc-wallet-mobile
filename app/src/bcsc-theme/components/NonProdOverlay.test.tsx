import { navigationRef } from '@/contexts/NavigationContainerContext'
import { Developer } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, render } from '@testing-library/react-native'
import { IASEnvironment } from '@utils/environment'
import React from 'react'
import { LongPressGesture } from 'react-native-gesture-handler'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import NonProdOverlay from './NonProdOverlay'

describe('NonProdOverlay Component', () => {
  test('renders correctly', () => {
    const tree = render(
      <BasicAppContext>
        <NonProdOverlay />
      </BasicAppContext>
    )
    expect(tree).toMatchSnapshot()
  })

  test('renders correctly with SIT environment', () => {
    const tree = render(
      <BasicAppContext initialStateOverride={{ developer: { environment: IASEnvironment.SIT } as Developer }}>
        <NonProdOverlay />
      </BasicAppContext>
    )
    expect(tree).toMatchSnapshot()
  })

  test('shows the current screen name while two fingers are held', () => {
    jest.spyOn(navigationRef, 'getCurrentRoute').mockReturnValue({ key: 'settings', name: 'MainSettings' })
    const { queryByText } = render(
      <BasicAppContext initialStateOverride={{ developer: { environment: IASEnvironment.SIT } as Developer }}>
        <NonProdOverlay />
      </BasicAppContext>
    )
    // fireGestureHandler always runs to the end, so the callbacks are called directly to check mid-hold
    const { handlers } = getByGestureTestId('show-screen-name-gesture') as LongPressGesture

    act(() => handlers.onStart?.({} as never))
    expect(queryByText('MainSettings')).toBeTruthy()

    act(() => handlers.onFinalize?.({} as never, true))
    expect(queryByText('MainSettings')).toBeNull()
  })
})
