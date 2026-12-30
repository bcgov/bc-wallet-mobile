import type { EvidenceType } from '../dto/evidence-metadata.dto.js'
import { EvidenceMetadataService } from './evidence-metadata.service.js'

const NON_PHOTO = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const NON_BCSC = 'IDIM L3 Remote Non-BCSC Identity Verification'

type Screen = { process: string; photoFilter?: 'photo' | 'nonPhoto'; used?: EvidenceType[] }

const passesPhotoFilter = (card: EvidenceType, filter: Screen['photoFilter']): boolean =>
  filter === undefined || (filter === 'photo') === card.has_photo

const passesSlot = (card: EvidenceType, used: EvidenceType[]): boolean =>
  card.collection_order === 'BOTH' || card.collection_order === (used.length > 0 ? 'SECOND' : 'FIRST')

// A hand-written copy of the list filter in the app's EvidenceTypeListScreen.tsx (first or second slot).
const offered = (all: EvidenceType[], { photoFilter, used = [] }: Omit<Screen, 'process'>): EvidenceType[] => {
  const requiresPhoto = used.length > 0 && !used[0].has_photo
  const effectiveFilter = requiresPhoto ? 'photo' : photoFilter
  return all.filter(
    (card) =>
      passesPhotoFilter(card, effectiveFilter) &&
      !used.some((u) => u.evidence_type === card.evidence_type) &&
      passesSlot(card, used)
  )
}

// The e2e runner picks a row by a case-insensitive substring of its testID (selectEvidenceType in verify.ts).
const matching = (
  rows: EvidenceType[],
  needle: string,
  key: 'evidence_type' | 'evidence_type_label' = 'evidence_type'
) => rows.filter((row) => row[key].toLowerCase().includes(needle.toLowerCase()))

describe('EvidenceMetadataService', () => {
  const { processes } = new EvidenceMetadataService().metadata()
  const typesOf = (process: string) => processes.find((p) => p.process === process)?.evidence_types ?? []
  const named = (process: string, name: string) =>
    typesOf(process).find((type) => type.evidence_type === name) ?? expect.fail(`no ${name}`)

  it('gives exactly one Passport row for the non-photo card’s additional ID', () => {
    const rows = offered(typesOf(NON_PHOTO), { photoFilter: 'photo' })
    expect(matching(rows, 'Passport')).toHaveLength(1)
  })

  it('gives exactly one BC Drivers Licence row for a non-BCSC first ID', () => {
    expect(matching(offered(typesOf(NON_BCSC), {}), 'BC Drivers Licence')).toHaveLength(1)
  })

  it('gives exactly one Canadian Passport row, and no BC Drivers Licence row, for a non-BCSC second ID', () => {
    const licence = named(NON_BCSC, 'BC Drivers Licence')
    const rows = offered(typesOf(NON_BCSC), { used: [licence] })
    expect(matching(rows, 'Canadian Passport')).toHaveLength(1)
    expect(matching(rows, 'BC Drivers Licence')).toHaveLength(0)
  })

  it('gives exactly one row for the 4.0.3 build, which matches the evidence type label', () => {
    const rows = offered(typesOf(NON_BCSC), {})
    expect(matching(rows, "B.C. driver's licence", 'evidence_type_label')).toHaveLength(1)
  })

  it('accepts the runner’s licence and passport numbers under their input masks', () => {
    const licence = new RegExp(named(NON_BCSC, 'BC Drivers Licence').document_reference_input_mask)
    const passport = new RegExp(named(NON_BCSC, 'Canadian Passport').document_reference_input_mask)
    expect(licence.test('12345678')).toBe(true)
    expect(passport.test('AB12345678')).toBe(true)
  })

  it('gives every document number sample the shape its own mask accepts', () => {
    for (const type of processes.flatMap((p) => p.evidence_types)) {
      expect(type.document_reference_sample).toMatch(new RegExp(type.document_reference_input_mask))
    }
  })

  // The app's list screen keys its rows by label.
  it.each([NON_PHOTO, NON_BCSC])('gives %s unique labels', (process) => {
    const labels = typesOf(process).map((type) => type.evidence_type_label)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('files every document under a group of the app’s EvidenceType union', () => {
    for (const type of processes.flatMap((p) => p.evidence_types)) {
      expect(['BRITISH COLUMBIA', 'CANADA, OR OTHER LOCATION IN CANADA']).toContain(type.group)
    }
  })

  it.each(['BC Drivers Licence', 'Canadian Passport'])(
    'has exactly one non-BCSC evidence type the runner can pick as %s',
    (needle) => {
      expect(matching(typesOf(NON_BCSC), needle)).toHaveLength(1)
    }
  )

  it('captures one side of a passport and the front then back of a licence', () => {
    expect(named(NON_BCSC, 'Canadian Passport').image_sides.map((side) => side.image_side_name)).toEqual(['FRONT_SIDE'])
    expect(named(NON_BCSC, 'BC Drivers Licence').image_sides.map((side) => side.image_side_name)).toEqual([
      'FRONT_SIDE',
      'BACK_SIDE',
    ])
  })

  it('returns a copy, so a caller cannot change the fixture', () => {
    const first = new EvidenceMetadataService().metadata()
    first.processes[0].evidence_types[0].evidence_type = 'changed'
    expect(new EvidenceMetadataService().metadata().processes[0].evidence_types[0].evidence_type).toBe(
      'BC Drivers Licence'
    )
  })
})
