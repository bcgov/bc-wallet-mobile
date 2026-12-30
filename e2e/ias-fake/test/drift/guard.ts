import type { Server } from 'node:http'

import request from 'supertest'

import { CONTRACTS, NO_BODY } from './routes.js'

export type Observation = {
  persona: string
  route: string
  grant?: string
  part: string
  schema: string
  payload: unknown
}

export type EmptyBody = { persona: string; route: string; text: string }

type RequestLogEntry = { method: string; route: string; path: string; scenario: string | null }

export type ObserveArgs = {
  persona: string
  route: string
  method: string
  path: string
  /** The client the call is attributed to; omit for a call the fake logs as unattributed. */
  clientId?: string
  grant?: string
  res: request.Response
  /** Decrypts, verifies and decodes the response into its parts; not called for a faulted response. */
  extract?: (res: request.Response) => Promise<Record<string, unknown>> | Record<string, unknown>
}

export const describeObservation = (o: Pick<Observation, 'persona' | 'route' | 'grant' | 'part'>): string =>
  [o.persona, o.route, ...(o.grant === undefined ? [] : [o.grant]), o.part].join(' / ')

/**
 * Records each happy-path response for the contract check. A response a scenario faulted on purpose is
 * recognised by its request-log entry, before anything reads the response, and is left out.
 */
export class DriftGuard {
  readonly observations: Observation[] = []
  readonly empties: EmptyBody[] = []

  constructor(private readonly server: Server) {}

  async observe(args: ObserveArgs): Promise<'checked' | 'exempt'> {
    const entry = await this.logEntryFor(args)
    if (entry.scenario !== null) return 'exempt'

    const { persona, route, res } = args
    const noBody = NO_BODY[route]
    assertStatus(args, (CONTRACTS[route] ?? noBody)?.status)
    if (noBody === undefined) await this.recordParts(args)
    else this.empties.push({ persona, route, text: res.text })
    return 'checked'
  }

  private async recordParts({ persona, route, grant, res, extract }: ObserveArgs): Promise<void> {
    const parts = await extractParts(extract, res, { persona, route, grant })
    for (const [part, payload] of Object.entries(parts)) {
      const schema = CONTRACTS[route]?.parts[part]
      if (schema === undefined) throw new Error(`Route ${route} has no part ${part} in test/drift/routes.ts`)
      this.observations.push({ persona, route, grant, part, schema, payload })
    }
  }

  private async logEntryFor(args: ObserveArgs): Promise<RequestLogEntry> {
    const bucket = args.clientId === undefined ? { unattributed: 'true' } : { client_id: args.clientId }
    const res = await request(this.server).get('/__fake/requests').query(bucket)
    const newest = (res.body as { requests: RequestLogEntry[] }).requests[0]
    const call = `${args.method} ${args.path} (${args.route})`
    if (newest === undefined) throw new Error(`The request log has no entry for ${call}`)
    if (!isSameCall(newest, args)) {
      throw new Error(`The newest request-log entry is ${newest.method} ${newest.path} (${newest.route}), not ${call}`)
    }
    return newest
  }
}

const isSameCall = (entry: RequestLogEntry, { route, method, path }: ObserveArgs): boolean =>
  entry.route === route && entry.method === method && entry.path === path

const assertStatus = ({ persona, route, grant, res }: ObserveArgs, expected: number | undefined): void => {
  if (expected === undefined)
    throw new Error(`Route ${route} is in neither CONTRACTS nor NO_BODY in test/drift/routes.ts`)
  if (res.status !== expected) {
    const where = describeObservation({ persona, route, grant, part: 'status' })
    throw new Error(`${where}: expected ${expected}, got ${res.status}`)
  }
}

/** A response that cannot be decoded fails naming the call and the schemas it was checked against, not as a bare TypeError. */
const extractParts = async (
  extract: ObserveArgs['extract'],
  res: request.Response,
  call: { persona: string; route: string; grant?: string }
): Promise<Record<string, unknown>> => {
  if (!extract) return {}
  try {
    return await extract(res)
  } catch (cause) {
    const where = describeObservation({ ...call, part: '(decoding)' })
    const schemas = [...new Set(Object.values(CONTRACTS[call.route]?.parts ?? {}))].join(', ')
    const reason = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`${where}: could not read the response for ${schemas}: ${reason}`, { cause })
  }
}
