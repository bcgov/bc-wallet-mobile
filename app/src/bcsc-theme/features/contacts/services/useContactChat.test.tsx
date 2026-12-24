import { useContacts } from '@/bcsc-theme/state/contacts/useContacts'
import { initialState } from '@/store'
import { DidCommBasicMessageRole } from '@credo-ts/didcomm'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../../__mocks__/helpers/app'
import { ChatNavigation } from './chat-items'
import { useContactChat } from './useContactChat'

const mockUseConnectionById = jest.fn()
const mockUseBasicMessages = jest.fn()

jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgent: () => ({ agent: undefined }),
}))

jest.mock('@bifold/react-hooks', () => ({
  ...jest.requireActual('@bifold/react-hooks'),
  useConnectionById: (id: string) => mockUseConnectionById(id),
  useBasicMessagesByConnectionId: (id: string) => mockUseBasicMessages(id),
  useCredentialsByConnectionId: () => [],
  useProofsByConnectionId: () => [],
}))

const connection = { id: 'conn-1', theirLabel: 'Acme Corp', createdAt: new Date(0) }
const receivedMessage = {
  id: 'msg-1',
  content: 'Hello there',
  role: DidCommBasicMessageRole.Receiver,
  createdAt: new Date(1000),
  sentTime: new Date(1000).toISOString(),
}

const renderChat = async (alternateContactNames: Record<string, string> = {}) => {
  const wrapper = ({ children }: PropsWithChildren) => (
    <BasicAppContext initialStateOverride={{ preferences: { ...initialState.preferences, alternateContactNames } }}>
      {children}
    </BasicAppContext>
  )
  const rendered = renderHook(
    () => ({ chat: useContactChat('conn-1', {} as unknown as ChatNavigation), contacts: useContacts() }),
    {
      wrapper,
    }
  )
  // The contacts hook starts loading saved pins on first use; let that settle inside act
  await act(async () => {})
  return rendered
}

const theirMessageName = (items: { kind: string; user: { name?: string } }[]) =>
  items.find((item) => item.kind === 'text')?.user.name

describe('useContactChat', () => {
  beforeEach(() => {
    mockUseConnectionById.mockReset().mockReturnValue(connection)
    mockUseBasicMessages.mockReset().mockReturnValue([receivedMessage])
  })

  it('names the contact with the name the user gave it, in the title and on their messages', async () => {
    const { result } = await renderChat({ 'conn-1': 'Sam' })

    expect(result.current.chat.theirLabel).toBe('Sam')
    expect(theirMessageName(result.current.chat.items)).toBe('Sam')
  })

  it('names the contact with its label when the user has not named it', async () => {
    const { result } = await renderChat()

    expect(result.current.chat.theirLabel).toBe('Acme Corp')
    expect(theirMessageName(result.current.chat.items)).toBe('Acme Corp')
  })

  it('shows a new name while the chat is open', async () => {
    const { result } = await renderChat()

    act(() => {
      result.current.contacts.renameContact('conn-1', 'Sam')
    })

    expect(result.current.chat.theirLabel).toBe('Sam')
    expect(theirMessageName(result.current.chat.items)).toBe('Sam')
  })

  it('has no name, still lists the messages and has no connected item when the connection is missing', async () => {
    mockUseConnectionById.mockReturnValue(undefined)

    const { result } = await renderChat({ 'conn-1': 'Sam' })

    expect(result.current.chat.theirLabel).toBe('')
    expect(result.current.chat.items.map((item) => item.kind)).toEqual(['text'])
  })
})
