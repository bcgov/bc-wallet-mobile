export type StatusResponse = {
  minVersion: string
  minVersionNumber: string
  minVersionMessage: string
  supportedVersions: string[]
  service: string
  status: 'ok' | 'unavailable'
  statusMessage?: string
  contactLink: string
}
