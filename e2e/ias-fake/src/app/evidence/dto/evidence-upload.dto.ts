export type UploadResponse = { label?: string; upload_uri: string }

export type DeclaredUpload = {
  label?: string
  declared: { contentType: string; contentLength: number; sha256?: string }
}
