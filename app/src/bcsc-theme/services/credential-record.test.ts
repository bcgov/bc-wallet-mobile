import { BCSCCardProcess, BCSCCardType, getAccount, setCredential } from 'react-native-bcsc-core'
import { writeVerifiedCredentialRecord } from './credential-record'

jest.mock('react-native-bcsc-core')

const mockGetAccount = jest.mocked(getAccount)
const mockSetCredential = jest.mocked(setCredential)

const registeredAccount = { id: 'account-1', issuer: 'https://idsit.gov.bc.ca/device/', clientID: 'client-1' }

describe('writeVerifiedCredentialRecord', () => {
  afterEach(() => {
    mockGetAccount.mockReset()
    mockSetCredential.mockReset()
  })

  it('writes an active record for the registered account, typed from the card process', async () => {
    mockGetAccount.mockResolvedValue(registeredAccount as any)

    await writeVerifiedCredentialRecord(BCSCCardProcess.BCSCPhoto)

    expect(mockSetCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        issuer: registeredAccount.issuer,
        subject: registeredAccount.clientID,
        bcscEvent: 'Authorization',
        cardType: BCSCCardType.PhotoCard,
      })
    )
  })

  it('throws without writing when there is no account', async () => {
    mockGetAccount.mockResolvedValue(null as any)

    await expect(writeVerifiedCredentialRecord(BCSCCardProcess.BCSCPhoto)).rejects.toThrow('no account found')
    expect(mockSetCredential).not.toHaveBeenCalled()
  })

  it('throws without writing when the account has no registration', async () => {
    mockGetAccount.mockResolvedValue({ id: 'account-1', issuer: registeredAccount.issuer } as any)

    await expect(writeVerifiedCredentialRecord(BCSCCardProcess.BCSCPhoto)).rejects.toThrow(
      'the account has no registration'
    )
    expect(mockSetCredential).not.toHaveBeenCalled()
  })

  it('rejects with the native failure when the write fails', async () => {
    mockGetAccount.mockResolvedValue(registeredAccount as any)
    mockSetCredential.mockRejectedValue(new Error('write failed'))

    await expect(writeVerifiedCredentialRecord(BCSCCardProcess.BCSCPhoto)).rejects.toThrow('write failed')
  })
})
