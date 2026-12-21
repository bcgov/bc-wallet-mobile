import { useEvidence } from '@/bcsc-theme/state/evidence/useEvidence'
import { AppEventCode } from '@/events/appEventCode'
import { initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { setEvidence } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'
import { EvidenceBarcode, EvidenceDocumentType, EvidenceEntry, EvidencePhoto } from './selectors'

const frontSide = { image_side_name: 'FRONT_SIDE' as const, image_side_label: 'Front', image_side_tip: '' }
const backSide = { image_side_name: 'BACK_SIDE' as const, image_side_label: 'Back', image_side_tip: '' }

const documentType = (
  evidence_type: string,
  image_sides: EvidenceDocumentType['image_sides']
): EvidenceDocumentType => ({
  evidence_type,
  has_photo: true,
  group: 'BRITISH COLUMBIA',
  group_sort_order: 1,
  sort_order: 1,
  collection_order: 'BOTH',
  document_reference_input_mask: '',
  document_reference_label: 'Number',
  document_reference_sample: '',
  image_sides,
  evidence_type_label: evidence_type,
})
const passport = documentType('passport', [frontSide])
const licence = documentType('drivers_licence', [frontSide, backSide])
const residentCard = documentType('permanent_resident_card', [frontSide, backSide])

const photo = (label: string): EvidencePhoto => ({
  label,
  content_type: 'image/jpeg',
  content_length: 1024,
  date: 1700000000,
  sha256: `${label}-sha`,
  file_path: `/evidence/${label}.jpg`,
})
const front = photo('FRONT_SIDE')
const back = photo('BACK_SIDE')
const barcode: EvidenceBarcode = { type: 'CODE_128', value: '0123456789' }

const passportCollected: EvidenceEntry = { evidenceType: passport, metadata: [front], documentNumber: 'AB123456' }
const licenceCollected: EvidenceEntry = { evidenceType: licence, metadata: [front, back], documentNumber: '1234567' }

const writes = [
  'addEvidenceType',
  'updateEvidenceMetadata',
  'updateEvidenceDocumentNumber',
  'removeEvidenceByType',
  'removeIncompleteEvidence',
  'truncateEvidence',
  'clearAdditionalEvidence',
] as const

const renderWithEvidence = (additionalEvidenceData: EvidenceEntry[] = []) =>
  renderHook(() => useEvidence(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, additionalEvidenceData } }}>
        {children}
      </BasicAppContext>
    ),
  })

// What the next unlock reads back: the IDs last saved to the device
const savedEvidence = () => jest.mocked(setEvidence).mock.lastCall?.[0]

describe('useEvidence', () => {
  it('returns the saved IDs in the order they were chosen', () => {
    const { result } = renderWithEvidence([licenceCollected, passportCollected])

    expect(result.current.additionalEvidence).toEqual([licenceCollected, passportCollected])
  })

  it('returns no IDs when none is saved', () => {
    const { result } = renderWithEvidence()

    expect(result.current.additionalEvidence).toEqual([])
  })

  it('adds a chosen ID after the others, with no photos yet', async () => {
    const { result } = renderWithEvidence([passportCollected])

    await act(async () => {
      await result.current.addEvidenceType(licence)
    })

    expect(result.current.additionalEvidence).toEqual([passportCollected, { evidenceType: licence, metadata: [] }])
    expect(savedEvidence()).toEqual(result.current.additionalEvidence)
  })

  it("saves an ID's photos and barcodes on that ID only", async () => {
    const { result } = renderWithEvidence([passportCollected, { evidenceType: licence, metadata: [] }])

    await act(async () => {
      await result.current.updateEvidenceMetadata(licence, [front, back], [barcode])
    })

    expect(result.current.additionalEvidence).toEqual([
      passportCollected,
      { evidenceType: licence, metadata: [front, back], barcodes: [barcode] },
    ])
    expect(savedEvidence()).toEqual(result.current.additionalEvidence)
  })

  it("saves an ID's number on that ID only", async () => {
    const { result } = renderWithEvidence([passportCollected, { evidenceType: licence, metadata: [front, back] }])

    await act(async () => {
      await result.current.updateEvidenceDocumentNumber(licence, '1234567')
    })

    expect(result.current.additionalEvidence).toEqual([passportCollected, licenceCollected])
    expect(savedEvidence()).toEqual(result.current.additionalEvidence)
  })

  it('removes an ID by its type and resolves with the IDs left', async () => {
    const { result } = renderWithEvidence([passportCollected, licenceCollected])

    let left: EvidenceEntry[] = []
    await act(async () => {
      left = await result.current.removeEvidenceByType(passport)
    })

    expect(left).toEqual([licenceCollected])
    expect(result.current.additionalEvidence).toEqual([licenceCollected])
    expect(savedEvidence()).toEqual(result.current.additionalEvidence)
  })

  describe('removeIncompleteEvidence', () => {
    it('keeps collected one- and two-sided IDs and drops one missing a side', async () => {
      const residentCardMissingBack = { evidenceType: residentCard, metadata: [front], documentNumber: 'PR1234' }
      const { result } = renderWithEvidence([passportCollected, residentCardMissingBack, licenceCollected])

      await act(async () => {
        await result.current.removeIncompleteEvidence()
      })

      expect(result.current.additionalEvidence).toEqual([passportCollected, licenceCollected])
      expect(savedEvidence()).toEqual(result.current.additionalEvidence)
    })

    it('drops an ID with all its photos but no number', async () => {
      const { result } = renderWithEvidence([passportCollected, { evidenceType: licence, metadata: [front, back] }])

      await act(async () => {
        await result.current.removeIncompleteEvidence()
      })

      expect(result.current.additionalEvidence).toEqual([passportCollected])
      expect(savedEvidence()).toEqual(result.current.additionalEvidence)
    })

    it('leaves the IDs alone when every one is collected', async () => {
      const { result } = renderWithEvidence([passportCollected, licenceCollected])
      const before = result.current.additionalEvidence

      await act(async () => {
        await result.current.removeIncompleteEvidence()
      })

      expect(result.current.additionalEvidence).toBe(before)
      expect(setEvidence).not.toHaveBeenCalled()
    })

    it('saves nothing when no ID is saved', async () => {
      const { result } = renderWithEvidence()

      await act(async () => {
        await result.current.removeIncompleteEvidence()
      })

      expect(result.current.additionalEvidence).toEqual([])
      expect(setEvidence).not.toHaveBeenCalled()
    })
  })

  describe('truncateEvidence', () => {
    it('keeps only the first IDs', async () => {
      const { result } = renderWithEvidence([passportCollected, licenceCollected])

      await act(async () => {
        await result.current.truncateEvidence(1)
      })

      expect(result.current.additionalEvidence).toEqual([passportCollected])
      expect(savedEvidence()).toEqual(result.current.additionalEvidence)
    })

    it('drops every ID when keeping none', async () => {
      const { result } = renderWithEvidence([passportCollected, licenceCollected])

      await act(async () => {
        await result.current.truncateEvidence(0)
      })

      expect(result.current.additionalEvidence).toEqual([])
      expect(savedEvidence()).toEqual(result.current.additionalEvidence)
    })

    it('leaves the IDs alone when the count covers them all', async () => {
      const { result } = renderWithEvidence([passportCollected, licenceCollected])
      const before = result.current.additionalEvidence

      await act(async () => {
        await result.current.truncateEvidence(2)
      })

      expect(result.current.additionalEvidence).toBe(before)
      expect(setEvidence).not.toHaveBeenCalled()
    })
  })

  it('clears every ID', async () => {
    const { result } = renderWithEvidence([passportCollected, licenceCollected])

    await act(async () => {
      await result.current.clearAdditionalEvidence()
    })

    expect(result.current.additionalEvidence).toEqual([])
    expect(savedEvidence()).toEqual(result.current.additionalEvidence)
  })

  it('rejects a write that native storage cannot keep, after updating what callers read', async () => {
    jest
      .mocked(setEvidence)
      .mockRejectedValueOnce(Object.assign(new Error('native E_SET_EVIDENCE_ERROR'), { code: 'E_SET_EVIDENCE_ERROR' }))
    const { result } = renderWithEvidence([passportCollected])

    await act(async () => {
      await expect(result.current.addEvidenceType(licence)).rejects.toMatchObject({
        appEvent: AppEventCode.NATIVE_STORAGE_WRITE_FAILED,
      })
    })

    expect(result.current.additionalEvidence).toEqual([passportCollected, { evidenceType: licence, metadata: [] }])
  })

  it('returns the same value across renders until the IDs change', () => {
    const { result, rerender } = renderWithEvidence([passportCollected])
    const before = result.current

    rerender({})

    expect(result.current).toBe(before)
  })

  it('keeps its writes the same after the IDs change, so effects can depend on them', async () => {
    const { result } = renderWithEvidence([passportCollected])
    const before = result.current

    await act(async () => {
      await result.current.addEvidenceType(licence)
    })

    expect(result.current.additionalEvidence).not.toBe(before.additionalEvidence)
    for (const write of writes) {
      expect(result.current[write]).toBe(before[write])
    }
  })

  it('runs a write kept from an earlier render on the latest IDs', async () => {
    const { result } = renderWithEvidence([passportCollected])
    const { addEvidenceType, truncateEvidence } = result.current

    await act(async () => {
      await addEvidenceType(licence)
    })
    await act(async () => {
      await addEvidenceType(residentCard)
    })

    // Adding to the IDs of the first render would drop the licence
    expect(result.current.additionalEvidence).toEqual([
      passportCollected,
      { evidenceType: licence, metadata: [] },
      { evidenceType: residentCard, metadata: [] },
    ])

    await act(async () => {
      await truncateEvidence(2)
    })

    // Counting the IDs of the first render would find nothing to drop
    expect(result.current.additionalEvidence).toEqual([passportCollected, { evidenceType: licence, metadata: [] }])
  })
})
