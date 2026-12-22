import { BadRequestException } from '@nestjs/common'

import { barcodeCardFields } from './barcode-request.js'

const PDF_417 = { type: 'PDF_417', content_type: 'AAMVA_3TRACK_PDF417', iso_iin: '636028', birthdate: '1998-11-14' }
const CODE_128 = { type: 'CODE_128', value: 'C42606379' }

const refusal = (body: unknown): unknown => {
  try {
    barcodeCardFields(body)
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException)
    return (error as BadRequestException).getResponse()
  }
  throw new Error('expected the barcodes to be refused')
}

const INVALID_PARAMETER = { error: 'invalid_request', error_description: 'invalid_parameter' }

describe('barcodeCardFields', () => {
  it.each([
    ['the PDF_417 first', [PDF_417, CODE_128]],
    ['the CODE_128 first', [CODE_128, PDF_417]],
  ])('reads the serial and birthdate with %s', (_name, barcodes) => {
    expect(barcodeCardFields({ barcodes })).toEqual({ csn: 'C42606379', birthDate: '1998-11-14' })
  })

  it.each([
    ['no body', undefined],
    ['a body that is not an object', 'text'],
    ['an object with no barcodes key', {}],
    ['barcodes that is not a list', { barcodes: { type: 'CODE_128' } }],
  ])('answers invalid_parameter in a bare body for %s', (_name, body) => {
    expect(refusal(body)).toEqual({ invalid_request: 'invalid_parameter' })
  })

  it.each([[[]], [[CODE_128]], [[PDF_417, CODE_128, CODE_128]]])(
    'answers card_not_found in a bare body for %j entries',
    (barcodes) => {
      expect(refusal({ barcodes })).toEqual({ invalid_request: 'card_not_found' })
    }
  )

  it.each([
    ['two CODE_128 entries', [CODE_128, CODE_128]],
    ['two PDF_417 entries', [PDF_417, PDF_417]],
    ['an unknown type', [CODE_128, { ...PDF_417, type: 'QR_CODE' }]],
    ['a null entry', [CODE_128, null]],
    ['an entry that is not an object', [CODE_128, 'PDF_417']],
  ])('answers invalid_parameter for %s', (_name, barcodes) => {
    expect(refusal({ barcodes })).toEqual(INVALID_PARAMETER)
  })

  it.each([
    ['no value', { type: 'CODE_128' }],
    ['an empty value', { type: 'CODE_128', value: '' }],
    ['a value that is not a string', { type: 'CODE_128', value: 42 }],
  ])('answers invalid_parameter for a CODE_128 with %s', (_name, code) => {
    expect(refusal({ barcodes: [PDF_417, code] })).toEqual(INVALID_PARAMETER)
  })

  it.each([
    ['no birthdate', { ...PDF_417, birthdate: undefined }],
    ['an empty birthdate', { ...PDF_417, birthdate: '' }],
    ['an impossible date', { ...PDF_417, birthdate: '1998-02-30' }],
    ['a compact date', { ...PDF_417, birthdate: '19981114' }],
  ])('answers invalid_parameter for a PDF_417 with %s', (_name, pdf) => {
    expect(refusal({ barcodes: [pdf, CODE_128] })).toEqual(INVALID_PARAMETER)
  })
})
