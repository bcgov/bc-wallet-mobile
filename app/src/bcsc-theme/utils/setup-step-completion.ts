import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { AccountSetupType, BCState } from '@/store'
import { selectAccountFlags } from '../state/account-flags/selectors'
import { selectCardInfo } from '../state/card-info/selectors'
import { selectDeviceCodes } from '../state/device-codes/selectors'
import { EvidenceEntry, selectAdditionalEvidence } from '../state/evidence/selectors'
import { selectVerificationProgress } from '../state/verification-progress/selectors'
import { selectVerificationState } from '../state/verification/selectors'

/**
 * Validates that an evidence item is fully completed.
 * An evidence is complete when:
 * - It has at least 1 photo | NOTE: Some evidence types may only require a photo (e.g. passport)
 * - It has a document number entered
 */
const isEvidenceComplete = (evidence: EvidenceEntry): boolean => {
  const hasRequiredPhotos = evidence.metadata.length >= 1
  const hasDocumentNumber = Boolean(evidence.documentNumber)
  return hasRequiredPhotos && hasDocumentNumber
}

interface IdStepStatus {
  registered: boolean
  nonPhotoBcscNeedsAdditionalCard: boolean
  nonBcscNeedsAdditionalCard: boolean
}

const computeIdStepStatus = (store: BCState): IdStepStatus => {
  const { cardProcess, serial } = selectCardInfo(store)
  const additionalEvidence = selectAdditionalEvidence(store)
  const hasSerial = Boolean(serial)
  const isCombinedCard = cardProcess === CardProcess.BCSCPhoto
  const isPhotoCard = cardProcess === CardProcess.BCSCPhoto
  const isNonPhotoCard = cardProcess === CardProcess.BCSCNonPhoto
  const isNonBCSCCards = cardProcess === CardProcess.NonBCSC

  const completedEvidenceCount = additionalEvidence.filter(isEvidenceComplete).length
  const hasCompletedPhotoIdEvidence = additionalEvidence.some(
    (item) => item.evidenceType?.has_photo && isEvidenceComplete(item)
  )

  const bcscRegistered = Boolean((isCombinedCard || isPhotoCard) && serial)
  const nonPhotoBcscRegistered = isNonPhotoCard && hasSerial && hasCompletedPhotoIdEvidence
  const nonBcscRegistered = isNonBCSCCards && completedEvidenceCount === 2

  return {
    registered: bcscRegistered || nonPhotoBcscRegistered || nonBcscRegistered,
    nonPhotoBcscNeedsAdditionalCard: isNonPhotoCard && hasSerial && !hasCompletedPhotoIdEvidence,
    nonBcscNeedsAdditionalCard: isNonBCSCCards && completedEvidenceCount === 1,
  }
}

const determineCurrentStep = (focused: {
  step1: boolean
  step2: boolean
  step3: boolean
  step4: boolean
  step5: boolean
}): StepCompletionResult['currentStep'] => {
  // Transfer users move an already-verified account onto this device by scanning a
  // QR code; they never complete the id/address/email/verify steps. Steps 1–4 are
  // derived purely from verification progress, so a fresh transfer user always
  // reports step1 as focused — transfer must therefore be resolved FIRST, otherwise
  // the branch is unreachable and the user is wrongly routed into regular verification.
  if (focused.step5) {
    return 'transfer'
  }
  if (focused.step1) {
    return 'id'
  }
  if (focused.step2) {
    return 'address'
  }
  if (focused.step3) {
    return 'email'
  }
  if (focused.step4) {
    return 'verify'
  }
  return null
}

export interface StepCompletionResult {
  id: {
    completed: boolean
    focused: boolean
    nonBcscNeedsAdditionalCard: boolean
    nonPhotoBcscNeedsAdditionalCard: boolean
  }
  address: { completed: boolean; focused: boolean }
  email: { completed: boolean; focused: boolean }
  verify: { completed: boolean; focused: boolean }
  transfer: { completed: boolean; focused: boolean }
  /** The currently focused step, or null if all complete */
  currentStep: 'id' | 'address' | 'email' | 'verify' | 'transfer' | null
  /** Whether all steps are completed */
  allCompleted: boolean
}

/**
 * Pure computation of which setup steps are complete / focused for the given store.
 *
 * Single source of truth for "which verification step is the user on?" — drives
 * `getResumeStepRoute` (initial-route + post-step navigation) and the
 * Start/Continue verification notification copy.
 *
 * Pure & React-free so callers can pass a "predicted" post-update store snapshot
 * to compute the next step before React commits the dispatched updates.
 */
export const computeSetupStepCompletion = (store: BCState): StepCompletionResult => {
  const { deviceCode } = selectDeviceCodes(store)
  const { emailAddress, isEmailVerified, userSkippedEmailVerification, userSubmittedVerificationVideo } =
    selectAccountFlags(store)

  const idStatus = computeIdStepStatus(store)

  const step4Completed = selectVerificationState(store).isVerified || userSubmittedVerificationVideo
  const step1Completed = step4Completed || idStatus.registered
  const step2Completed = step4Completed || (step1Completed && Boolean(deviceCode))
  const emailStepSatisfied = (Boolean(emailAddress) && isEmailVerified) || userSkippedEmailVerification
  const step3Completed = step4Completed || (step1Completed && emailStepSatisfied)

  const focused = {
    step1: !step1Completed,
    step2: step1Completed && !step2Completed,
    step3: step1Completed && step2Completed && !step3Completed,
    step4: step1Completed && step2Completed && step3Completed,
    step5: selectVerificationProgress(store).accountSetupType === AccountSetupType.TransferAccount,
  }

  return {
    id: {
      completed: step1Completed,
      focused: focused.step1,
      nonBcscNeedsAdditionalCard: idStatus.nonBcscNeedsAdditionalCard,
      nonPhotoBcscNeedsAdditionalCard: idStatus.nonPhotoBcscNeedsAdditionalCard,
    },
    address: { completed: step2Completed, focused: focused.step2 },
    email: { completed: step3Completed, focused: focused.step3 },
    verify: { completed: step4Completed, focused: focused.step4 },
    // leaving transfer.completed false: once the user has scanned they don't re-enter the transfer flow
    transfer: { completed: false, focused: focused.step5 },
    currentStep: determineCurrentStep(focused),
    allCompleted: step1Completed && step2Completed && step3Completed && step4Completed,
  }
}
