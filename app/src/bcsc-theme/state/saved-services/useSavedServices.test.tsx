import { useSavedServices } from '@/bcsc-theme/state/saved-services/useSavedServices'
import { initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const renderWithSavedServices = (savedServices: string[]) =>
  renderHook(() => useSavedServices(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, savedServices } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useSavedServices', () => {
  it('returns the saved services from the store', () => {
    const { result } = renderWithSavedServices(['service-1', 'service-2'])

    expect(result.current.savedServices).toEqual(['service-1', 'service-2'])
  })

  it('reports a saved service as bookmarked', () => {
    const { result } = renderWithSavedServices(['service-1'])

    expect(result.current.isBookmarked('service-1')).toBe(true)
  })

  it('reports an unsaved service as not bookmarked', () => {
    const { result } = renderWithSavedServices(['service-1'])

    expect(result.current.isBookmarked('service-2')).toBe(false)
  })

  it('bookmarks a service that is not saved', async () => {
    const { result } = renderWithSavedServices(['service-1'])

    await act(async () => result.current.toggleBookmark('service-2'))

    expect(result.current.isBookmarked('service-2')).toBe(true)
    expect(result.current.savedServices).toEqual(['service-1', 'service-2'])
  })

  it('removes the bookmark from a saved service', async () => {
    const { result } = renderWithSavedServices(['service-1', 'service-2'])

    await act(async () => result.current.toggleBookmark('service-1'))

    expect(result.current.isBookmarked('service-1')).toBe(false)
    expect(result.current.savedServices).toEqual(['service-2'])
  })

  it('restores the original state when toggled twice', async () => {
    const { result } = renderWithSavedServices(['service-1'])

    await act(async () => result.current.toggleBookmark('service-2'))
    await act(async () => result.current.toggleBookmark('service-2'))

    expect(result.current.savedServices).toEqual(['service-1'])
  })
})
