import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import type { BifoldLogger } from '@bifold/core'
import { EvidenceMetadata, setEvidence } from 'react-native-bcsc-core'
import { saveEvidence } from './evidence'

jest.mock('react-native-bcsc-core')

const mockSetEvidence = jest.mocked(setEvidence)

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as BifoldLogger

const nativeError = (code: string) => Object.assign(new Error(`native ${code}`), { code })

const passport: EvidenceMetadata = {
  evidenceType: {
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
  },
  metadata: [],
  documentNumber: 'AB123456',
}

describe('saveEvidence', () => {
  it('saves the IDs in place of the saved list', async () => {
    await saveEvidence([passport], logger)

    expect(mockSetEvidence).toHaveBeenCalledWith([passport])
  })

  it('rejects with the mapped error when the save is rejected', async () => {
    mockSetEvidence.mockRejectedValueOnce(nativeError('E_SET_EVIDENCE_ERROR'))

    const failure = saveEvidence([passport], logger)

    await expect(failure).rejects.toBeInstanceOf(AppError)
    await expect(failure).rejects.toMatchObject({ appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED })
  })
})
