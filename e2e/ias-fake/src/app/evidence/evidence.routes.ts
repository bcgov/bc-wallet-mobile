/** Module-local route names; `IasRoute.Evidence` tags no handler, so a scenario on it never fires. */
export const EvidenceRoute = {
  EmailCreate: 'evidence_email_create',
  EmailConfirm: 'evidence_email_confirm',
  Metadata: 'evidence_metadata',
  VerificationCreate: 'evidence_verification_create',
  VerificationPrompts: 'evidence_verification_prompts',
  VerificationSubmit: 'evidence_verification_submit',
  VerificationStatus: 'evidence_verification_status',
  VerificationCancel: 'evidence_verification_cancel',
  PhotoCreate: 'evidence_photo_create',
  VideoCreate: 'evidence_video_create',
  DocumentCreate: 'evidence_document_create',
  Upload: 'evidence_upload',
} as const
