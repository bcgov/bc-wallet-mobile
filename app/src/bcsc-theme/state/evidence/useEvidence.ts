import { saveEvidence } from '@/bcsc-theme/services/evidence'
import { isCardEvidenceComplete } from '@/bcsc-theme/utils/card-utils'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useMemo, useRef } from 'react'
import {
  EvidenceBarcode,
  EvidenceDocumentType,
  EvidenceEntry,
  EvidencePhoto,
  selectAdditionalEvidence,
} from './selectors'

const isOfType = (entry: EvidenceEntry, evidenceType: EvidenceDocumentType) =>
  entry.evidenceType?.evidence_type === evidenceType.evidence_type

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
 *   `truncateEvidence` to keep only the first few, and `clearAdditionalEvidence` to drop them all.
 *   `removeIncompleteEvidence` and `truncateEvidence` save nothing when nothing would change.
 */
export const useEvidence = () => {
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const additionalEvidence = selectAdditionalEvidence(store)

  // Read through a ref, so the writes keep their identity as the IDs change
  const evidenceRef = useRef(additionalEvidence)
  evidenceRef.current = additionalEvidence

  // Shows the new IDs at once, then saves them where the next unlock reads them
  const replaceEvidence = useCallback(
    async (evidence: EvidenceEntry[]): Promise<void> => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA, payload: [evidence] })
      await saveEvidence(evidence, logger)
    },
    [dispatch, logger]
  )

  const addEvidenceType = useCallback(
    (evidenceType: EvidenceDocumentType): Promise<void> =>
      replaceEvidence([...evidenceRef.current, { evidenceType, metadata: [] }]),
    [replaceEvidence]
  )

  const updateEvidenceMetadata = useCallback(
    (evidenceType: EvidenceDocumentType, photos: EvidencePhoto[], barcodes?: EvidenceBarcode[]): Promise<void> =>
      replaceEvidence(
        evidenceRef.current.map((entry) =>
          isOfType(entry, evidenceType) ? { ...entry, metadata: photos, barcodes } : entry
        )
      ),
    [replaceEvidence]
  )

  const updateEvidenceDocumentNumber = useCallback(
    (evidenceType: EvidenceDocumentType, documentNumber: string): Promise<void> =>
      replaceEvidence(
        evidenceRef.current.map((entry) => (isOfType(entry, evidenceType) ? { ...entry, documentNumber } : entry))
      ),
    [replaceEvidence]
  )

  const removeEvidenceByType = useCallback(
    async (evidenceType: EvidenceDocumentType): Promise<EvidenceEntry[]> => {
      const left = evidenceRef.current.filter((entry) => !isOfType(entry, evidenceType))
      await replaceEvidence(left)
      return left
    },
    [replaceEvidence]
  )

  const removeIncompleteEvidence = useCallback(async (): Promise<void> => {
    const complete = evidenceRef.current.filter(isCardEvidenceComplete)
    if (complete.length < evidenceRef.current.length) {
      await replaceEvidence(complete)
    }
  }, [replaceEvidence])

  const truncateEvidence = useCallback(
    async (count: number): Promise<void> => {
      if (evidenceRef.current.length > count) {
        await replaceEvidence(evidenceRef.current.slice(0, count))
      }
    },
    [replaceEvidence]
  )

  const clearAdditionalEvidence = useCallback((): Promise<void> => replaceEvidence([]), [replaceEvidence])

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
