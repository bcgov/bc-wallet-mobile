/** One element of the app's `barcodes` array (`buildBarcodePayload`); only these fields are read. */
export type BarcodeEntry = { type?: unknown; value?: unknown; birthdate?: unknown }

export type CardFields = { csn: string; birthDate: string }
