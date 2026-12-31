import { InstallIdSystemCheck } from './InstallIdSystemCheck'

jest.mock('react-native-uuid', () => ({ v4: jest.fn().mockReturnValue('test-uuid-1234') }))
describe('InstallIdSystemCheck', () => {
  const updateInstallId = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
  })

  describe('runCheck', () => {
    it('should return true when installId is defined', () => {
      const check = new InstallIdSystemCheck('existing-uuid', updateInstallId)
      expect(check.runCheck()).toBe(true)
    })

    it('should return false when installId is undefined', () => {
      const check = new InstallIdSystemCheck(undefined, updateInstallId)
      expect(check.runCheck()).toBe(false)
    })

    it('should return false when installId is an empty string', () => {
      const check = new InstallIdSystemCheck('', updateInstallId)
      expect(check.runCheck()).toBe(false)
    })
  })

  describe('onFail', () => {
    it('should save the generated uuid as the install ID', () => {
      const check = new InstallIdSystemCheck(undefined, updateInstallId)
      check.onFail()
      expect(updateInstallId).toHaveBeenCalledWith('test-uuid-1234')
    })
  })
})
