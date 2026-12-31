import { BCSC_APPLE_STORE_URL, BCSC_GOOGLE_PLAY_STORE_URL } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import { appLogger } from '@/utils/logger'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Linking, Platform } from 'react-native'
import { MandatoryUpdate } from './MandatoryUpdate'

describe('MandatoryUpdate', () => {
  const originalOS = Platform.OS
  let openURLSpy: jest.SpyInstance
  let logErrorSpy: jest.SpyInstance

  beforeEach(() => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true)
    openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
    logErrorSpy = jest.spyOn(appLogger, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    Platform.OS = originalOS
    jest.restoreAllMocks()
  })

  const pressUpdate = () => {
    const { getByTestId } = render(
      <BasicAppContext>
        <MandatoryUpdate />
      </BasicAppContext>
    )
    fireEvent.press(getByTestId(testIdWithKey(TestIds.systemModal.shared.button)))
  }

  it.each([
    ['ios', BCSC_APPLE_STORE_URL],
    ['android', BCSC_GOOGLE_PLAY_STORE_URL],
  ] as const)('opens the %s store from its button', async (os, storeUrl) => {
    Platform.OS = os

    pressUpdate()

    await waitFor(() => expect(openURLSpy).toHaveBeenCalledWith(storeUrl))
    expect(openURLSpy).toHaveBeenCalledTimes(1)
    expect(logErrorSpy).not.toHaveBeenCalled()
  })

  it('logs a store link that fails to open, rather than leaving the rejection unhandled', async () => {
    Platform.OS = 'ios'
    const error = new Error('no store')
    openURLSpy.mockRejectedValue(error)

    pressUpdate()

    await waitFor(() => expect(logErrorSpy).toHaveBeenCalledWith(expect.stringContaining(BCSC_APPLE_STORE_URL), error))
  })
})
