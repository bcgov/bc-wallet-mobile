import i18n from 'i18next'
import { AlertButton } from 'react-native'

export type AlertAction = AlertButton & { text: string }

// Default OK action - evaluated at call time to get current translation
export const getDefaultOkAction = (): AlertAction => ({
  text: i18n.t('Global.Okay'),
  onPress: () => {},
})

export const withAlert = <TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  alert: (error?: unknown) => void
) => {
  return async (...args: TArgs): Promise<TResult> => {
    try {
      return await fn(...args)
    } catch (error) {
      alert(error)
      throw error
    }
  }
}
