import { EvidenceError } from '../errors/evidence.error.js'
import { documentDeclarations, photoDeclaration, videoDeclaration } from './evidence-upload.validation.js'

const message = (call: () => unknown): unknown => {
  try {
    call()
  } catch (error) {
    if (error instanceof EvidenceError) return (error.body as { message: string }).message
    throw error
  }
  return undefined
}

const photo = (over: Record<string, unknown> = {}) => ({
  date: 1,
  sha256: 'abc',
  content_type: 'image/jpeg',
  content_length: 10,
  ...over,
})
const video = (over: Record<string, unknown> = {}) => ({
  date: 1,
  content_type: 'video/mp4',
  content_length: 10,
  ...over,
})

describe('upload validation', () => {
  it.each([
    [{ date: undefined, sha256: undefined, content_type: undefined, content_length: undefined }, 'date is null'],
    [{ sha256: undefined, content_type: undefined, content_length: undefined }, 'sha256 is null'],
    [{ content_type: undefined, content_length: undefined }, 'content_type is null'],
    [{ content_length: undefined }, 'content_length is null'],
    [{ content_length: 0 }, 'content_length is null'],
    [{ content_length: '5' }, 'content_length is null'],
    [{ content_length: Number.NaN }, 'content_length is null'],
  ])('rejects the photo %j with the first failing rule', (over, expected) => {
    expect(message(() => photoDeclaration(photo(over)))).toBe(expected)
  })

  it('accepts a negative photo content_length and a string date', () => {
    expect(() => photoDeclaration(photo({ content_length: -1, date: '2024-01-01' }))).not.toThrow()
  })

  it('keeps a photo label only when it is a string', () => {
    expect(photoDeclaration(photo({ label: 'x' })).label).toBe('x')
    expect('label' in photoDeclaration(photo({ label: 4 }))).toBe(false)
  })

  it.each([
    [{ content_type: 'video/x', date: undefined, content_length: 0 }, 'invalid content type'],
    [{ date: undefined, content_length: 0 }, 'invalid date'],
    [{ content_length: 0 }, 'invalid data'],
    [{ content_length: -3 }, 'invalid data'],
  ])('rejects the video %j with the first failing rule', (over, expected) => {
    expect(message(() => videoDeclaration(video(over)))).toBe(expected)
  })

  it('keeps a video sha256 only when it is a non-blank string', () => {
    expect(videoDeclaration(video({ sha256: 'abc' })).declared.sha256).toBe('abc')
    expect('sha256' in videoDeclaration(video({ sha256: ' ' })).declared).toBe(false)
  })

  it.each([
    [undefined, 'number is null or empty'],
    [{ number: '1' }, 'images is null or empty'],
    [{ number: '1', images: [] }, 'images is null or empty'],
    [{ number: '1', images: [photo(), 'x'] }, 'date is null'],
    [{ number: '1', images: [photo(), photo({ sha256: '' })] }, 'sha256 is null'],
  ])('rejects the document body %j', (body, expected) => {
    expect(message(() => documentDeclarations(body))).toBe(expected)
  })

  it('declares every image, in order', () => {
    const declared = documentDeclarations({
      number: '1',
      images: [photo({ label: 'FRONT_SIDE' }), photo({ label: 'BACK_SIDE' })],
    })
    expect(declared.map(({ label }) => label)).toEqual(['FRONT_SIDE', 'BACK_SIDE'])
  })
})
