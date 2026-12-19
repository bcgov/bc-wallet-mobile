import { resetPinnedContactsForTests } from '@/bcsc-theme/features/contacts/services/usePinnedContacts'
import { BCDispatchAction, BCState, initialState } from '@/store'
import { PersistentStorage, useStore } from '@bifold/core'
import { DidCommConnectionRecord } from '@credo-ts/didcomm'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { useContacts } from './useContacts'

const aContact = (fields: Partial<DidCommConnectionRecord> & { id: string }) => fields as DidCommConnectionRecord

// Seeding is kept in these helpers so a later storage swap changes only them
const PINS_KEY = 'PinnedContacts'
const seedSavedPins = (ids: string[]) => PersistentStorage.storeValueForKey(PINS_KEY, ids)
const savedPins = () => PersistentStorage.fetchValueForKey<string[]>(PINS_KEY)

const wrapperWithNames = (alternateContactNames: Record<string, string> = {}) => {
  const Wrapper = ({ children }: PropsWithChildren) => (
    <BasicAppContext initialStateOverride={{ preferences: { ...initialState.preferences, alternateContactNames } }}>
      {children}
    </BasicAppContext>
  )
  return Wrapper
}

// Settles the first load of pins inside act, so no test ends with a pending update
const renderWithContacts = async (alternateContactNames: Record<string, string> = {}) => {
  const rendered = renderHook(() => useContacts(), { wrapper: wrapperWithNames(alternateContactNames) })
  await act(async () => {})
  return rendered
}

// Waits for pin saves to settle, then discards the in-memory pins so the next render reads the saved ones
const restartApp = async (expectedSavedPins: string[]) => {
  await waitFor(async () => expect(await savedPins()).toEqual(expectedSavedPins))
  resetPinnedContactsForTests()
}

describe('useContacts', () => {
  beforeEach(() => {
    AsyncStorage.removeItem(PINS_KEY)
    resetPinnedContactsForTests()
  })

  describe('contact names', () => {
    it('returns the name the user gave a contact', async () => {
      const { result } = await renderWithContacts({ 'contact-1': 'Alex' })

      expect(result.current.getContactName(aContact({ id: 'contact-1', theirLabel: 'Their Label' }))).toBe('Alex')
    })

    it.each([
      ['the contact label', { id: 'contact-2', theirLabel: 'Their Label', alias: 'An Alias' }, 'Their Label'],
      ['the alias', { id: 'contact-2', alias: 'An Alias' }, 'An Alias'],
      ['the ID', { id: 'contact-2' }, 'contact-2'],
    ])('returns %s when the user has not named the contact', async (_fallback, contact, expected) => {
      const { result } = await renderWithContacts({ 'contact-1': 'Alex' })

      expect(result.current.getContactName(aContact(contact))).toBe(expected)
    })

    it('returns an empty name when there is no contact', async () => {
      const { result } = await renderWithContacts({ 'contact-1': 'Alex' })

      expect(result.current.getContactName(undefined)).toBe('')
    })

    it('returns the contact label when the store has no saved names at all', async () => {
      const { result } = await renderWithContacts(undefined as never)

      expect(result.current.getContactName(aContact({ id: 'contact-1', theirLabel: 'Their Label' }))).toBe(
        'Their Label'
      )
    })

    it('returns the new name as soon as a contact is renamed', async () => {
      const { result } = await renderWithContacts()
      const contact = aContact({ id: 'contact-1', theirLabel: 'Their Label' })

      act(() => {
        result.current.renameContact('contact-1', 'Alex')
      })

      expect(result.current.getContactName(contact)).toBe('Alex')
    })

    it('keeps the name of another contact when one is renamed', async () => {
      const { result } = await renderWithContacts({ 'contact-1': 'Alex' })

      act(() => {
        result.current.renameContact('contact-2', 'Sam')
      })

      expect(result.current.getContactName(aContact({ id: 'contact-1' }))).toBe('Alex')
      expect(result.current.getContactName(aContact({ id: 'contact-2' }))).toBe('Sam')
    })

    it('replaces the earlier name when a contact is renamed again', async () => {
      const { result } = await renderWithContacts({ 'contact-1': 'Alex' })

      act(() => {
        result.current.renameContact('contact-1', 'Alexandra')
      })

      expect(result.current.getContactName(aContact({ id: 'contact-1' }))).toBe('Alexandra')
    })
  })

  describe('pinned contacts', () => {
    it('reports no contact as pinned when none is saved', async () => {
      const { result } = await renderWithContacts()

      expect(result.current.isPinned('contact-1')).toBe(false)
    })

    it('reports contacts pinned before this change as pinned', async () => {
      await seedSavedPins(['contact-1', 'contact-2'])
      const { result } = await renderWithContacts()

      await waitFor(() => expect(result.current.isPinned('contact-1')).toBe(true))
      expect(result.current.isPinned('contact-2')).toBe(true)
      expect(result.current.isPinned('contact-3')).toBe(false)
    })

    it('reports a contact as pinned as soon as it is pinned', async () => {
      const { result } = await renderWithContacts()

      act(() => {
        result.current.togglePin('contact-1')
      })

      expect(result.current.isPinned('contact-1')).toBe(true)
    })

    it('reports a pinned contact as not pinned once it is unpinned', async () => {
      await seedSavedPins(['contact-1', 'contact-2'])
      const { result } = await renderWithContacts()
      await waitFor(() => expect(result.current.isPinned('contact-1')).toBe(true))

      act(() => {
        result.current.togglePin('contact-1')
      })

      expect(result.current.isPinned('contact-1')).toBe(false)
      expect(result.current.isPinned('contact-2')).toBe(true)
    })

    it('keeps a new pin after the app restarts', async () => {
      const first = await renderWithContacts()
      act(() => {
        first.result.current.togglePin('contact-1')
      })
      first.unmount()
      await restartApp(['contact-1'])

      const { result } = await renderWithContacts()

      await waitFor(() => expect(result.current.isPinned('contact-1')).toBe(true))
    })

    it('keeps an unpin after the app restarts', async () => {
      await seedSavedPins(['contact-1', 'contact-2'])
      const first = await renderWithContacts()
      await waitFor(() => expect(first.result.current.isPinned('contact-1')).toBe(true))
      act(() => {
        first.result.current.togglePin('contact-1')
      })
      first.unmount()
      await restartApp(['contact-2'])

      const { result } = await renderWithContacts()

      await waitFor(() => expect(result.current.isPinned('contact-2')).toBe(true))
      expect(result.current.isPinned('contact-1')).toBe(false)
    })

    it('agrees across screens when one of them toggles a pin', async () => {
      const list = await renderWithContacts()
      const details = await renderWithContacts()

      act(() => {
        details.result.current.togglePin('contact-1')
      })

      expect(list.result.current.isPinned('contact-1')).toBe(true)
      expect(details.result.current.isPinned('contact-1')).toBe(true)
    })
  })

  it('keeps the returned object when an unrelated store field changes', async () => {
    const { result } = renderHook(() => ({ contacts: useContacts(), dispatch: useStore<BCState>()[1] }), {
      wrapper: wrapperWithNames({ 'contact-1': 'Alex' }),
    })
    await act(async () => {})
    const before = result.current.contacts

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.SET_INSTALL_ID, payload: ['install-id'] })
    })

    expect(result.current.contacts).toBe(before)
  })
})
