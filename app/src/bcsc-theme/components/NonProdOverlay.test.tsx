import { navigationRef } from '@/contexts/NavigationContainerContext'
import { Developer } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import { IASEnvironment } from '@utils/environment'
import React from 'react'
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

  test('shows the current screen name while the triangle is held', () => {
    jest.spyOn(navigationRef, 'getCurrentRoute').mockReturnValue({ key: 'settings', name: 'MainSettings' })
    const { getByRole, queryByText } = render(
      <BasicAppContext initialStateOverride={{ developer: { environment: IASEnvironment.SIT } as Developer }}>
        <NonProdOverlay />
      </BasicAppContext>
    )
    const triangle = getByRole('button')

    fireEvent(triangle, 'longPress')
    expect(queryByText('MainSettings')).toBeTruthy()

    fireEvent(triangle, 'pressOut')
    expect(queryByText('MainSettings')).toBeNull()
  })
})
