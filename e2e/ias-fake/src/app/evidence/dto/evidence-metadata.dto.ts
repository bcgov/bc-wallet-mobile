export type EvidenceImageSide = {
  image_side_name: 'FRONT_SIDE' | 'BACK_SIDE'
  image_side_label: string
  image_side_tip: string
}

export type EvidenceType = {
  evidence_type: string
  evidence_type_label: string
  has_photo: boolean
  group: string
  group_sort_order: number
  sort_order: number
  collection_order: 'FIRST' | 'SECOND' | 'BOTH'
  document_reference_input_mask: string
  document_reference_label: string
  document_reference_sample: string
  image_sides: EvidenceImageSide[]
}

export type EvidenceMetadataResponse = {
  processes: { process: string; evidence_types: EvidenceType[] }[]
}
