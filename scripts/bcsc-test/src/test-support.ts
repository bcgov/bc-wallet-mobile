/** The text of a request body that may be a string or, for non-replayable writes, a stream. */
export const bodyText = async (body: unknown): Promise<string> =>
  typeof body === 'string' ? body : new Response(body as ReadableStream).text()
