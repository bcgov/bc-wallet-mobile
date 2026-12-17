import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo, useRef } from 'react'
import {
  EvidenceBarcode,
  EvidenceDocumentType,
  EvidenceEntry,
  EvidencePhoto,
  selectAdditionalEvidence,
} from './selectors'

/**
 * The IDs a user collects to verify with non-BCSC ID or a non-photo BC Services Card, and the only way to
 * change them.
 *
 * Every write changes what this hook returns at once, then waits for native storage, where the next unlock
 * reads the IDs, and rejects if that write fails. A write finds an ID by its type and acts on the IDs as of
 * the latest render. Writes keep their identity across renders, so effects can depend on them.
 *
 * @returns The IDs in the order they were chosen (empty when none is saved), and the writes:
 *   `addEvidenceType` to start an ID, `updateEvidenceMetadata` and `updateEvidenceDocumentNumber` to save an
 *   ID's photos and barcodes or its number, `removeEvidenceByType` to drop one ID (resolving with the IDs
 *   left), `removeIncompleteEvidence` to drop the IDs missing a number or a photo of a side,
 *   `truncateEvidence` to keep only the first few, and `clearAdditionalEvidence` to drop them all. The last
 *   three leave the IDs alone when nothing would change.
 */
export const useEvidence = () => {
  const [store] = useStore<BCState>()
  const secureActions = useSecureActions()
  const additionalEvidence = selectAdditionalEvidence(store)

  // useSecureActions' evidence writes change identity with the IDs; calling the latest through a ref keeps these stable
  const secureActionsRef = useRef(secureActions)
  secureActionsRef.current = secureActions
  const evidenceRef = useRef(additionalEvidence)
  evidenceRef.current = additionalEvidence

  const addEvidenceType = useCallback(
    (evidenceType: EvidenceDocumentType): Promise<void> => secureActionsRef.current.addEvidenceType(evidenceType),
    []
  )

  const updateEvidenceMetadata = useCallback(
    (evidenceType: EvidenceDocumentType, photos: EvidencePhoto[], barcodes?: EvidenceBarcode[]): Promise<void> =>
      secureActionsRef.current.updateEvidenceMetadata(evidenceType, photos, barcodes),
    []
  )

  const updateEvidenceDocumentNumber = useCallback(
    (evidenceType: EvidenceDocumentType, documentNumber: string): Promise<void> =>
      secureActionsRef.current.updateEvidenceDocumentNumber(evidenceType, documentNumber),
    []
  )

  const removeEvidenceByType = useCallback(
    (evidenceType: EvidenceDocumentType): Promise<EvidenceEntry[]> =>
      secureActionsRef.current.removeEvidenceByType(evidenceType),
    []
  )

  const removeIncompleteEvidence = useCallback(async (): Promise<void> => {
    await secureActionsRef.current.removeIncompleteEvidence(evidenceRef.current)
  }, [])

  const truncateEvidence = useCallback(async (count: number): Promise<void> => {
    await secureActionsRef.current.truncateEvidence(evidenceRef.current, count)
  }, [])

  const clearAdditionalEvidence = useCallback(
    (): Promise<void> => secureActionsRef.current.clearAdditionalEvidence(),
    []
  )

  return useMemo(
    () => ({
      additionalEvidence,
      addEvidenceType,
      updateEvidenceMetadata,
      updateEvidenceDocumentNumber,
      removeEvidenceByType,
      removeIncompleteEvidence,
      truncateEvidence,
      clearAdditionalEvidence,
    }),
    [
      additionalEvidence,
      addEvidenceType,
      updateEvidenceMetadata,
      updateEvidenceDocumentNumber,
      removeEvidenceByType,
      removeIncompleteEvidence,
      truncateEvidence,
      clearAdditionalEvidence,
    ]
  )
}
