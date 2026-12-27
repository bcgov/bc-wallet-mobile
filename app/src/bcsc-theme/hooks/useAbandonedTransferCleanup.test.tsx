import * as useRegistrationServiceModule from '@/bcsc-theme/services/hooks/useRegistrationService'
import * as useDeviceCodesModule from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { BCState, initialState } from '@/store'
import { TOKENS, useServices } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { renderHook } from '@testing-library/react-native'
import React from 'react'
import { useAbandonedTransferCleanup } from './useAbandonedTransferCleanup'

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')

const renderCleanup = (bcscSecure: Partial<BCState['bcscSecure']>) =>
  renderHook(() => useAbandonedTransferCleanup(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...bcscSecure } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useAbandonedTransferCleanup', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('cycles the registration, then clears the device code, when a transfer left its authorization', async () => {
    const cycleRegistration = jest.fn().mockResolvedValue(undefined)
    const clearDeviceCodes = jest.fn().mockResolvedValue(undefined)
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    const { result } = renderCleanup({ deviceCode: 'transfer-device-code' })
    await result.current()

    expect(cycleRegistration).toHaveBeenCalledTimes(1)
    expect(clearDeviceCodes).toHaveBeenCalledTimes(1)
    expect(cycleRegistration.mock.invocationCallOrder[0]).toBeLessThan(clearDeviceCodes.mock.invocationCallOrder[0])
  })

  it('does nothing when there is no device code', async () => {
    const cycleRegistration = jest.fn().mockResolvedValue(undefined)
    const clearDeviceCodes = jest.fn().mockResolvedValue(undefined)
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    const { result } = renderCleanup({ deviceCode: undefined })
    await result.current()

    expect(cycleRegistration).not.toHaveBeenCalled()
    expect(clearDeviceCodes).not.toHaveBeenCalled()
  })

  it('keeps the authorization of a verification already underway', async () => {
    const cycleRegistration = jest.fn().mockResolvedValue(undefined)
    const clearDeviceCodes = jest.fn().mockResolvedValue(undefined)
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    const { result } = renderCleanup({ deviceCode: 'verification-device-code', serial: 'S12345678' })
    await result.current()

    expect(cycleRegistration).not.toHaveBeenCalled()
    expect(clearDeviceCodes).not.toHaveBeenCalled()
  })

  it('keeps the authorization when IDs have been collected', async () => {
    const cycleRegistration = jest.fn().mockResolvedValue(undefined)
    const clearDeviceCodes = jest.fn().mockResolvedValue(undefined)
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    // A non-BCSC user part way through: no card serial, one ID chosen and not yet photographed
    const { result } = renderCleanup({
      deviceCode: 'verification-device-code',
      additionalEvidenceData: [{ metadata: [] }],
    })
    await result.current()

    expect(cycleRegistration).not.toHaveBeenCalled()
    expect(clearDeviceCodes).not.toHaveBeenCalled()
  })

  it('still clears the device code when cycling the registration fails', async () => {
    const cycleRegistration = jest.fn().mockRejectedValue(new Error('network'))
    const clearDeviceCodes = jest.fn().mockResolvedValue(undefined)
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    const { result } = renderCleanup({ deviceCode: 'transfer-device-code' })
    await result.current()

    expect(clearDeviceCodes).toHaveBeenCalledTimes(1)
  })

  it('resolves without logging a second error when clearing the device code fails', async () => {
    const cycleRegistration = jest.fn().mockResolvedValue(undefined)
    const clearDeviceCodes = jest.fn().mockRejectedValue(new Error('storage write failed'))
    jest
      .spyOn(useRegistrationServiceModule, 'useRegistrationService')
      .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
        typeof useRegistrationServiceModule.useRegistrationService
      >)
    jest
      .spyOn(useDeviceCodesModule, 'useDeviceCodes')
      .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)

    const { result } = renderHook(
      () => ({ cleanup: useAbandonedTransferCleanup(), logger: useServices([TOKENS.UTIL_LOGGER])[0] }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <BasicAppContext
            initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, deviceCode: 'transfer-device-code' } }}
          >
            {children}
          </BasicAppContext>
        ),
      }
    )
    const error = jest.spyOn(result.current.logger, 'error').mockImplementation(() => {})

    await expect(result.current.cleanup()).resolves.toBeUndefined()

    expect(clearDeviceCodes).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })

  describe('with the device code a scan created', () => {
    const cycleRegistration = jest.fn()
    const clearDeviceCodes = jest.fn()
    const collected = { serial: 'S12345678', additionalEvidenceData: [{ metadata: [] }] }

    beforeEach(() => {
      cycleRegistration.mockReset().mockResolvedValue(undefined)
      clearDeviceCodes.mockReset().mockResolvedValue(undefined)
      jest
        .spyOn(useRegistrationServiceModule, 'useRegistrationService')
        .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
          typeof useRegistrationServiceModule.useRegistrationService
        >)
      jest
        .spyOn(useDeviceCodesModule, 'useDeviceCodes')
        .mockReturnValue({ clearDeviceCodes } as unknown as ReturnType<typeof useDeviceCodesModule.useDeviceCodes>)
    })

    it.each([
      ['was saved', 'scan-device-code'],
      ['was never saved', undefined],
    ])('undoes it, whatever has been collected, when the code %s, then forgets it', async (_label, deviceCode) => {
      const scanDeviceCodeRef = { current: 'scan-device-code' }

      const { result } = renderCleanup({ ...collected, deviceCode })
      await result.current(scanDeviceCodeRef)

      expect(cycleRegistration).toHaveBeenCalledTimes(1)
      expect(clearDeviceCodes).toHaveBeenCalledTimes(1)
      expect(scanDeviceCodeRef.current).toBeUndefined()
    })

    it('leaves a saved code the scan did not create', async () => {
      const { result } = renderCleanup({ ...collected, deviceCode: 'verification-device-code' })
      await result.current({ current: 'scan-device-code' })

      expect(cycleRegistration).not.toHaveBeenCalled()
      expect(clearDeviceCodes).not.toHaveBeenCalled()
    })

    it.each([
      ['the code the scan created', 'scan-device-code', 'scan-device-code'],
      ['an older code', 'older-device-code', undefined],
      ['a code that was never saved', undefined, 'scan-device-code'],
    ])('leaves %s to a scanner once tokens are issued', async (_label, deviceCode, scanDeviceCode) => {
      const { result } = renderCleanup({ deviceCode, refreshToken: 'refresh-token' })
      await result.current({ current: scanDeviceCode })

      expect(cycleRegistration).not.toHaveBeenCalled()
      expect(clearDeviceCodes).not.toHaveBeenCalled()
    })

    it('ignores the tokens for a caller that is not a scanner', async () => {
      const { result } = renderCleanup({ deviceCode: 'transfer-device-code', refreshToken: 'refresh-token' })
      await result.current()

      expect(cycleRegistration).toHaveBeenCalledTimes(1)
      expect(clearDeviceCodes).toHaveBeenCalledTimes(1)
    })

    it('tries again later when the registration could not be cycled', async () => {
      cycleRegistration.mockRejectedValueOnce(new Error('network'))
      const scanDeviceCodeRef = { current: 'scan-device-code' }
      const { result } = renderCleanup({ ...collected, deviceCode: undefined })

      await result.current(scanDeviceCodeRef)
      await result.current(scanDeviceCodeRef)

      expect(cycleRegistration).toHaveBeenCalledTimes(2)
    })
  })
})
