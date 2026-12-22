export type ServicePeriod = { start_day: string; end_day: string; start_time: string; end_time: string }

export type VideoServiceHours = {
  time_zone: string
  regular_service_periods: ServicePeriod[]
  service_unavailable_periods: never[]
}

export type DeviceAuthorizationResponse = {
  device_code: string
  user_code: string
  expires_in: number
  verification_options: string
  process: string
  verified_email?: string
  evidence_upload_uri: string
  video_service_hours?: VideoServiceHours
}

/** The account-transfer answer: it has no identity, so no process, evidence upload URI or email. */
export type TransferAuthorizationResponse = {
  device_code: string
  user_code: string
  expires_in: number
  verification_options: 'self'
}

export type DeviceAuthorizationError = { error: string; error_description: string }
