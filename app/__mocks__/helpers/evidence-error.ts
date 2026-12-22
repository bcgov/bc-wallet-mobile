import { AxiosAppError, ClientErrorHandlingPolicies } from '@/bcsc-theme/api/clientErrorPolicies'
import { formatIasAxiosResponseError, getAppErrorFromAxiosError } from '@/bcsc-theme/utils/axios-error-utils'
import { AxiosError } from 'axios'

const EVIDENCE_BASE_URL = 'https://example.com/evidence'

/**
 * Takes a failed evidence request through the same steps as the API client and BCSCApiClientProvider,
 * so a test receives the error its catch block would really see.
 *
 * @param status - The HTTP status of the response
 * @param request - The method, and the path under the evidence endpoint
 * @param handlers - The navigation dispatch and alerts available to whichever policy matches
 * @returns The resulting AppError and the policy that matched, if any
 */
export const mockEvidenceError = (
  status: number,
  { method, path }: { method: string; path: string },
  { dispatch = jest.fn(), alerts = {} }: { dispatch?: jest.Mock; alerts?: Record<string, jest.Mock> } = {}
) => {
  const endpoint = `${EVIDENCE_BASE_URL}${path}`
  const appError = getAppErrorFromAxiosError(
    formatIasAxiosResponseError(
      new AxiosError(
        `Request failed with status code ${status}`,
        status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE,
        { url: endpoint, method } as any,
        undefined,
        { status } as any
      )
    )
  ) as AxiosAppError

  const policy = ClientErrorHandlingPolicies.find((candidate) =>
    candidate.matches(appError, {
      endpoint,
      statusCode: status,
      apiEndpoints: { evidence: EVIDENCE_BASE_URL } as any,
    })
  )
  policy?.handle(appError, { logger: { info: jest.fn(), warn: jest.fn() }, navigation: { dispatch }, alerts } as any)
  appError.handled = policy !== undefined

  return { appError, policy }
}
