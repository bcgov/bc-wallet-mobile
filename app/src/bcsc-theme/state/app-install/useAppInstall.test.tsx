import { useAppInstall } from '@/bcsc-theme/state/app-install/useAppInstall'
import { BCDispatchAction, BCSCState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

// The mocked running build is 4.0.0 (142), see __mocks__/react-native-device-info.ts
const runningBuild = { version: '4.0.0', build: '142' }
const previousBuild = { version: '3.9.0', build: '100' }

const renderWithInstall = (bcsc: Partial<BCSCState> = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { install: useAppInstall(), dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...bcsc } }}>{children}</BasicAppContext>
      ),
    }
  )

describe('useAppInstall', () => {
  it('returns the saved install details', () => {
    const { result } = renderWithInstall({
      installId: 'install-id',
      appBuildHistory: [runningBuild, previousBuild],
      registeredBuild: previousBuild,
    })

    expect(result.current.install.installId).toBe('install-id')
    expect(result.current.install.buildHistory).toEqual([runningBuild, previousBuild])
    expect(result.current.install.registeredBuild).toEqual(previousBuild)
  })

  it('returns a new install ID once it is saved', () => {
    const { result } = renderWithInstall()

    act(() => {
      result.current.install.updateInstallId('new-install-id')
    })

    expect(result.current.install.installId).toBe('new-install-id')
  })

  it('returns the running build as registered once it is recorded', () => {
    const { result } = renderWithInstall({ registeredBuild: previousBuild })

    act(() => {
      result.current.install.registerCurrentBuild()
    })

    expect(result.current.install.registeredBuild).toEqual(runningBuild)
  })

  it('keeps the install ID and build history through an app reset, but not the registered build', () => {
    const { result } = renderWithInstall({
      installId: 'install-id',
      appBuildHistory: [runningBuild, previousBuild],
      registeredBuild: runningBuild,
    })

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC })
    })

    expect(result.current.install.installId).toBe('install-id')
    expect(result.current.install.buildHistory).toEqual([runningBuild, previousBuild])
    expect(result.current.install.registeredBuild).toBeUndefined()
  })
})
