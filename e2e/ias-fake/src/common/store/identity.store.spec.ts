import { TestUsers } from '../../../../src/constants.js'
import { SEED_IDENTITIES } from './identity.store.js'

const compact = (date: string) => date.replaceAll('-', '')

describe('SEED_IDENTITIES', () => {
  it.each(Object.values(TestUsers).map((user) => [user.firstName, user] as const))(
    'has the card and birthdate of the e2e test user %s',
    (firstName, user) => {
      const seed = SEED_IDENTITIES.find((identity) => identity.givenName === firstName)
      expect(seed?.familyName).toBe(user.lastName)
      expect(seed?.csn ?? 'N/A').toBe(user.cardSerial)
      expect(compact(seed?.birthdate ?? '')).toBe(user.dob)
    }
  )
})
