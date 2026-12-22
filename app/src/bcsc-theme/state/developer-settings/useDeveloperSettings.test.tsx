import { useDeveloperSettings } from '@/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { BCDispatchAction, BCState, initialState } from '@/store'
import * as environment from '@/utils/environment'
import { IASEnvironment } from '@/utils/environment'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'

const saved: BCState['developer'] = {
  environment: IASEnvironment.QA,
  enableProxy: true,
  enableAppToAppPersonFlow: false,
  remoteDebugging: { enabledAt: new Date('2026-01-01T00:00:00.000Z'), sessionId: 123456 },
}
const savedSettings = {
  environment: IASEnvironment.QA,
  proxyEnabled: true,
  appToAppPersonFlowEnabled: false,
  remoteLoggingSessionId: 123456,
}

const renderWithSettings = (developer: Partial<BCState['developer']> = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { settings: useDeveloperSettings(), dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ developer: { ...initialState.developer, ...developer } }}>
          {children}
        </BasicAppContext>
      ),
    }
  )

describe('useDeveloperSettings', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('returns the saved settings', () => {
    const { result } = renderWithSettings(saved)

    expect(result.current.settings).toMatchObject(savedSettings)
  })

  it('keeps every setting through an app reset', () => {
    const { result } = renderWithSettings(saved)

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC })
    })

    expect(result.current.settings).toMatchObject(savedSettings)
  })

  it('keeps the same object after an unrelated store change', () => {
    const { result } = renderWithSettings(saved)
    const before = result.current.settings

    act(() => {
      result.current.dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [true] })
    })

    expect(result.current.settings).toBe(before)
  })

  it('keeps the same writes after a setting changes', () => {
    const { result } = renderWithSettings({ enableProxy: false, enableAppToAppPersonFlow: false })
    const before = result.current.settings

    act(() => {
      before.updateProxy(true)
      before.updateAppToAppPersonFlow(true)
    })

    expect(result.current.settings).toMatchObject({ proxyEnabled: true, appToAppPersonFlowEnabled: true })
    expect(result.current.settings.updateProxy).toBe(before.updateProxy)
    expect(result.current.settings.updateAppToAppPersonFlow).toBe(before.updateAppToAppPersonFlow)
  })

  describe('environment', () => {
    it('returns the new environment after a switch', () => {
      const { result } = renderWithSettings({ environment: IASEnvironment.SIT })

      act(() => {
        result.current.settings.updateEnvironment(IASEnvironment.QA)
      })

      expect(result.current.settings.environment).toEqual(IASEnvironment.QA)
    })

    it('stays on production in the BC Services Card production app', () => {
      jest.spyOn(environment, 'isProductionBundle').mockReturnValue(true)
      const { result } = renderWithSettings({ environment: IASEnvironment.PROD })

      act(() => {
        result.current.settings.updateEnvironment(IASEnvironment.QA)
      })

      expect(result.current.settings.environment).toEqual(IASEnvironment.PROD)
    })
  })

  it('turns the ledger proxy on and off', () => {
    const { result } = renderWithSettings({ enableProxy: false })

    act(() => {
      result.current.settings.updateProxy(true)
    })
    expect(result.current.settings.proxyEnabled).toBe(true)

    act(() => {
      result.current.settings.updateProxy(false)
    })
    expect(result.current.settings.proxyEnabled).toBe(false)
  })

  it('turns the app-to-app person flow on and off', () => {
    const { result } = renderWithSettings({ enableAppToAppPersonFlow: false })

    act(() => {
      result.current.settings.updateAppToAppPersonFlow(true)
    })
    expect(result.current.settings.appToAppPersonFlowEnabled).toBe(true)

    act(() => {
      result.current.settings.updateAppToAppPersonFlow(false)
    })
    expect(result.current.settings.appToAppPersonFlowEnabled).toBe(false)
  })

  it('returns the recorded remote logging session until it is cleared', () => {
    const { result } = renderWithSettings()

    act(() => {
      result.current.settings.recordRemoteLoggingSession(654321)
    })
    expect(result.current.settings.remoteLoggingSessionId).toBe(654321)

    act(() => {
      result.current.settings.clearRemoteLoggingSession()
    })
    expect(result.current.settings.remoteLoggingSessionId).toBeUndefined()
  })
})
