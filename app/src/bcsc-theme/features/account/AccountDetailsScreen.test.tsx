import { BCSCAccount, useBCSCAccount } from '@/bcsc-theme/contexts/BCSCAccountContext'
import { makeJwt, UNEXPIRED_JWT } from '@/bcsc-theme/utils/__fixtures__/jwt'
import { BCSCEvent } from '@/bcsc-theme/utils/id-token'
import { BCState, initialBCSCSecureState, initialBCSCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { render, waitFor, within } from '@testing-library/react-native'
import moment from 'moment'
import React from 'react'
import AccountDetailsScreen from './AccountDetailsScreen'

jest.mock('@/bcsc-theme/contexts/BCSCAccountContext')

const mockGetBCSCClientMetadata = jest.fn()
jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: jest.fn(() => ({ metadata: { getBCSCClientMetadata: mockGetBCSCClientMetadata } })),
}))

jest.mock('@/bcsc-theme/hooks/useQuickLoginUrl', () => ({
  useQuickLoginURL: jest.fn(() => jest.fn()),
}))

const EXPIRED = 'BCSC.AccountExpired.StaticBannerTitle'
const DATE_FORMAT = 'MMMM D, YYYY'
const MALFORMED_EXPIRY = 'not a date'

const FUTURE = moment().add(400, 'days')
const YESTERDAY = moment().subtract(1, 'day')

const makeAccount = (expiry: moment.Moment | null): BCSCAccount =>
  ({
    fullname_formatted: 'Brule, Steve John',
    picture: null,
    card_expiry: expiry ? expiry.format(DATE_FORMAT) : MALFORMED_EXPIRY,
    account_expiration_date: expiry ? expiry.toDate() : new Date(NaN),
  }) as BCSCAccount

const makeCredentialMetadata = (bcscEvent: BCSCEvent) => ({
  fullName: 'Steve John Brule',
  bcscEvent,
  bcscReason: '',
  deviceCount: 1,
  deviceLimit: 5,
  cardType: 'BC Services Card',
  lastUpdated: 0,
})

let navigation: ReturnType<typeof useNavigation>

const PAST_TOKEN = makeJwt({ exp: moment().subtract(1, 'day').unix() })

interface Scenario {
  hasCredentialRecord: boolean
  refreshToken?: string
  bcscEvent?: BCSCEvent
}

const renderScreen = async (account: BCSCAccount, { hasCredentialRecord, refreshToken, bcscEvent }: Scenario) => {
  jest.mocked(useBCSCAccount).mockReturnValue({ account, isLoadingAccount: false, refreshAccount: jest.fn() })

  const initialStateOverride: Partial<BCState> = {
    bcscSecure: { ...initialBCSCSecureState, hasCredentialRecord, refreshToken: refreshToken ?? UNEXPIRED_JWT },
    ...(bcscEvent && { bcsc: { ...initialBCSCState, credentialMetadata: makeCredentialMetadata(bcscEvent) } }),
  }

  const tree = render(
    <BasicAppContext initialStateOverride={initialStateOverride}>
      <AccountDetailsScreen navigation={navigation as never} />
    </BasicAppContext>
  )

  // The button enables once the client metadata loader settles; waiting keeps its state update inside the test
  await waitFor(() => expect(tree.getByTestId(testIdWithKey(TestIds.main.accountDetails.seeFullDetails))).toBeEnabled())

  return tree
}

const expectExpiry = (tree: Awaited<ReturnType<typeof renderScreen>>, expected: string) =>
  expect(
    within(tree.getByTestId(testIdWithKey(TestIds.main.accountDetails.appExpiryField))).getByText(expected)
  ).toBeTruthy()

describe('AccountDetailsScreen expiry', () => {
  beforeEach(() => {
    navigation = useNavigation()
    mockGetBCSCClientMetadata.mockResolvedValue({ client_ref_id: 'bcsc-account' })
  })

  describe('shows Expired when the shared expiry rule says so, even with a future date', () => {
    it.each([
      ['the server expired the card', { hasCredentialRecord: true, bcscEvent: BCSCEvent.Expire }],
      ['the server cancelled the card', { hasCredentialRecord: true, bcscEvent: BCSCEvent.Cancel }],
      ['the refresh token expired', { hasCredentialRecord: true, refreshToken: PAST_TOKEN }],
    ] as [string, Scenario][])('%s', async (_name, scenario) => {
      const tree = await renderScreen(makeAccount(FUTURE), scenario)

      expectExpiry(tree, EXPIRED)
    })
  })

  it('shows Expired once the date has passed', async () => {
    const tree = await renderScreen(makeAccount(YESTERDAY), { hasCredentialRecord: true })

    expectExpiry(tree, EXPIRED)
  })

  it('shows the date for an active card', async () => {
    const account = makeAccount(FUTURE)
    const tree = await renderScreen(account, { hasCredentialRecord: true })

    expectExpiry(tree, account.card_expiry)
  })

  it('shows the date when setup is not finished, even once the date has passed', async () => {
    const account = makeAccount(YESTERDAY)
    const tree = await renderScreen(account, { hasCredentialRecord: false })

    expectExpiry(tree, account.card_expiry)
  })

  describe('with a date that cannot be parsed', () => {
    it('shows the date as received when nothing says the card expired', async () => {
      const tree = await renderScreen(makeAccount(null), { hasCredentialRecord: true })

      expectExpiry(tree, MALFORMED_EXPIRY)
    })

    it('shows Expired when the server expired the card', async () => {
      const tree = await renderScreen(makeAccount(null), { hasCredentialRecord: true, bcscEvent: BCSCEvent.Expire })

      expectExpiry(tree, EXPIRED)
    })
  })
})
