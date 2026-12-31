import uuid from 'react-native-uuid'
import { SystemCheckStrategy } from './system-checks'

export class InstallIdSystemCheck implements SystemCheckStrategy {
  private readonly installId: string | undefined
  private readonly updateInstallId: (installId: string) => void

  constructor(installId: string | undefined, updateInstallId: (installId: string) => void) {
    this.installId = installId
    this.updateInstallId = updateInstallId
  }

  runCheck(): boolean {
    return !!this.installId
  }

  onFail(): void {
    this.updateInstallId(uuid.v4().toString())
  }
}
