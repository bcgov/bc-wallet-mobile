import type { Resettable } from './resettable.js'

export const SERVICE_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const
export type ServiceDay = (typeof SERVICE_DAYS)[number]

export const CLOSURE_REASONS = ['HOLIDAY', 'MAINTENANCE'] as const
export type ClosureReason = (typeof CLOSURE_REASONS)[number]

export interface WeeklyPeriod {
  startDay: ServiceDay
  endDay: ServiceDay
  startTime: string
  endTime: string
}

export interface Closure {
  /** Epoch seconds. */
  startDate: number
  /** Epoch seconds. */
  endDate: number
  reason: ClosureReason
  description: string
}

export interface ServiceHoursSetting {
  regularPeriods: WeeklyPeriod[]
  closures: Closure[]
}

export const DEFAULT_SERVICE_HOURS: ServiceHoursSetting = {
  regularPeriods: SERVICE_DAYS.map((day) => ({ startDay: day, endDay: day, startTime: '00:00', endTime: '23:59' })),
  closures: [],
}

export abstract class ServiceHoursStore implements Resettable {
  abstract get(): ServiceHoursSetting
  abstract save(hours: ServiceHoursSetting): void
  abstract resetAll(): void
  /** Does nothing: the hours belong to the service, not to a client. */
  abstract reset(clientId: string): void
}

export class InMemoryServiceHoursStore extends ServiceHoursStore {
  private hours?: ServiceHoursSetting

  get() {
    return structuredClone(this.hours ?? DEFAULT_SERVICE_HOURS)
  }

  save(hours: ServiceHoursSetting) {
    this.hours = structuredClone(hours)
  }

  resetAll() {
    this.hours = undefined
  }

  reset() {}
}
