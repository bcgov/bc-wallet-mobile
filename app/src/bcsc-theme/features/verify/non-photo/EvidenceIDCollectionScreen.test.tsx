import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { getResumeStepRoute } from '@/bcsc-theme/utils/resume-step-route'
import { initialBCSCSecureState } from '@/store'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { KeyboardEvents } from 'react-native-keyboard-controller'
import EvidenceIDCollectionScreen from './EvidenceIDCollectionScreen'

jest.mock('@/bcsc-theme/utils/resume-step-route', () => ({
  getResumeStepRoute: jest.fn(),
}))

// Overrides the shared mock so KeyboardEvents.addListener can be spied on.
jest.mock('react-native-keyboard-controller', () => {
  const { ScrollView: RealScrollView } = jest.requireActual('react-native')
  return {
    KeyboardAwareScrollView: RealScrollView,
    KeyboardEvents: {
      addListener: jest.fn(() => ({ remove: jest.fn() })),
    },
  }
})

const mockUpdateEvidenceDocumentNumber = jest.fn().mockResolvedValue(undefined)
const mockUpdateSerialAndBirthdate = jest.fn().mockResolvedValue(undefined)
const mockUpdateUserMetadata = jest.fn().mockResolvedValue(undefined)

// The real hook reads the card details from the seeded store; only its write is replaced
jest.mock('@/bcsc-theme/state/card-info/useCardInfo', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/card-info/useCardInfo')
  return {
    useCardInfo: () => ({ ...actual.useCardInfo(), updateSerialAndBirthdate: mockUpdateSerialAndBirthdate }),
  }
})

// Real reads from the seeded store; only the saves are replaced
jest.mock('@/bcsc-theme/state/evidence/useEvidence', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/evidence/useEvidence')
  return {
    useEvidence: () => ({ ...actual.useEvidence(), updateEvidenceDocumentNumber: mockUpdateEvidenceDocumentNumber }),
  }
})
jest.mock('@/bcsc-theme/state/non-bcsc-identity/useNonBCSCIdentity', () => {
  const actual = jest.requireActual('@/bcsc-theme/state/non-bcsc-identity/useNonBCSCIdentity')
  return { useNonBCSCIdentity: () => ({ ...actual.useNonBCSCIdentity(), updateUserMetadata: mockUpdateUserMetadata }) }
})

const mockEvidenceType = {
  evidence_type: 'passport',
  has_photo: true,
  group: 'OTHER COUNTRIES' as const,
  group_sort_order: 1,
  sort_order: 1,
  collection_order: 'FIRST' as const,
  document_reference_input_mask: '[0-9]{9}',
  document_reference_label: 'Passport Number',
  document_reference_sample: '123456789',
  image_sides: [
    {
      image_side_name: 'FRONT_SIDE' as const,
      image_side_label: 'Front of Passport',
      image_side_tip: 'Take a photo of the front of your passport',
    },
  ],
  evidence_type_label: 'Passport',
}

describe('EvidenceIDCollection', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    // Default: completing this ID advances to a later step (not the evidence list).
    jest.mocked(getResumeStepRoute).mockReturnValue({ name: BCSCScreens.ResidentialAddress })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const tree = render(
      <BasicAppContext>
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('shows abbreviated form (document number only) for BCSCNonPhoto flow', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    expect(tree.getByTestId('com.ariesbifold:id/documentNumber-input')).toBeTruthy()
    expect(tree.queryByTestId('com.ariesbifold:id/firstName-input')).toBeNull()
    expect(tree.queryByTestId('com.ariesbifold:id/lastName-input')).toBeNull()
    expect(tree.queryByTestId('com.ariesbifold:id/middleNames-input')).toBeNull()
    expect(tree.queryByTestId('com.ariesbifold:id/birthDate-input')).toBeNull()
  })

  it('shows full form (personal info fields) for NonBCSC flow', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    expect(tree.getByTestId('com.ariesbifold:id/documentNumber-input')).toBeTruthy()
    expect(tree.getByTestId('com.ariesbifold:id/firstName-input')).toBeTruthy()
    expect(tree.getByTestId('com.ariesbifold:id/lastName-input')).toBeTruthy()
    expect(tree.getByTestId('com.ariesbifold:id/middleNames-input')).toBeTruthy()
    expect(tree.getByTestId('com.ariesbifold:id/birthDate-input')).toBeTruthy()
  })

  it('primary button prompts for the second ID while collecting the first of two (Non-BCSC)', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    // i18n resolves to keys in tests, so assert on the translation keys.
    expect(tree.getByText('BCSC.EvidenceIDCollection.TakeSecondIdPhoto')).toBeTruthy()
    expect(tree.queryByText('Global.Continue')).toBeNull()
  })

  it('primary button says Continue on the second ID (Non-BCSC)', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            // Two evidence entries → this is the second ID, so no further ID is needed after it.
            additionalEvidenceData: [
              { evidenceType: { ...mockEvidenceType, evidence_type: 'first_id' }, metadata: [] },
              { evidenceType: mockEvidenceType, metadata: [] },
            ],
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    expect(tree.getByText('Global.Continue')).toBeTruthy()
    expect(tree.queryByText('BCSC.EvidenceIDCollection.TakeSecondIdPhoto')).toBeNull()
  })

  it('saves the birthdate from the first ID of a non-BCSC flow', async () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )
    const enter = (field: string, text: string) =>
      fireEvent(tree.getByTestId(`com.ariesbifold:id/${field}-input`), 'change', { nativeEvent: { text } })

    enter('documentNumber', '123456789')
    enter('lastName', 'Smith')
    enter('firstName', 'Jane')
    fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '19900101')

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    expect(mockUpdateSerialAndBirthdate).toHaveBeenCalledWith({ birthdate: new Date(1990, 0, 1) })
  })

  describe('focus and scroll on invalid submit', () => {
    let scrollToSpy: jest.SpyInstance
    let focusSpy: jest.SpyInstance
    let isFocusedSpy: jest.SpyInstance

    beforeEach(() => {
      scrollToSpy = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(jest.fn())
      focusSpy = jest.spyOn(TextInput.prototype, 'focus')
      // Tests that move focus elsewhere override this.
      isFocusedSpy = jest.spyOn(TextInput.prototype, 'isFocused').mockReturnValue(true)
    })

    afterEach(() => {
      scrollToSpy.mockRestore()
      focusSpy.mockRestore()
      isFocusedSpy.mockRestore()
    })

    const focusedTestIds = () => focusSpy.mock.instances.map((instance: any) => instance.props.testID)

    const enter = (tree: ReturnType<typeof render>, field: string, text: string) =>
      fireEvent(tree.getByTestId(`com.ariesbifold:id/${field}-input`), 'change', { nativeEvent: { text } })

    it('scrolls to and focuses the first invalid field after validation', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      expect(formContainer).toBeTruthy()

      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 25 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).toHaveBeenCalledWith({ y: 125, animated: false })
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input'])
      // The jump must land before focus(), or KeyboardAwareScrollView re-positions the field and undoes it.
      expect(scrollToSpy.mock.invocationCallOrder[0]).toBeLessThan(focusSpy.mock.invocationCallOrder[0])
    })

    it('re-issues the same jump once the keyboard finishes opening', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 25 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).toHaveBeenCalledTimes(1)

      const [, onKeyboardDidShow] = jest.mocked(KeyboardEvents.addListener).mock.calls[0]
      act(() => onKeyboardDidShow({} as never))

      expect(scrollToSpy).toHaveBeenCalledTimes(2)
      expect(scrollToSpy).toHaveBeenNthCalledWith(2, { y: 125, animated: false })
    })

    it('ignores a parked keyboardDidShow once focus has moved to a different field', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 25 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).toHaveBeenCalledTimes(1)

      const [, onKeyboardDidShow] = jest.mocked(KeyboardEvents.addListener).mock.calls[0]
      const { remove } = jest.mocked(KeyboardEvents.addListener).mock.results[0].value

      // Focus has moved to another field; this keyboardDidShow is not ours.
      isFocusedSpy.mockReturnValue(false)
      act(() => onKeyboardDidShow({} as never))

      expect(scrollToSpy).toHaveBeenCalledTimes(1)
      expect(remove).toHaveBeenCalledTimes(1)
    })

    it('removes the keyboardDidShow subscription on unmount so nothing scrolls after the screen is gone', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 25 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      const { remove } = jest.mocked(KeyboardEvents.addListener).mock.results[0].value
      expect(remove).not.toHaveBeenCalled()

      tree.unmount()

      expect(remove).toHaveBeenCalledTimes(1)
      expect(scrollToSpy).toHaveBeenCalledTimes(1)
    })

    it('replaces rather than stacks the keyboardDidShow subscription on a second invalid submit', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })
      const firstSubscription = jest.mocked(KeyboardEvents.addListener).mock.results[0].value

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(KeyboardEvents.addListener).toHaveBeenCalledTimes(2)
      expect(firstSubscription.remove).toHaveBeenCalledTimes(1)
    })

    it('scrolls to and focuses an empty document number in the full NonBCSC form (zero offset honoured)', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 0 } },
      })

      enter(tree, 'lastName', 'Smith')
      enter(tree, 'firstName', 'Jane')
      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '19900101')

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).toHaveBeenCalledWith({ y: 100, animated: false })
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input'])
    })

    it('scrolls to and focuses last name when the document number is valid but last name is empty and birth date is invalid', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 0 } },
      })
      fireEvent(tree.getByTestId('com.ariesbifold:id/lastName-input'), 'layout', {
        nativeEvent: { layout: { y: 80 } },
      })

      enter(tree, 'documentNumber', '123456789')
      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '99999999')

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      // Distinct offset from documentNumber's, so a scroll that ignored the target field couldn't pass.
      expect(scrollToSpy).toHaveBeenCalledWith({ y: 180, animated: false })
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/lastName-input'])
    })

    it('targets the field lowest in visual order (middleNames) even though the model inserts birthDate first', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      enter(tree, 'documentNumber', '123456789')
      enter(tree, 'lastName', 'Smith')
      enter(tree, 'firstName', 'Jane')
      enter(tree, 'middleNames', 'A'.repeat(31))
      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '99999999')

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/middleNames-input'])
    })

    it('re-fires scroll and focus on a repeated, unchanged invalid submit', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'layout', {
        nativeEvent: { layout: { y: 25 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })
      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).toHaveBeenCalledTimes(2)
      expect(focusSpy).toHaveBeenCalledTimes(2)
    })

    it('moves the focus target once the first error is corrected and the form is resubmitted', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      const formContainer = tree
        .UNSAFE_getAllByType(View)
        .find((node) => node.props.onLayout && node.props.style?.gap === 18)
      fireEvent(formContainer as never, 'layout', { nativeEvent: { layout: { y: 100 } } })
      fireEvent(tree.getByTestId('com.ariesbifold:id/lastName-input'), 'layout', {
        nativeEvent: { layout: { y: 140 } },
      })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input'])

      enter(tree, 'documentNumber', '123456789')

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input', 'com.ariesbifold:id/lastName-input'])
      // documentNumber was never measured, so only the second press scrolls.
      expect(scrollToSpy).toHaveBeenCalledTimes(1)
      expect(scrollToSpy).toHaveBeenCalledWith({ y: 240, animated: false })
    })

    it('still focuses the invalid field when its container was never measured (no scrollTo)', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).not.toHaveBeenCalled()
      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input'])
    })

    it('does not scroll or focus on a valid submit', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      enter(tree, 'documentNumber', '123456789')
      enter(tree, 'lastName', 'Smith')
      enter(tree, 'firstName', 'Jane')
      fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '19900101')

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(scrollToSpy).not.toHaveBeenCalled()
      expect(focusSpy).not.toHaveBeenCalled()
    })

    it('only targets documentNumber on the second NonBCSC ID (personal info not rendered)', async () => {
      const tree = render(
        <BasicAppContext
          initialStateOverride={{
            bcscSecure: {
              ...initialBCSCSecureState,
              cardProcess: CardProcess.NonBCSC,
              additionalEvidenceData: [
                { evidenceType: { ...mockEvidenceType, evidence_type: 'first_id' }, metadata: [] },
                { evidenceType: mockEvidenceType, metadata: [] },
              ],
            },
          }}
        >
          <EvidenceIDCollectionScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: mockEvidenceType } } as never}
          />
        </BasicAppContext>
      )

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
      })

      expect(focusedTestIds()).toEqual(['com.ariesbifold:id/documentNumber-input'])
    })
  })

  it('keeps the completed ID beneath the evidence list so back returns to it when another ID is needed', async () => {
    // Dual-ID flow: after completing this ID, the next step is picking another one (the evidence
    // list). The just-completed data-entry screen should sit beneath it so back returns here.
    jest.mocked(getResumeStepRoute).mockReturnValue({
      name: BCSCScreens.EvidenceTypeList,
      params: { cardProcess: CardProcess.NonBCSC },
    })

    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'change', {
      nativeEvent: { text: '123456789' },
    })
    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    // Pushes the next step (keeping this ID's form in the history) rather than collapsing the stack.
    const action = mockNavigation.dispatch.mock.calls.at(-1)?.[0]
    expect(action).toEqual(
      expect.objectContaining({
        type: 'PUSH',
        payload: expect.objectContaining({ name: BCSCScreens.EvidenceTypeList }),
      })
    )
  })

  it('keeps the completed ID beneath the next step (e.g. address) so back returns to it', async () => {
    // Default resume route is the address step; the completed ID sits beneath it so back returns here.
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'change', {
      nativeEvent: { text: '123456789' },
    })
    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    // Pushes the address step, keeping this ID's form in the history so back returns here.
    const action = mockNavigation.dispatch.mock.calls.at(-1)?.[0]
    expect(action).toEqual(
      expect.objectContaining({
        type: 'PUSH',
        payload: expect.objectContaining({ name: BCSCScreens.ResidentialAddress }),
      })
    )
  })

  it('persists names and the document number upper-cased, as IAS stores them', async () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    const enter = (field: string, text: string) =>
      fireEvent(tree.getByTestId(`com.ariesbifold:id/${field}-input`), 'change', { nativeEvent: { text } })

    enter('documentNumber', '123456789')
    enter('firstName', 'Jane')
    enter('middleNames', 'Alex')
    enter('lastName', "o'brien-smith")
    // DateInput formats digits itself, so it listens on onChangeText rather than onChange
    fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '19900101')

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    expect(mockUpdateUserMetadata).toHaveBeenCalledWith({
      name: { first: 'JANE', middle: 'ALEX', last: "O'BRIEN-SMITH" },
    })
    expect(mockUpdateEvidenceDocumentNumber).toHaveBeenCalledWith(mockEvidenceType, '123456789')
  })

  it('pre-fills the name saved earlier, such as one read from a licence barcode', () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            userMetadata: { name: { first: 'JANE', middle: 'ALEX', last: 'DOE' } },
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    expect(tree.getByTestId('com.ariesbifold:id/firstName-input').props.value).toBe('JANE')
    expect(tree.getByTestId('com.ariesbifold:id/middleNames-input').props.value).toBe('ALEX')
    expect(tree.getByTestId('com.ariesbifold:id/lastName-input').props.value).toBe('DOE')
  })

  it('saves the name without touching the address, so one read from a licence barcode is kept', async () => {
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: {
            ...initialBCSCSecureState,
            cardProcess: CardProcess.NonBCSC,
            additionalEvidenceData: [{ evidenceType: mockEvidenceType, metadata: [] }],
            userMetadata: {
              address: {
                streetAddress: '123 Main St',
                city: 'Victoria',
                province: 'BC',
                postalCode: 'V8W 1A1',
                country: 'CA',
              },
            },
          },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: mockEvidenceType } } as never}
        />
      </BasicAppContext>
    )

    const enter = (field: string, text: string) =>
      fireEvent(tree.getByTestId(`com.ariesbifold:id/${field}-input`), 'change', { nativeEvent: { text } })

    enter('documentNumber', '123456789')
    enter('firstName', 'Jane')
    enter('lastName', 'Doe')
    fireEvent.changeText(tree.getByTestId('com.ariesbifold:id/birthDate-input'), '19900101')

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    expect(mockUpdateUserMetadata).toHaveBeenCalledWith({ name: { first: 'JANE', middle: '', last: 'DOE' } })
    // An address given as undefined would clear it: toHaveBeenCalledWith can't tell that from leaving it out
    expect(mockUpdateUserMetadata.mock.calls[0][0]).not.toHaveProperty('address')
  })

  it('applies the document mask to the normalized number, not the raw input', async () => {
    // An upper-case-only mask must not reject what will be submitted upper-cased anyway.
    const upperCaseMaskType = { ...mockEvidenceType, document_reference_input_mask: '^[A-Z]{2}[0-9]{6}$' }
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto },
        }}
      >
        <EvidenceIDCollectionScreen
          navigation={mockNavigation as never}
          route={{ params: { cardType: upperCaseMaskType } } as never}
        />
      </BasicAppContext>
    )

    fireEvent(tree.getByTestId('com.ariesbifold:id/documentNumber-input'), 'change', {
      nativeEvent: { text: ' ab123456 ' },
    })
    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/EvidenceIDCollectionContinue'))
    })

    expect(tree.queryByText('Please enter a valid document number')).toBeNull()
    expect(mockUpdateEvidenceDocumentNumber).toHaveBeenCalledWith(upperCaseMaskType, 'AB123456')
  })
})
