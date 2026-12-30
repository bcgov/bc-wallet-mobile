import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCAccountType, BCSCCardType, CredentialInfo } from 'react-native-bcsc-core'
import { createMinimalCredential, createVerifiedCredential, isCredentialDeactivated } from './bcsc-credential'
import { BCSCEvent, BCSCReason } from './id-token'

describe('createMinimalCredential', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(1700000000000)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('should create a credential with required fields', () => {
    const credential = createMinimalCredential('https://issuer.example.com', 'user-123')

    expect(credential).toEqual({
      issuer: 'https://issuer.example.com',
      subject: 'user-123',
      label: 'BC Services Card',
      created: 1700000000,
      bcscEvent: 'Authorization',
      bcscReason: 'Approved by Agent',
      cardType: undefined,
      accountType: undefined,
      lastUsed: 1700000000,
      updatedDate: 1700000000,
    })
  })

  it('should set bcscEvent to Authorization', () => {
    const credential = createMinimalCredential('https://issuer.example.com', 'user-123')
    expect(credential.bcscEvent).toBe(BCSCEvent.Authorization)
  })

  it('should set bcscReason to Approved by Agent', () => {
    const credential = createMinimalCredential('https://issuer.example.com', 'user-123')
    expect(credential.bcscReason).toBe(BCSCReason.ApprovedByAgent)
  })

  it('should include optional cardType and accountType when provided', () => {
    const credential = createMinimalCredential(
      'https://issuer.example.com',
      'user-123',
      BCSCCardType.PhotoCard,
      BCSCAccountType.PhotoCard
    )

    expect(credential.cardType).toBe(BCSCCardType.PhotoCard)
    expect(credential.accountType).toBe(BCSCAccountType.PhotoCard)
  })

  it('should set timestamps as unix seconds', () => {
    const credential = createMinimalCredential('https://issuer.example.com', 'user-123')

    expect(credential.created).toBe(1700000000)
    expect(credential.lastUsed).toBe(1700000000)
    expect(credential.updatedDate).toBe(1700000000)
  })
})

describe('createVerifiedCredential', () => {
  it.each([
    [CardProcess.BCSCPhoto, BCSCCardType.PhotoCard, BCSCAccountType.PhotoCard],
    [CardProcess.BCSCNonPhoto, BCSCCardType.NonPhotoCard, BCSCAccountType.NonPhotoCard],
    [CardProcess.NonBCSC, BCSCCardType.NonBcsc, BCSCAccountType.NoBcscCard],
  ])('types the credential for the %s process', (cardProcess, cardType, accountType) => {
    const credential = createVerifiedCredential('https://issuer.example.com', 'client-123', cardProcess)

    expect(credential).toMatchObject({
      issuer: 'https://issuer.example.com',
      subject: 'client-123',
      bcscEvent: BCSCEvent.Authorization,
      cardType,
      accountType,
    })
  })

  it('records an unknown process as a non-BCSC card (e.g. a device set up by account transfer)', () => {
    const credential = createVerifiedCredential('https://issuer.example.com', 'client-123', undefined)

    expect(credential.cardType).toBe(BCSCCardType.NonBcsc)
    expect(credential.accountType).toBe(BCSCAccountType.NoBcscCard)
  })
})

describe('isCredentialDeactivated', () => {
  const baseCredential: CredentialInfo = {
    issuer: 'https://issuer.example.com',
    subject: 'user-123',
    label: 'BC Services Card',
    created: 1700000000,
    bcscEvent: BCSCEvent.Authorization,
    bcscReason: BCSCReason.ApprovedByAgent,
  }

  it.each([
    [BCSCEvent.Authorization, false],
    [BCSCEvent.Renewal, false],
    [BCSCEvent.Replace, false],
    [BCSCEvent.Cancel, true],
    [BCSCEvent.Expire, true],
  ])('reads a %s record as deactivated: %s', (bcscEvent, expected) => {
    expect(isCredentialDeactivated({ ...baseCredential, bcscEvent })).toBe(expected)
  })

  it('is not deactivated when there is no record', () => {
    expect(isCredentialDeactivated(null)).toBe(false)
  })
})
