import { TestIds } from '@/test-ids/registry'
import { bifoldLoggerInstance, testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import * as ReactNavigationNative from '@react-navigation/native'
import { render } from '@testing-library/react-native'
import React from 'react'
import PhotoReviewScreen from './PhotoReviewScreen'

describe('PhotoReview', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const route = { params: { photoPath: 'file://test.jpg' } }
    const tree = render(
      <BasicAppContext>
        <PhotoReviewScreen navigation={mockNavigation as never} route={route as never} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  describe('without a photo path', () => {
    let errorSpy: jest.SpyInstance
    let isFocusedSpy: jest.SpyInstance | undefined
    const makeTree = () => (
      <BasicAppContext>
        <PhotoReviewScreen navigation={mockNavigation as never} route={{ params: { forLiveCall: false } } as never} />
      </BasicAppContext>
    )

    beforeEach(() => {
      errorSpy = jest.spyOn(bifoldLoggerInstance, 'error').mockImplementation(() => undefined)
    })

    afterEach(() => {
      errorSpy.mockRestore()
      isFocusedSpy?.mockRestore()
      isFocusedSpy = undefined
    })

    it('steps back to the camera and shows no review, instead of throwing', () => {
      const tree = render(makeTree())

      expect(mockNavigation.goBack).toHaveBeenCalledTimes(1)
      expect(tree.queryByTestId(testIdWithKey(TestIds.verify.photoReview.usePhoto))).toBeNull()
      expect(tree.queryByTestId(testIdWithKey(TestIds.verify.photoReview.retake))).toBeNull()
    })

    it('logs the missing path once, however often the screen renders', () => {
      const tree = render(makeTree())

      tree.rerender(makeTree())

      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('photo path'))
    })

    it('waits until it is the screen in view before stepping back', () => {
      isFocusedSpy = jest.spyOn(ReactNavigationNative, 'useIsFocused').mockReturnValue(false)
      const tree = render(makeTree())

      expect(mockNavigation.goBack).not.toHaveBeenCalled()

      isFocusedSpy.mockReturnValue(true)
      tree.rerender(makeTree())

      expect(mockNavigation.goBack).toHaveBeenCalledTimes(1)
    })
  })
})
