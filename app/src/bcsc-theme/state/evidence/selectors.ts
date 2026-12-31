import { BCState } from '@/store'

// These match bcsc-core's evidence types field for field, so saved IDs pass in and out without casts

/** A kind of ID the evidence API accepts, such as a passport or a driver's licence. */
export interface EvidenceDocumentType {
  evidence_type: string
  has_photo: boolean
  group: 'BRITISH COLUMBIA' | 'CANADA, OR OTHER LOCATION IN CANADA' | 'UNITED STATES' | 'OTHER COUNTRIES'
  group_sort_order: number
  sort_order: number
  /** Whether the ID can be collected first, second or either. */
  collection_order: 'FIRST' | 'SECOND' | 'BOTH'
  document_reference_input_mask: string
  document_reference_label: string
  document_reference_sample: string
  /** The sides to photograph, in order. */
  image_sides: { image_side_name: 'FRONT_SIDE' | 'BACK_SIDE'; image_side_label: string; image_side_tip: string }[]
  evidence_type_label: string
}

/** A photo of one side of an ID: what the evidence API needs to know about it, plus where it is saved. */
export interface EvidencePhoto {
  label: string
  content_type: string
  content_length: number
  date: number
  sha256: string
  filename?: string
  /** The permanent on-disk path of the photo. */
  file_path: string
}

/** A barcode read off an ID, sent with its upload. */
export type EvidenceBarcode =
  | {
      type: 'PDF_417'
      content_type: 'AAMVA_3TRACK_PDF417'
      version?: string
      jurisdiction_version?: string
      iso_iin?: string
      customer_id?: string
      document_number?: string
      expires?: string
      family_name?: string
      given_names?: string
      birthdate?: string
      address?: { street_address: string; locality: string; province: string; postal_code: string; country: string }
    }
  | {
      type: 'CODE_128'
      value: string
    }

/** One ID the user is collecting to verify. Personal data: never log it. */
export interface EvidenceEntry {
  evidenceType?: EvidenceDocumentType
  /** The photos taken so far, one per side. */
  metadata: EvidencePhoto[]
  /** The ID's number, as the user entered it. */
  documentNumber?: string
  barcodes?: EvidenceBarcode[]
}

/**
 * Reads the IDs collected so far where no hook can run. Components read them through `useEvidence`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The IDs in the order they were chosen; empty when none is saved.
 */
export const selectAdditionalEvidence = (state: BCState): EvidenceEntry[] => state.bcscSecure.additionalEvidenceData
