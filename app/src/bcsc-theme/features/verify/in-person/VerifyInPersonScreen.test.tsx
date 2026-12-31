import useApi from '@/bcsc-theme/api/hooks/useApi'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { BCSCSecureState, initialBCSCSecureState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import VerifyInPersonScreen from './VerifyInPersonScreen'

jest.mock('@/bcsc-theme/api/hooks/useApi')

describe('VerifyInPerson', () => {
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
    const tree = render(
      <BasicAppContext>
        <VerifyInPersonScreen navigation={mockNavigation as never} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('renders BCSC photo card process with serial number and "your BC Services Card" bullet', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.BCSCPhoto,
            serial: '1234567890',
            userCode: '12345678',
            deviceCode: 'device-code',
          },
        }}
      >
        <VerifyInPersonScreen navigation={mockNavigation as never} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('renders NonBCSC card process without serial number and with pieces-of-ID bullet', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            // serial is intentionally set; should still be hidden when NonBCSC
            serial: '1234567890',
            userCode: '12345678',
            deviceCode: 'device-code',
            additionalEvidenceData: [
              { evidenceType: { evidence_type: 'Passport' } } as any,
              { evidenceType: { evidence_type: 'Driver\u2019s License' } } as any,
            ],
          },
        }}
      >
        <VerifyInPersonScreen navigation={mockNavigation as never} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  describe('Complete', () => {
    const renderAndComplete = async (codes: Partial<BCSCSecureState>, checkDeviceCodeStatus: jest.Mock) => {
      jest.mocked(useApi).mockReturnValue({ token: { checkDeviceCodeStatus } } as unknown as ReturnType<typeof useApi>)
      const tree = render(
        <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialBCSCSecureState, ...codes } }}>
          <VerifyInPersonScreen navigation={mockNavigation as never} />
        </BasicAppContext>
      )

      await act(async () => {
        fireEvent.press(tree.getByTestId(testIdWithKey(TestIds.verify.verifyInPerson.complete)))
      })

      return tree
    }

    it('exchanges the saved codes and opens the success screen', async () => {
      const checkDeviceCodeStatus = jest.fn().mockResolvedValue(undefined)

      await renderAndComplete({ deviceCode: 'device-code', userCode: '12345678' }, checkDeviceCodeStatus)

      expect(checkDeviceCodeStatus).toHaveBeenCalledWith('device-code', '12345678')
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.VerificationSuccess)
    })

    it('shows the not-verified message without asking IAS when no codes are saved', async () => {
      const checkDeviceCodeStatus = jest.fn()

      const tree = await renderAndComplete({}, checkDeviceCodeStatus)

      expect(checkDeviceCodeStatus).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(tree.getByText('BCSC.VerifyIdentity.YouHaveNotBeenVerified')).toBeTruthy()
    })
  })
})
