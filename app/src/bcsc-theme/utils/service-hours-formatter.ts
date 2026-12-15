import { DaysOfTheWeek, LIVE_CALL_UNAVAILABLE_REASONS } from '@/constants'
import { AppError } from '@/errors'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { ServiceHours, ServicePeriod, ServiceUnavailablePeriod } from '../api/hooks/useVideoCallApi'

// BC is permanently UTC-7 since 2026-11-01; fixed so phones without the tz update show the same time
const BC_UTC_OFFSET_MS = -7 * 60 * 60 * 1_000
const PACIFIC_TIMEZONE = 'America/Vancouver'
const PACIFIC_TIMEZONE_DISPLAY = 'Pacific Time'
const UTC_TIMEZONE = 'UTC'

export interface FormattedServicePeriod {
  title: string
  hours?: string
  dateLine?: string
  isUnavailable?: boolean
}

const getTimezoneDisplay = (timezone: string): string =>
  timezone === PACIFIC_TIMEZONE ? PACIFIC_TIMEZONE_DISPLAY : timezone

// BC wall-clock time, read it with UTC getters or timeZone: UTC
const toBCTime = (epochMs: number): Date => new Date(epochMs + BC_UTC_OFFSET_MS)

// Converts an epoch time into time format: 11:35pm
const formatTime = (epochSeconds: number): string =>
  new Intl.DateTimeFormat('en-CA', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: UTC_TIMEZONE })
    .format(toBCTime(epochSeconds * 1000))
    .toLocaleLowerCase()

// Converts an epoch time into long format: Monday, March 6, 2026
const formatDate = (epochSeconds: number): string =>
  new Intl.DateTimeFormat('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: UTC_TIMEZONE,
  }).format(toBCTime(epochSeconds * 1000))

export const formatServiceAndUnavailableHours = (serviceHours: ServiceHours): FormattedServicePeriod[] => [
  ...formatServiceHours(serviceHours),
  ...formatUnavailableHours(serviceHours),
]

export const formatUnavailableHours = (serviceHours: ServiceHours): FormattedServicePeriod[] => {
  if (!serviceHours?.service_unavailable_periods?.length) {
    return []
  }
  return serviceHours.service_unavailable_periods.map((period) => {
    if (period.reason === LIVE_CALL_UNAVAILABLE_REASONS.MAINTENANCE) {
      return formatUnavailableMaintenance(period)
    }

    return formatUnavailableHoliday(period)
  })
}

const formatUnavailableMaintenance = (period: ServiceUnavailablePeriod): FormattedServicePeriod => {
  const reasonText = (period.reason_description || period.reason || '').trim()
  const startTime = formatTime(period.start_date)
  const endTime = formatTime(period.end_date)
  const startDate = formatDate(period.start_date)

  return {
    title: `Closed for ${reasonText}`,
    hours: `Between ${startTime} - ${endTime} ${PACIFIC_TIMEZONE_DISPLAY}`,
    dateLine: `On ${startDate}`,
    isUnavailable: true,
  }
}

const formatUnavailableHoliday = (period: ServiceUnavailablePeriod) => {
  const reasonText = (period.reason_description || period.reason || '').trim()
  const startDate = formatDate(period.start_date)

  return {
    title: `Closed for ${reasonText}`,
    dateLine: `On ${startDate}`,
    isUnavailable: true,
  }
}

export const formatServiceHours = (serviceHours: ServiceHours): FormattedServicePeriod[] => {
  if (!serviceHours?.regular_service_periods?.length) {
    return [
      {
        title: 'Monday to Friday',
        hours: `7:30am - 5:00pm ${PACIFIC_TIMEZONE_DISPLAY}`,
      },
    ]
  }

  const timezone = serviceHours.time_zone || PACIFIC_TIMEZONE
  const timezoneDisplay = getTimezoneDisplay(timezone)

  const servicePeriodDictionary = {} as { [key: string]: ServicePeriod[] }

  serviceHours.regular_service_periods.forEach((item: ServicePeriod) => {
    // safe to assume start and end days are the same
    if (
      item.start_day.toUpperCase() === DaysOfTheWeek.SATURDAY ||
      item.start_day.toUpperCase() === DaysOfTheWeek.SUNDAY
    ) {
      // weekends are special cases and do not group
      servicePeriodDictionary[`${item.start_day}-${item.start_time}-${item.end_time}`] = [item]
    } else {
      const key = `${item.start_time}-${item.end_time}`
      if (servicePeriodDictionary[key]) {
        servicePeriodDictionary[key].push(item)
      } else {
        servicePeriodDictionary[key] = [item]
      }
    }
  })

  const finalMessage: FormattedServicePeriod[] = Object.keys(servicePeriodDictionary).map((key) => {
    const servicePeriods = servicePeriodDictionary[key]
    let startDay = ''
    let endDay = ''

    servicePeriods.forEach((period) => {
      if (startDay) {
        // this is only added in cases where multiple days are grouped
        endDay = `to ${dayOfTheWeekFormatter(period.start_day)}`
      } else {
        startDay = dayOfTheWeekFormatter(period.start_day)
      }
    })
    return {
      title: `${startDay} ${endDay}`,
      hours: `${formatTime12Hour(servicePeriods[0].start_time)} - ${formatTime12Hour(servicePeriods[0].end_time)} ${timezoneDisplay}`,
    }
  })

  return finalMessage
}

const parseHHMM = (timeStr: string): [number, number] => {
  const parts = timeStr.split(':')
  if (parts.length !== 2) {
    throw AppError.fromErrorDefinition(ErrorRegistry.VIDEO_SERVICE_HOURS_MALFORMED_TIME, {
      cause: new Error(`Expected HH:MM format: "${timeStr}"`),
    })
  }

  const [hours, minutes] = parts.map(Number)

  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw AppError.fromErrorDefinition(ErrorRegistry.VIDEO_SERVICE_HOURS_MALFORMED_TIME, {
      cause: new Error(`Expected HH:MM with valid ranges: "${timeStr}"`),
    })
  }

  return [hours, minutes]
}

export const formatTime12Hour = (time24: string): string => {
  if (!time24) {
    return time24
  }

  const [hours, minutes] = parseHHMM(time24)
  const period = hours >= 12 ? 'pm' : 'am'

  let hours12: number
  if (hours === 0) {
    hours12 = 12
  } else if (hours > 12) {
    hours12 = hours - 12
  } else {
    hours12 = hours
  }

  const minutesStr = `:${minutes.toString().padStart(2, '0')}`

  return `${hours12}${minutesStr}${period}`
}

const getDayNumber = (dayName: string): number => {
  const dayMap: { [key: string]: number } = {
    SUNDAY: 0,
    MONDAY: 1,
    TUESDAY: 2,
    WEDNESDAY: 3,
    THURSDAY: 4,
    FRIDAY: 5,
    SATURDAY: 6,
  }
  return dayMap[dayName.toUpperCase()] ?? -1
}

const parseTimeToMinutes = (timeStr: string): number => {
  const [hour, minute] = parseHHMM(timeStr)
  return hour * 60 + minute
}

const isCurrentDayInRange = (currentDay: number, startDay: number, endDay: number): boolean => {
  return startDay <= endDay
    ? currentDay >= startDay && currentDay <= endDay
    : currentDay >= startDay || currentDay <= endDay // Handles week wrapping
}

const isCurrentTimeInRange = (
  currentTimeMinutes: number,
  startTimeMinutes: number,
  endTimeMinutes: number
): boolean => {
  return currentTimeMinutes >= startTimeMinutes && currentTimeMinutes < endTimeMinutes
}

export const isLiveCallAvailable = (serviceHours: ServiceHours): boolean => {
  return isCurrentTimeWithinServiceHours(serviceHours) && isCurrentTimeOutsideUnavailablePeriod(serviceHours)
}

export const isCurrentTimeWithinServiceHours = (serviceHours: ServiceHours): boolean => {
  if (!serviceHours?.regular_service_periods?.length) {
    return false
  }

  const currentTime = toBCTime(Date.now())
  const currentDay = currentTime.getUTCDay()
  const currentTimeInMinutes = currentTime.getUTCHours() * 60 + currentTime.getUTCMinutes()

  for (const period of serviceHours.regular_service_periods) {
    const startDay = getDayNumber(period.start_day)
    const endDay = getDayNumber(period.end_day)

    if (startDay === -1 || endDay === -1) {
      continue
    } // Skip invalid day formats

    if (!isCurrentDayInRange(currentDay, startDay, endDay)) {
      continue
    }

    const startTimeMinutes = parseTimeToMinutes(period.start_time)
    const endTimeMinutes = parseTimeToMinutes(period.end_time)

    if (isCurrentTimeInRange(currentTimeInMinutes, startTimeMinutes, endTimeMinutes)) {
      return true
    }
  }

  return false
}

/**
 * This function compares current time against the provided service hours
 * If any unavailable periods are present
 * it will calculate and return true if the current time falls OUTSIDE of those unavailable periods
 *
 * @param serviceHours - Service hours to check against
 * @returns boolean returns True
 */
export const isCurrentTimeOutsideUnavailablePeriod = (serviceHours: ServiceHours): boolean => {
  if (!serviceHours?.service_unavailable_periods?.length) {
    return true
  }

  const currentTime = Date.now() / 1000 // current time in seconds
  for (const period of serviceHours.service_unavailable_periods) {
    if (currentTime >= period.start_date && currentTime <= period.end_date) {
      return false
    }
  }

  return true
}

// Helper function to format day strings from 'MONDAY' -> 'Monday'
const dayOfTheWeekFormatter = (day: string): string => {
  const normalizedDay = day.trim().toLowerCase()
  if (!normalizedDay) {
    return ''
  }

  return normalizedDay.charAt(0).toUpperCase() + normalizedDay.slice(1)
}
