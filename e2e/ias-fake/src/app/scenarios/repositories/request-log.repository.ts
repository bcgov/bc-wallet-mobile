import { Injectable } from '@nestjs/common'

import type { RequestLogEntry } from '../dto/request-log.dto.js'

export const MAX_ENTRIES_PER_TARGET = 200

/**
 * Client buckets and the unattributed bucket are separate, so a client id can never
 * collide with the unattributed one. The number of buckets is unbounded until a reset.
 */
@Injectable()
export class RequestLogRepository {
  private readonly clients = new Map<string, RequestLogEntry[]>()
  private unattributed: RequestLogEntry[] = []

  /**
   * Inserts the entry with a null status and returns the callback that fills it in.
   * The callback only mutates this entry, so completing a call whose entry was cleared
   * or evicted does not bring it back.
   */
  open(clientId: string | undefined, entry: Omit<RequestLogEntry, 'status'>): (status: number) => void {
    const logged: RequestLogEntry = { ...entry, status: null }
    const bucket = clientId === undefined ? this.unattributed : this.bucketFor(clientId)
    bucket.push(logged)
    if (bucket.length > MAX_ENTRIES_PER_TARGET) bucket.shift()
    return (status) => {
      logged.status = status
    }
  }

  newestFirst(clientId: string | undefined): RequestLogEntry[] {
    const bucket = clientId === undefined ? this.unattributed : (this.clients.get(clientId) ?? [])
    return bucket.map((entry) => ({ ...entry })).reverse()
  }

  /** The unattributed bucket never counts. */
  lastCallTime(clientId: string): string | undefined {
    return this.clients.get(clientId)?.at(-1)?.time
  }

  clear(clientId: string): void {
    this.clients.delete(clientId)
  }

  clearAll(): void {
    this.clients.clear()
    this.unattributed = []
  }

  private bucketFor(clientId: string) {
    const existing = this.clients.get(clientId)
    if (existing) return existing
    const created: RequestLogEntry[] = []
    this.clients.set(clientId, created)
    return created
  }
}
