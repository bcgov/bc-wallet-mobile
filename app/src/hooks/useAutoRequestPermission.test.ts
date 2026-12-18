import * as Bifold from '@bifold/core'
import { renderHook, waitFor } from '@testing-library/react-native'
import { useAutoRequestPermission } from './useAutoRequestPermission'

jest.mock('@bifold/core', () => ({ ...jest.requireActual('@bifold/core'), useServices: jest.fn() }))

const logger = { error: jest.fn() }

describe('useAutoRequestPermission', () => {
  beforeEach(() => {
    jest.mocked(Bifold.useServices).mockReturnValue([logger] as never)
  })

  it('stops loading and logs the error when the permission request fails', async () => {
    const error = new Error('request failed')
    const requestPermission = jest.fn().mockRejectedValue(error)

    const { result } = renderHook(() => useAutoRequestPermission(false, requestPermission))

    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('[useAutoRequestPermission] Permission request failed', error)
    expect(result.current.requestFailed).toBe(true)
  })
})
