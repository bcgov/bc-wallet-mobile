import { Injectable } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import {
  CLOSURE_REASONS,
  Closure,
  ClosureReason,
  DEFAULT_SERVICE_HOURS,
  SERVICE_DAYS,
  ServiceDay,
  ServiceHoursSetting,
  ServiceHoursStore,
  WeeklyPeriod,
} from '../../../common/store/service-hours.store.js'
import {
  carriesBody,
  hasQuery,
  invalid,
  isIntegerIn,
  isRecord,
  parseJsonBody,
} from '../../scenarios/services/parser-support.js'
import type { ServiceHours, SetServiceHoursDto } from '../dto/video.dto.js'

const BODY_KEYS: readonly (keyof SetServiceHoursDto)[] = ['regular_service_periods', 'service_unavailable_periods']
// Zero-padded 24-hour HH:MM; the app's own parser is looser.
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/
// The last second a JavaScript Date holds; the app's formatter throws past it.
const EPOCH_SECONDS = { min: 0, max: 8_640_000_000_000 }

const PERIOD_SHAPE =
  `regular_service_periods must be a list of {start_day, end_day, start_time, end_time}: ` +
  `days one of ${SERVICE_DAYS.join(', ')}, times HH:mm from 00:00 to 23:59`
const CLOSURE_SHAPE =
  `service_unavailable_periods must be a list of {start_date, end_date, reason, reason_description}: ` +
  `dates whole epoch seconds from 0 to ${EPOCH_SECONDS.max} with end_date not before start_date, ` +
  `reason one of ${CLOSURE_REASONS.join(', ')}, reason_description a string`

const isDay = (value: unknown): value is ServiceDay => (SERVICE_DAYS as readonly unknown[]).includes(value)
const isTime = (value: unknown): value is string => typeof value === 'string' && HH_MM.test(value)
const isEpochSeconds = (value: unknown): value is number => isIntegerIn(value, EPOCH_SECONDS)
const isReason = (value: unknown): value is ClosureReason => (CLOSURE_REASONS as readonly unknown[]).includes(value)
const isString = (value: unknown): value is string => typeof value === 'string'

const fieldsOf = (entry: unknown, shape: string) => {
  if (!isRecord(entry)) throw invalid(shape)
  return <T>(key: string, isValid: (value: unknown) => value is T): T => {
    const value = entry[key]
    if (!isValid(value)) throw invalid(shape)
    return value
  }
}

const parsePeriod = (entry: unknown): WeeklyPeriod => {
  const field = fieldsOf(entry, PERIOD_SHAPE)
  return {
    startDay: field('start_day', isDay),
    endDay: field('end_day', isDay),
    startTime: field('start_time', isTime),
    endTime: field('end_time', isTime),
  }
}

const parseClosure = (entry: unknown): Closure => {
  const field = fieldsOf(entry, CLOSURE_SHAPE)
  const startDate = field('start_date', isEpochSeconds)
  const endDate = field('end_date', isEpochSeconds)
  if (endDate < startDate) throw invalid(CLOSURE_SHAPE)
  return { startDate, endDate, reason: field('reason', isReason), description: field('reason_description', isString) }
}

const parseList = <T>(value: unknown, parseEntry: (entry: unknown) => T, shape: string): T[] => {
  if (!Array.isArray(value)) throw invalid(shape)
  return value.map((entry: unknown) => parseEntry(entry))
}

const parseSetting = (fields: Record<string, unknown>): ServiceHoursSetting => {
  const { regular_service_periods: periods, service_unavailable_periods: closures } = fields
  if (periods === undefined && closures === undefined) {
    throw invalid(`Give ${BODY_KEYS.join(' or ')}; DELETE restores the default hours`)
  }
  return {
    regularPeriods:
      periods === undefined ? DEFAULT_SERVICE_HOURS.regularPeriods : parseList(periods, parsePeriod, PERIOD_SHAPE),
    closures:
      closures === undefined ? DEFAULT_SERVICE_HOURS.closures : parseList(closures, parseClosure, CLOSURE_SHAPE),
  }
}

@Injectable()
export class ServiceHoursService {
  constructor(private readonly store: ServiceHoursStore) {}

  view(): ServiceHours {
    const { regularPeriods, closures } = this.store.get()
    return {
      time_zone: 'America/Vancouver',
      regular_service_periods: regularPeriods.map(({ startDay, endDay, startTime, endTime }) => ({
        start_day: startDay,
        end_day: endDay,
        start_time: startTime,
        end_time: endTime,
      })),
      service_unavailable_periods: closures.map(({ startDate, endDate, reason, description }) => ({
        start_date: startDate,
        end_date: endDate,
        reason,
        reason_description: description,
      })),
    }
  }

  /** Replaces both lists; one left out takes its default. @throws BadRequestException for a query string or a bad body, before any change. */
  set(query: unknown, headers: IncomingHttpHeaders, body: unknown): ServiceHours {
    // The hours are global, so a client_id must not be silently ignored.
    if (hasQuery(query)) throw invalid('PUT takes no query string')
    this.store.save(parseSetting(parseJsonBody(headers, body, BODY_KEYS)))
    return this.view()
  }

  /** @throws BadRequestException for a query string or a body. */
  restore(query: unknown, headers: IncomingHttpHeaders): void {
    if (hasQuery(query) || carriesBody(headers)) throw invalid('DELETE takes no query string and no body')
    this.store.save(DEFAULT_SERVICE_HOURS)
  }
}
