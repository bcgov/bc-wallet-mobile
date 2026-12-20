import { CredentialNotificationRecord } from '@/hooks/notifications'
import { initialState } from '@/store'
import { act, render, screen } from '@testing-library/react-native'
import React from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import CredentialNotification from './CredentialNotification'

const mockUseConnectionById = jest.fn()
const mockUseBasicMessages = jest.fn()

jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgent: () => ({ agent: undefined }),
}))

jest.mock('@bifold/react-hooks', () => ({
  ...jest.requireActual('@bifold/react-hooks'),
  useConnectionById: (id: string) => mockUseConnectionById(id),
  useBasicMessages: () => mockUseBasicMessages(),
}))

jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  parsedSchema: () => ({ name: 'Student Card', version: '1.2' }),
}))

jest.mock('@/hooks/useDeclineCredentialOffer', () => ({ useDeclineCredentialOffer: () => jest.fn() }))
jest.mock('@/hooks/useDeclineProofRequest', () => ({ useDeclineProofRequest: () => jest.fn() }))

// The real translations are not loaded in tests; this keeps the interpolated values visible
jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) => (values ? `${key}:${Object.values(values).join('|')}` : key),
  }),
}))

jest.mock('./NotificationCard', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports -- jest.mock factories are hoisted above imports, so they must require React
  const ReactInFactory = require('react')
  return {
    __esModule: true,
    default: ({ title, description }: { title: string; description: string }) =>
      ReactInFactory.createElement(
        'View',
        null,
        ReactInFactory.createElement('Text', { testID: 'title' }, title),
        ReactInFactory.createElement('Text', { testID: 'description' }, description)
      ),
    NotificationCardStatus: { Read: 'read', Unread: 'unread', Attention: 'attention', Warning: 'warning' },
  }
})

const noMetadata = { get: () => undefined, set: jest.fn() }
const baseRecord = { connectionId: 'conn-1', createdAt: new Date(0), metadata: noMetadata }

const basicMessage = { ...baseRecord, type: 'BasicMessageRecord', id: 'msg-1', content: 'Hello there' }
const credentialOffer = { ...baseRecord, type: 'CredentialRecord', id: 'cred-1' }
const proofRequest = { ...baseRecord, type: 'ProofRecord', id: 'proof-1', state: 'request-received' }

const renderNotification = async (notification: unknown, alternateContactNames: Record<string, string> = {}) => {
  render(
    <BasicAppContext initialStateOverride={{ preferences: { ...initialState.preferences, alternateContactNames } }}>
      <CredentialNotification notification={notification as CredentialNotificationRecord} />
    </BasicAppContext>
  )
  await act(async () => {})
}

const text = (testID: string) => screen.getByTestId(testID).props.children

describe('CredentialNotification contact names', () => {
  beforeEach(() => {
    mockUseConnectionById.mockReset().mockReturnValue({ id: 'conn-1', theirLabel: 'Acme Corp' })
    mockUseBasicMessages.mockReset().mockReturnValue({ records: [basicMessage] })
  })

  describe('message', () => {
    it('is titled with the name the user gave the contact', async () => {
      await renderNotification(basicMessage, { 'conn-1': 'Sam' })

      expect(text('title')).toBe('Sam')
    })

    it('is titled with the contact label when the user has not named the contact', async () => {
      await renderNotification(basicMessage)

      expect(text('title')).toBe('Acme Corp')
    })

    it('uses the generic title when the connection is missing', async () => {
      mockUseConnectionById.mockReturnValue(undefined)

      await renderNotification(basicMessage, { 'conn-1': 'Sam' })

      expect(text('title')).toBe('Notification.BasicMessage.Title')
    })
  })

  describe('credential offer', () => {
    it('names the contact the user gave', async () => {
      await renderNotification(credentialOffer, { 'conn-1': 'Sam' })

      expect(text('description')).toBe('Notification.CredentialOffer.Description:Sam|Student Card v1.2')
    })

    it('shows only the credential name when the connection is missing', async () => {
      mockUseConnectionById.mockReturnValue(undefined)

      await renderNotification(credentialOffer, { 'conn-1': 'Sam' })

      expect(text('description')).toBe('Student Card v1.2')
    })
  })

  describe('proof request', () => {
    it('names the contact the user gave', async () => {
      await renderNotification(proofRequest, { 'conn-1': 'Sam' })

      expect(text('description')).toBe('Notification.ProofRequest.Description:Sam')
    })

    it('uses the generic wording when the connection is missing', async () => {
      mockUseConnectionById.mockReturnValue(undefined)

      await renderNotification(proofRequest, { 'conn-1': 'Sam' })

      expect(text('description')).toBe('Notification.ProofRequest.DefaultDescription')
    })
  })
})
