export type VideoSessionResponse = {
  client_id: string
  device_code: string
  /** A JSON number, which the app only interpolates into URLs. */
  session_id: number
  /** Host and port, no scheme. */
  destination_host: string
  room_name: string
  room_alias: string
  guest_pin: string
  queue_position: number
  status: 'session_granted'
  /** Epoch seconds. */
  status_date: number
  /** Epoch seconds. */
  created_date: number
}

export type VideoCallResponse = {
  call_id: number
  session_id: number
  client_call_id: string
  status: string
  /** Epoch seconds. */
  status_date: number
}

export type VideoDestination = { destination_name: string; destination_priority: number }

export type ServicePeriod = { start_day: string; end_day: string; start_time: string; end_time: string }

export type ServiceUnavailablePeriod = {
  start_date: number
  end_date: number
  reason: string
  reason_description: string
}

export type ServiceHours = {
  time_zone: string
  regular_service_periods: ServicePeriod[]
  service_unavailable_periods: ServiceUnavailablePeriod[]
}

export type SetServiceHoursDto = Partial<Pick<ServiceHours, 'regular_service_periods' | 'service_unavailable_periods'>>
