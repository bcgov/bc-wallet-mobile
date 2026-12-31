import { BCState, initialState } from '@/store'
import { EvidenceDocumentType, EvidenceEntry, selectAdditionalEvidence } from './selectors'

const passport: EvidenceDocumentType = {
  evidence_type: 'passport',
  has_photo: true,
  group: 'CANADA, OR OTHER LOCATION IN CANADA',
  group_sort_order: 2,
  sort_order: 1,
  collection_order: 'BOTH',
  document_reference_input_mask: '',
  document_reference_label: 'Passport number',
  document_reference_sample: '',
  image_sides: [{ image_side_name: 'FRONT_SIDE', image_side_label: 'Photo page', image_side_tip: '' }],
  evidence_type_label: 'Canadian passport',
}
const licence: EvidenceDocumentType = {
  ...passport,
  evidence_type: 'drivers_licence',
  group: 'BRITISH COLUMBIA',
  document_reference_label: 'Licence number',
  image_sides: [
    { image_side_name: 'FRONT_SIDE', image_side_label: 'Front', image_side_tip: '' },
    { image_side_name: 'BACK_SIDE', image_side_label: 'Back', image_side_tip: '' },
  ],
  evidence_type_label: "B.C. driver's licence",
}

const stateWith = (additionalEvidenceData: EvidenceEntry[]): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, additionalEvidenceData },
})

describe('selectAdditionalEvidence', () => {
  it('reads the saved IDs in the order they were chosen', () => {
    const evidence: EvidenceEntry[] = [
      { evidenceType: licence, metadata: [] },
      { evidenceType: passport, metadata: [] },
    ]

    expect(selectAdditionalEvidence(stateWith(evidence))).toEqual(evidence)
  })

  it('returns an empty list when no ID is saved', () => {
    expect(selectAdditionalEvidence(initialState)).toEqual([])
  })
})
