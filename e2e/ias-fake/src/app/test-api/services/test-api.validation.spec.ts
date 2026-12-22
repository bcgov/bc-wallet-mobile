import { BadRequestException } from '@nestjs/common'

import { EmptyBodyException } from '../filters/empty-body.filter.js'
import {
  validateAddressUpdate,
  validateCardRenewal,
  validateCardStatus,
  validateCreateAccount,
  validateDecision,
  validateMobileAppExpiry,
} from './test-api.validation.js'

const fixedNow = new Date('2030-06-15T12:00:00Z')

describe('validateMobileAppExpiry', () => {
  it.each([
    ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000Z'],
    ['0099-12-31T23:59:59Z', '0099-12-31T23:59:59.000Z'],
    ['2030-06-15T12:00:00-18:00', '2030-06-16T06:00:00.000Z'],
  ])('accepts %s', (expiryDate, expected) => {
    expect(validateMobileAppExpiry({ expiryDate }).expiresAt.toISOString()).toBe(expected)
  })

  it.each([
    ['day 00', '2030-06-00T12:00:00Z'],
    ['month 00', '2030-00-15T12:00:00Z'],
    ['June 31', '2030-06-31T12:00:00Z'],
    ['February 29 in a non-leap year', '2031-02-29T12:00:00Z'],
    ['an offset past -18:00', '2030-06-15T12:00:00-18:01'],
  ])('refuses %s', (_name, expiryDate) => {
    expect(() => validateMobileAppExpiry({ expiryDate })).toThrow(BadRequestException)
    expect(() => validateMobileAppExpiry({ expiryDate })).toThrow(/expiryDate/)
  })
})

describe('validateDecision', () => {
  const base = { channel: 'COUNTER' } as const

  it('refuses a DECLINE with only an internalComment', () => {
    expect(() => validateDecision({ ...base, decision: 'DECLINE', internalComment: 'why' })).toThrow(
      'a DECLINE needs a non-blank userMessage and internalComment'
    )
  })

  it('refuses a DECLINE with a whitespace-only internalComment', () => {
    expect(() => validateDecision({ ...base, decision: 'DECLINE', userMessage: 'no', internalComment: '   ' })).toThrow(
      'a DECLINE needs a non-blank userMessage and internalComment'
    )
  })

  it('reports the first non-string comment when both are', () => {
    expect(() => validateDecision({ ...base, decision: 'DECLINE', userMessage: 1, internalComment: 2 })).toThrow(
      'userMessage must be a string'
    )
  })

  it('returns the request for a DECLINE with both comments', () => {
    expect(validateDecision({ ...base, decision: 'DECLINE', userMessage: 'no', internalComment: 'why' })).toStrictEqual(
      {
        channel: 'COUNTER',
        decision: 'DECLINE',
        userMessage: 'no',
        internalComment: 'why',
      }
    )
  })

  it('accepts an APPROVE with no comments', () => {
    expect(validateDecision({ ...base, decision: 'APPROVE' })).toStrictEqual({
      channel: 'COUNTER',
      decision: 'APPROVE',
      userMessage: undefined,
      internalComment: undefined,
    })
  })

  it('accepts an APPROVE with a blank userMessage', () => {
    expect(validateDecision({ ...base, decision: 'APPROVE', userMessage: ' ' })).toStrictEqual({
      channel: 'COUNTER',
      decision: 'APPROVE',
      userMessage: ' ',
      internalComment: undefined,
    })
  })
})

describe('validateCreateAccount ages', () => {
  const birthFor = (ages: Record<string, number>) =>
    validateCreateAccount({ cardType: 'COMBO', ...ages }, fixedNow).birth

  it('defaults the range to 16 to 80', () => {
    expect(birthFor({})).toStrictEqual({ from: 16, to: 80 })
  })

  it('accepts the widest range', () => {
    expect(birthFor({ ageFrom: 0, ageTo: 120 })).toStrictEqual({ from: 0, to: 120 })
  })

  it('refuses an ageTo above 120 with the range in order', () => {
    expect(() => birthFor({ ageFrom: 120, ageTo: 121 })).toThrow(
      'ageFrom and ageTo must satisfy 0 <= ageFrom <= ageTo <= 120'
    )
  })
})

describe('validateCardStatus', () => {
  it.each(['SUSPEND', 'UNSUSPEND', 'CANCEL'])('accepts %s', (cardEventType) => {
    expect(validateCardStatus({ cardEventType })).toEqual({ cardEventType })
  })

  it.each([
    ['a missing event', {}],
    ['a lower-case event', { cardEventType: 'suspend' }],
    ['a null event', { cardEventType: null }],
    ['a number', { cardEventType: 1 }],
    ['an unknown event', { cardEventType: 'DELETE' }],
    ['an array body', []],
    ['a null body', null],
  ])('refuses %s', (_name, body) => {
    expect(() => validateCardStatus(body)).toThrow(BadRequestException)
  })
})

describe('validateCardRenewal', () => {
  const body = { cardExpiryDate: '2035-06-15' }

  it('accepts the date alone, and every optional field', () => {
    expect(validateCardRenewal(body)).toEqual(body)
    const all = {
      ...body,
      surname: 'Roe',
      givenName1: 'A',
      givenName2: 'B',
      givenName3: 'C',
      gender: 'U',
      cardAddressLine1: '1 St',
      cardAddressLine2: '2',
      cardAddressLine3: '3',
      cardAddressLine4: '4',
      postalCode: 'V1V 1V1',
    }
    expect(validateCardRenewal(all)).toEqual(all)
  })

  it.each([
    ['a null date', { cardExpiryDate: null }],
    ['a number date', { cardExpiryDate: 20350615 }],
    ['an impossible date', { cardExpiryDate: '2035-02-30' }],
    ['a date-time', { cardExpiryDate: '2035-06-15T00:00:00Z' }],
    ['a null optional', { ...body, givenName1: null }],
    ['a number optional', { ...body, postalCode: 5 }],
  ])('refuses %s with an error body', (_name, input) => {
    expect(() => validateCardRenewal(input)).toThrow(BadRequestException)
  })

  it.each([
    ['a missing date', {}],
    ['a blank surname', { ...body, surname: '  ' }],
    ['a blank address line', { ...body, cardAddressLine3: '' }],
    ['a lower-case gender', { ...body, gender: 'm' }],
    ['a gender outside M, F, X and U', { ...body, gender: 'Z' }],
    ['a blank gender', { ...body, gender: ' ' }],
  ])('refuses %s with an empty 400', (_name, input) => {
    expect(() => validateCardRenewal(input)).toThrow(EmptyBodyException)
  })

  it('answers a wrong type before an empty refusal', () => {
    expect(() => validateCardRenewal({ surname: ' ', postalCode: 5 })).toThrow(BadRequestException)
  })
})

describe('validation messages', () => {
  const messageOf = (fn: () => unknown): string => {
    try {
      fn()
    } catch (error) {
      return (error as BadRequestException).message
    }
    throw new Error('expected a refusal')
  }
  const renewal = { cardExpiryDate: '2035-06-15' }
  const address = { cardAddressLine1: '1 MAIN ST', city: 'VICTORIA', province: 'BC', postalCode: 'V8W 0A0' }

  it('says an optional date is not required', () => {
    expect(messageOf(() => validateAddressUpdate({ ...address, cardAddressEffectiveDate: '2030-02-30' }))).toBe(
      'cardAddressEffectiveDate must be a date as YYYY-MM-DD'
    )
    expect(messageOf(() => validateCardRenewal({ ...renewal, surname: 5 }))).toBe('surname must be a string')
    expect(messageOf(() => validateCardRenewal({ cardExpiryDate: '2035-02-30' }))).toBe(
      'cardExpiryDate must be a date as YYYY-MM-DD'
    )
  })

  it('keeps the required-field messages of the address update and card status', () => {
    expect(messageOf(() => validateAddressUpdate({ ...address, city: ' ' }))).toBe(
      'city is required and must be a non-blank string'
    )
    expect(messageOf(() => validateCardStatus({}))).toBe(
      'cardEventType is required and must be one of SUSPEND, UNSUSPEND, CANCEL'
    )
  })
})

describe('validateAddressUpdate', () => {
  const body = { cardAddressLine1: '1 MAIN ST', city: 'VICTORIA', province: 'BC', postalCode: 'V8W 0A0' }

  it('accepts the required fields, and the optional lines and date', () => {
    expect(validateAddressUpdate(body)).toEqual(body)
    const full = {
      ...body,
      cardAddressLine2: 'VICTORIA BC',
      cardAddressLine3: '',
      cardAddressLine4: 'x',
      cardAddressEffectiveDate: '2030-01-31',
    }
    expect(validateAddressUpdate(full)).toEqual(full)
  })

  it.each(['cardAddressLine1', 'city', 'province', 'postalCode'])('refuses a missing, blank or null %s', (field) => {
    for (const value of [undefined, '', '  ', null, 3]) {
      expect(() => validateAddressUpdate({ ...body, [field]: value })).toThrow(BadRequestException)
    }
  })

  it.each([
    ['a number line', { cardAddressLine2: 2 }],
    ['a null line', { cardAddressLine4: null }],
    ['an impossible effective date', { cardAddressEffectiveDate: '2030-02-30' }],
    ['a null effective date', { cardAddressEffectiveDate: null }],
  ])('refuses %s', (_name, extra) => {
    expect(() => validateAddressUpdate({ ...body, ...extra })).toThrow(BadRequestException)
  })
})
