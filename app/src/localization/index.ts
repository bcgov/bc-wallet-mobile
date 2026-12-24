import { translationResources } from '@bifold/core'
import merge from 'lodash.merge'
import en from './en'

// NOTE: French and Portuguese (pt-BR) translations were removed in #5457. Restore them
// from the commit before it (`git show 136c2b6c:app/src/localization/fr/index.ts`)
export const localization = merge({}, translationResources, {
  en: { translation: en },
})
