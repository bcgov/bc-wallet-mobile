import { contextHost } from './config.ts'
import { CliError, ExitCode } from './exit-codes.ts'
import { sendApiRequest, type ApiRequest } from './request.ts'
import type { HandlerContext } from './spec.ts'
import { normalizeUsercode } from './usercode.ts'

interface CardEvent {
  cardEventType: 'SUSPEND' | 'UNSUSPEND' | 'CANCEL'
  /** Opens the success line, e.g. "Suspended". */
  done: string
  /** The 400 sentence: the state this event needs, and the other causes IAS reports the same way. */
  rejected: string
  confirm?: (usercode: string, host: string) => NonNullable<ApiRequest['confirm']>
}

const CARD_OUTCOME_UNKNOWN =
  "The outcome is unknown; check the card's status before running the command again, because it may already have changed."

const accountPath = (usercode: string, action: string): string => `/accounts/${encodeURIComponent(usercode)}/${action}`

// 501 keeps the shared message: IAS says it does not implement the operation, so nothing was changed.
const serverErrors = (): Partial<Record<number, string>> =>
  Object.fromEntries(
    Array.from({ length: 100 }, (_, offset) => 500 + offset)
      .filter((status) => status !== 501)
      .map((status) => [
        status,
        `IAS answered with status ${status} after the request was sent, so it may or may not have changed the card. Check the card's status before running the command again.`,
      ])
  )

const errorsFor = (event: CardEvent, host: string): Partial<Record<number, string>> => ({
  400: event.rejected,
  404: `No card-status endpoint was found on ${host}. Check --hostname, and that the test API is deployed there.`,
  ...serverErrors(),
})

// IAS answers success with 200 and no body; a login page, another 2xx or an unreadable body is not proof of a write.
const isEmptyOk = async (response: Response): Promise<boolean> => {
  if (response.status !== 200) return false
  try {
    return (await response.text()) === ''
  } catch {
    return false
  }
}

const cardEvent =
  (event: CardEvent) =>
  async (ctx: HandlerContext): Promise<number> => {
    const usercode = normalizeUsercode(ctx.args.usercode)
    const host = contextHost(ctx)
    const response = await sendApiRequest(ctx, host, {
      method: 'POST',
      path: accountPath(usercode, 'card-status'),
      body: { cardEventType: event.cardEventType },
      errors: errorsFor(event, host),
      confirm: event.confirm?.(usercode, host),
      redirect: 'manual',
      outcomeUnknown: CARD_OUTCOME_UNKNOWN,
    })
    if (!response) return ExitCode.ok
    if (!(await isEmptyOk(response))) throw new CliError(`IAS answered unexpectedly. ${CARD_OUTCOME_UNKNOWN}`)
    ctx.io.stdout(`${event.done} the card for ${usercode} on ${host}.\n`)
    return ExitCode.ok
  }

export const suspend = cardEvent({
  cardEventType: 'SUSPEND',
  done: 'Suspended',
  rejected:
    'IAS rejected the suspension. It accepts one only while the current card is Activated. The usercode may be unknown or have no card, or the card may already be Suspended or Deactivated; if an earlier run failed without a clear answer, it may have worked.',
})

export const unsuspend = cardEvent({
  cardEventType: 'UNSUSPEND',
  done: 'Unsuspended',
  rejected:
    'IAS rejected the unsuspension. It accepts one only while the current card is Suspended. The usercode may be unknown or have no card, or the card may already be Activated, or Deactivated, which cannot be unsuspended; if an earlier run failed without a clear answer, it may have worked.',
})

export const cancel = cardEvent({
  cardEventType: 'CANCEL',
  done: 'Cancelled',
  rejected:
    'IAS rejected the cancellation. It accepts one only while the current card is Activated or Suspended. The usercode may be unknown or have no card, or the card may already be Deactivated; if an earlier run failed without a clear answer, it may have worked.',
  confirm: (usercode, host) => ({
    notice:
      'Cancelling deactivates the card, and `card unsuspend` cannot reverse it: IAS rejects every status change on a Deactivated card.',
    question: `Cancel the card for ${usercode} on ${host}?`,
  }),
})
