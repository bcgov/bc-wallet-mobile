import { translationResources } from '@bifold/core'
import merge from 'lodash.merge'
import en from './en'

// NOTE: French and Portuguese (pt-BR) translations were removed in #<PR>. Restore them
// from that PR's parent commit (`git show <sha>^:app/src/localization/fr/index.ts`)
export const localization = merge({}, translationResources, {
  en: { translation: en },
})
