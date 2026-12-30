import { useVerificationReminders } from '@/bcsc-theme/hooks/useVerificationReminders'
import en from '@/localization/en'
import notifee from '@notifee/react-native'
import { act, renderHook } from '@testing-library/react-native'
import i18next, { TFunction } from 'i18next'
import { BasicAppContext } from '../../../__mocks__/helpers/app'

jest.mock('@notifee/react-native')

// The shared react-i18next mock returns keys, so the reminder text is checked against the real strings
let mockT: TFunction
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mockT }),
}))

const NOW = new Date('2026-06-01T08:00:00Z')
const DEADLINE = new Date('2026-06-08T08:00:00Z')
const LATER_DEADLINE = new Date('2026-06-15T08:00:00Z')

const TITLE = 'Finish verifying your identity'
const bodyFor = (date: string) => `Verify your identity to finish setting up the app by ${date}.`

const frenchFixture = {
  BCSC: {
    LocaleStringFormat: 'fr-CA',
    VerificationReminder: {
      Title: 'Finish verifying your identity (FR)',
      Body: 'Verify your identity to finish setting up the app by {{date}}. (FR)',
    },
  },
}

const createTrigger = notifee.createTriggerNotification as jest.Mock
const cancelTriggers = notifee.cancelTriggerNotifications as jest.Mock

const createdReminders = (): { id: string; title: string; body: string }[] =>
  createTrigger.mock.calls.map(([notification]) => notification)

const expectEveryReminderToRead = (title: string, body: string) => {
  expect(createTrigger).toHaveBeenCalled()
  for (const reminder of createdReminders()) {
    expect(reminder).toMatchObject({ title, body })
  }
}

const createTranslator = async (lng: string, translation: Record<string, unknown>): Promise<TFunction> => {
  const instance = i18next.createInstance()
  await instance.init({ lng, resources: { [lng]: { translation } }, showSupportNotice: false })
  return instance.t
}

const renderReminders = () => renderHook(() => useVerificationReminders(), { wrapper: BasicAppContext })

describe('useVerificationReminders', () => {
  let english: TFunction
  let french: TFunction

  beforeAll(async () => {
    english = await createTranslator('en', en)
    french = await createTranslator('fr', frenchFixture)
  })

  beforeEach(() => {
    mockT = english
    jest.useFakeTimers().setSystemTime(NOW)
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('schedules reminders that name the deadline', async () => {
    const { result } = renderReminders()

    await act(() => result.current.scheduleVerificationReminders(DEADLINE))

    expectEveryReminderToRead(TITLE, bodyFor('June 8, 2026'))
  })

  it('replaces the pending reminders when the deadline moves', async () => {
    const { result } = renderReminders()
    await act(() => result.current.scheduleVerificationReminders(DEADLINE))
    const ids = createdReminders().map(({ id }) => id)
    jest.clearAllMocks()

    await act(() => result.current.scheduleVerificationReminders(LATER_DEADLINE))

    expect(cancelTriggers).toHaveBeenCalledWith(expect.arrayContaining(ids))
    expect(cancelTriggers.mock.invocationCallOrder[0]).toBeLessThan(createTrigger.mock.invocationCallOrder[0])
    expectEveryReminderToRead(TITLE, bodyFor('June 15, 2026'))
  })

  it('cancels the reminders that scheduling creates', async () => {
    const { result } = renderReminders()
    await act(() => result.current.scheduleVerificationReminders(DEADLINE))
    const ids = createdReminders().map(({ id }) => id)
    jest.clearAllMocks()

    await act(() => result.current.cancelVerificationReminders())

    expect(cancelTriggers).toHaveBeenCalledTimes(1)
    expect([...cancelTriggers.mock.calls[0][0]].sort()).toEqual([...ids].sort())
    expect(createTrigger).not.toHaveBeenCalled()
  })

  it('does not reject when pending reminders cannot be cancelled', async () => {
    const { result } = renderReminders()

    cancelTriggers.mockRejectedValueOnce(new Error('cancel failed'))
    await expect(result.current.cancelVerificationReminders()).resolves.toBeUndefined()

    cancelTriggers.mockRejectedValueOnce(new Error('cancel failed'))
    await expect(result.current.scheduleVerificationReminders(DEADLINE)).resolves.toBeUndefined()

    expect(cancelTriggers).toHaveBeenCalledTimes(2)
  })

  it('does not reject when a reminder cannot be created', async () => {
    const { result } = renderReminders()
    createTrigger.mockRejectedValueOnce(new Error('create failed'))

    await expect(result.current.scheduleVerificationReminders(DEADLINE)).resolves.toBeUndefined()

    expect(createTrigger).toHaveBeenCalled()
  })

  // BCSC ships English only; swapping in the French fixture stands in for a language change
  it('writes the next reminders in the new language after a language change', async () => {
    const { result, rerender } = renderReminders()
    const { cancelVerificationReminders } = result.current

    mockT = french
    rerender({})
    await act(() => result.current.scheduleVerificationReminders(DEADLINE))

    expectEveryReminderToRead(
      'Finish verifying your identity (FR)',
      'Verify your identity to finish setting up the app by 8 juin 2026. (FR)'
    )
    expect(result.current.cancelVerificationReminders).toBe(cancelVerificationReminders)
  })

  it('keeps the same functions across renders', () => {
    const { result, rerender } = renderReminders()
    const first = result.current

    rerender({})

    expect(result.current).toBe(first)
  })
})
