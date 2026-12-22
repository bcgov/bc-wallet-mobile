import { Injectable } from '@nestjs/common'

import type { EvidenceImageSide, EvidenceMetadataResponse, EvidenceType } from '../dto/evidence-metadata.dto.js'

const NON_PHOTO_PROCESS = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const NON_BCSC_PROCESS = 'IDIM L3 Remote Non-BCSC Identity Verification'

const BRITISH_COLUMBIA = { group: 'BRITISH COLUMBIA', group_sort_order: 1 }
const CANADA = { group: 'CANADA, OR OTHER LOCATION IN CANADA', group_sort_order: 2 }

const side = (
  image_side_name: EvidenceImageSide['image_side_name'],
  image_side_label: string,
  image_side_tip: string
): EvidenceImageSide => ({ image_side_name, image_side_label, image_side_tip })

const CARD_SIDES = [
  side('FRONT_SIDE', 'Front', 'Fit the front of the card in the frame'),
  side('BACK_SIDE', 'Back', 'Fit the back of the card in the frame'),
]

const ALPHANUMERIC = '^[A-Z0-9]{5,10}$'

const BC_LICENCE: EvidenceType = {
  evidence_type: 'BC Drivers Licence',
  evidence_type_label: "B.C. driver's licence",
  has_photo: true,
  ...BRITISH_COLUMBIA,
  sort_order: 1,
  collection_order: 'BOTH',
  document_reference_input_mask: '^[0-9]{5,10}$',
  document_reference_sample: '1234567',
  document_reference_label: 'Licence number',
  image_sides: CARD_SIDES,
}

const PASSPORT: EvidenceType = {
  evidence_type: 'Canadian Passport',
  evidence_type_label: 'Canadian Passport',
  has_photo: true,
  ...CANADA,
  sort_order: 1,
  collection_order: 'BOTH',
  document_reference_input_mask: ALPHANUMERIC,
  document_reference_sample: 'AB123456',
  document_reference_label: 'Passport number',
  image_sides: [side('FRONT_SIDE', 'Photo page', 'Fit the whole photo page in the frame')],
}

const OTHER_PROVINCE_LICENCE: EvidenceType = {
  evidence_type: 'Out-of-province Licence',
  evidence_type_label: "Driver's licence from another province",
  has_photo: true,
  ...CANADA,
  sort_order: 2,
  collection_order: 'SECOND',
  document_reference_input_mask: ALPHANUMERIC,
  document_reference_sample: 'AB123456',
  document_reference_label: 'Licence number',
  image_sides: CARD_SIDES,
}

const birthCertificate = (sort_order: number, collection_order: EvidenceType['collection_order']): EvidenceType => ({
  evidence_type: 'Birth Certificate',
  evidence_type_label: 'Birth certificate',
  has_photo: false,
  ...CANADA,
  sort_order,
  collection_order,
  document_reference_input_mask: ALPHANUMERIC,
  document_reference_sample: 'AB123456',
  document_reference_label: 'Certificate number',
  image_sides: [side('FRONT_SIDE', 'Front', 'Fit the whole certificate in the frame')],
})

const METADATA: EvidenceMetadataResponse = {
  processes: [
    { process: NON_PHOTO_PROCESS, evidence_types: [BC_LICENCE, PASSPORT, birthCertificate(2, 'FIRST')] },
    {
      process: NON_BCSC_PROCESS,
      evidence_types: [BC_LICENCE, PASSPORT, OTHER_PROVINCE_LICENCE, birthCertificate(3, 'BOTH')],
    },
  ],
}

@Injectable()
export class EvidenceMetadataService {
  metadata(): EvidenceMetadataResponse {
    return structuredClone(METADATA)
  }
}
