import type { Resettable } from './resettable.js'

export interface IdentityAddress {
  streetAddress: string
  locality: string
  region: string
  postalCode: string
  country: string
}

/** Wire values are the IAS test API's `CardType`, so `POST /accounts` maps straight onto this. */
export enum CardType {
  Combo = 'COMBO',
  Standalone = 'STANDALONE',
  NonPhoto = 'NONPHOTO',
  NA = 'NA',
}

export enum CardStatus {
  Activated = 'Activated',
  Suspended = 'Suspended',
  Deactivated = 'Deactivated',
}

export type CardIssueEvent = 'Renewal' | 'Replace'

/** Set by the test API; absent on a seed persona, which has an Activated card and no expiry. */
export interface CardState {
  /** Absent means Activated. */
  status?: CardStatus
  /** ISO date, YYYY-MM-DD. */
  expiry?: string
  /** The latest renew or replace, which the id_token reports as `bcsc_event`. */
  issueEvent?: { type: CardIssueEvent; at: Date }
  /** The address as issued on the card; an address update changes the account's, not this. */
  printedAddress?: IdentityAddress
  printedGivenNames?: [second?: string, third?: string]
  /** Earlier serials of this card, each with the event of the card that replaced it. */
  supersededSerials?: { csn: string; event: CardIssueEvent }[]
}

/** A synthetic test persona; never real personal data. */
export interface Identity {
  id: string
  cardType: CardType
  /** BC Services Card serial number; absent for `CardType.NA`. */
  csn?: string
  /** ISO date, YYYY-MM-DD. */
  birthdate: string
  givenName: string
  familyName: string
  middleNames?: string
  /** ICBC gender code as on the card: M, F, X or U. */
  gender?: string
  address: IdentityAddress
  /** Unmasked. Only a test's seed sets it; a registration's confirmed address wins. */
  verifiedEmail?: string
  /** Space-delimited. Absent means the device authorization default. */
  verificationOptions?: string
  card?: CardState
}

const address: IdentityAddress = {
  streetAddress: '1 Fake Street',
  locality: 'Victoria',
  region: 'BC',
  postalCode: 'V8W 0A0',
  country: 'CA',
}

// CSNs and birthdates must equal TestUsers in ../../../../src/constants.ts, which the e2e scan cards are rendered from; identity.store.spec.ts checks it.
export const SEED_IDENTITIES: readonly Identity[] = [
  {
    id: 'shaggy',
    cardType: CardType.Standalone,
    csn: 'C42606379',
    birthdate: '1998-11-14',
    givenName: 'Shaggy',
    familyName: 'Rogers',
    // The app's verified-photo journey taps live call unguarded, so Shaggy offers it.
    verificationOptions: 'video_call back_check counter',
    address: { ...address },
  },
  {
    id: 'velma',
    cardType: CardType.Combo,
    csn: 'C82643367',
    birthdate: '1995-12-17',
    givenName: 'Velma',
    familyName: 'Dinkley',
    address: { ...address },
  },
  {
    id: 'daphne',
    cardType: CardType.NonPhoto,
    csn: 'C26444539',
    birthdate: '1980-09-22',
    givenName: 'Daphne',
    familyName: 'Blake',
    address: { ...address },
  },
  {
    id: 'fred',
    cardType: CardType.NA,
    birthdate: '1968-09-18',
    givenName: 'Fred',
    familyName: 'Jones',
    address: { ...address },
  },
  {
    id: 'scrappy',
    cardType: CardType.Standalone,
    csn: 'C30397560',
    birthdate: '2020-01-01',
    givenName: 'Scrappy',
    familyName: 'Doo',
    // The app's under-12 journey is in-person only.
    verificationOptions: 'counter',
    address: { ...address },
  },
]

export abstract class IdentityStore implements Resettable {
  abstract get(id: string): Identity | undefined
  abstract getByCsn(csn: string): Identity | undefined
  abstract list(): Identity[]
  abstract save(identity: Identity): void
  abstract resetAll(): void
  abstract reset(clientId: string): void
}

export class InMemoryIdentityStore extends IdentityStore {
  private readonly identities = new Map<string, Identity>()

  constructor() {
    super()
    this.resetAll()
  }

  get(id: string) {
    return this.identities.get(id)
  }

  getByCsn(csn: string) {
    return this.list().find((identity) => identity.csn === csn)
  }

  list() {
    return [...this.identities.values()]
  }

  save(identity: Identity) {
    this.identities.set(identity.id, identity)
  }

  resetAll() {
    this.identities.clear()
    for (const identity of SEED_IDENTITIES) {
      this.identities.set(identity.id, structuredClone(identity))
    }
  }

  // Personas are shared by every client, so there is no per-client state to drop.
  reset(_clientId: string) {}
}
