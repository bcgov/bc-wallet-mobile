import { BCDispatchAction, BCState, initialState } from '@/store'
import { appLogger } from '@/utils/logger'
import { PersistentStorage, useStore } from '@bifold/core'
import { DidCommConnectionRecord } from '@credo-ts/didcomm'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { resetPinnedContactsForTests } from './pinned-contacts-store'
import { useContacts } from './useContacts'

const aContact = (fields: Partial<DidCommConnectionRecord> & { id: string }) => fields as DidCommConnectionRecord

// Seeding is kept in these helpers so a later storage swap changes only them
const PINS_KEY = 'PinnedContacts'
const seedSavedPins = (ids: string[]) => PersistentStorage.storeValueForKey(PINS_KEY, ids)
const fetchSavedPins = () => PersistentStorage.fetchValueForKey<string[]>(PINS_KEY)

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

const renderWithSavedPins = async (ids: string[]) => {
  await seedSavedPins(ids)
  return renderWithContacts()
}

// Toggles one pin, waits for the save to settle, then restarts with only the saved pins in hand
const toggleThenRestart = async (savedPins: string[], toggledId: string, expectedSavedPins: string[]) => {
  const first = await renderWithSavedPins(savedPins)
  act(() => {
    first.result.current.togglePin(toggledId)
  })
  first.unmount()
  await waitFor(async () => expect(await fetchSavedPins()).toEqual(expectedSavedPins))
  resetPinnedContactsForTests()
  return renderWithContacts()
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
      const { result } = await renderWithSavedPins(['contact-1', 'contact-2'])

      expect(result.current.isPinned('contact-1')).toBe(true)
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
      const { result } = await renderWithSavedPins(['contact-1', 'contact-2'])

      act(() => {
        result.current.togglePin('contact-1')
      })

      expect(result.current.isPinned('contact-1')).toBe(false)
      expect(result.current.isPinned('contact-2')).toBe(true)
    })

    it('keeps a new pin after the app restarts', async () => {
      const { result } = await toggleThenRestart([], 'contact-1', ['contact-1'])

      expect(result.current.isPinned('contact-1')).toBe(true)
    })

    it('keeps an unpin after the app restarts', async () => {
      const { result } = await toggleThenRestart(['contact-1', 'contact-2'], 'contact-1', ['contact-2'])

      expect(result.current.isPinned('contact-2')).toBe(true)
      expect(result.current.isPinned('contact-1')).toBe(false)
    })

    it('updates what a screen shows when another screen toggles a pin', async () => {
      const shown = renderHook(() => useContacts().isPinned('contact-1'), { wrapper: wrapperWithNames() })
      const other = await renderWithContacts()
      await act(async () => {})

      act(() => {
        other.result.current.togglePin('contact-1')
      })

      expect(shown.result.current).toBe(true)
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

    describe('saving and loading pins', () => {
      const spies: jest.SpyInstance[] = []

      afterEach(() => {
        spies.splice(0).forEach((spy) => spy.mockRestore())
      })

      const deferred = <T,>() => {
        let resolve: (value: T) => void = () => undefined
        const promise = new Promise<T>((done) => (resolve = done))
        return { promise, resolve }
      }

      it('reports a contact as not pinned after it is pinned and unpinned, including after a restart', async () => {
        const first = await renderWithContacts()

        act(() => {
          first.result.current.togglePin('contact-1')
        })
        act(() => {
          first.result.current.togglePin('contact-1')
        })

        expect(first.result.current.isPinned('contact-1')).toBe(false)
        first.unmount()
        await waitFor(async () => expect(await fetchSavedPins()).toEqual([]))
        resetPinnedContactsForTests()
        const { result } = await renderWithContacts()
        expect(result.current.isPinned('contact-1')).toBe(false)
      })

      it('shows a pin on a screen opened before the pin has finished saving', async () => {
        const save = deferred<void>()
        spies.push(jest.spyOn(PersistentStorage, 'storeValueForKey').mockReturnValueOnce(save.promise))
        const first = await renderWithContacts()
        act(() => {
          first.result.current.togglePin('contact-1')
        })
        first.unmount()

        const { result } = await renderWithContacts()

        expect(result.current.isPinned('contact-1')).toBe(true)
        await act(async () => save.resolve())
      })

      it('loads the saved pins once when several screens ask at the same time', async () => {
        const load = deferred<string[]>()
        const read = jest.spyOn(PersistentStorage, 'fetchValueForKey').mockReturnValueOnce(load.promise as never)
        spies.push(read)

        const list = await renderWithContacts()
        const details = await renderWithContacts()
        await act(async () => load.resolve(['contact-1']))

        expect(read).toHaveBeenCalledTimes(1)
        expect(list.result.current.isPinned('contact-1')).toBe(true)
        expect(details.result.current.isPinned('contact-1')).toBe(true)
      })

      it('keeps a pin on screen when its save fails, and restores the last saved pins after a restart', async () => {
        await seedSavedPins(['contact-1'])
        const first = await renderWithContacts()
        spies.push(jest.spyOn(PersistentStorage, 'storeValueForKey').mockRejectedValueOnce(new Error('disk full')))
        const warn = jest.spyOn(appLogger, 'warn').mockImplementation(() => undefined)
        spies.push(warn)

        act(() => {
          first.result.current.togglePin('contact-2')
        })
        await act(async () => {})

        expect(first.result.current.isPinned('contact-2')).toBe(true)
        expect(first.result.current.isPinned('contact-1')).toBe(true)
        expect(warn).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(warn.mock.calls)).not.toContain('contact-')

        first.unmount()
        resetPinnedContactsForTests()
        const { result } = await renderWithContacts()
        expect(result.current.isPinned('contact-1')).toBe(true)
        expect(result.current.isPinned('contact-2')).toBe(false)
      })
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
