// Exercises the real @credo-ts/didcomm build patched by
// .yarn/patches/@credo-ts-didcomm-npm-0.7.0-e7c274e2fd.patch (#5144).
// Delete each describe block when its part of the patch is dropped.
import { W3cCredentialRepository } from '@credo-ts/core'
import {
  DidCommConnectionRecord,
  DidCommCredentialExchangeRecord,
  DidCommCredentialRole,
  DidCommCredentialState,
  DidCommMediationRecipientApi,
  DidCommMediationRecord,
  DidCommMediationRole,
  DidCommMediationState,
  DidCommRevocationNotificationService,
  DidCommRevocationNotificationV1Message,
  DidCommRevocationNotificationV2Message,
} from '@credo-ts/didcomm'

const connection = { id: 'conn-1' } as DidCommConnectionRecord
const agentContext = { contextCorrelationId: 'default' }

const mediationRecord = (state: DidCommMediationState, tags: { default?: boolean } = {}) =>
  new DidCommMediationRecord({
    connectionId: connection.id,
    threadId: `thread-${state}`,
    state,
    role: DidCommMediationRole.Recipient,
    tags,
  })

const makeApi = (existing: DidCommMediationRecord | null) => {
  const granted = mediationRecord(DidCommMediationState.Granted)
  const mediationRecipientService = {
    findByConnectionId: jest.fn().mockResolvedValue(existing),
    setDefaultMediator: jest.fn().mockResolvedValue(undefined),
  }
  const mediationRepository = { delete: jest.fn().mockResolvedValue(undefined) }
  const logger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }

  const api = new DidCommMediationRecipientApi(
    mediationRecipientService as never,
    {} as never, // connectionService
    {} as never, // dids
    {} as never, // messageSender
    {} as never, // eventEmitter
    {} as never, // discoverFeaturesApi
    {} as never, // messagePickupApi
    mediationRepository as never,
    {} as never, // routingService
    logger as never,
    agentContext as never,
    {} as never, // stop$
    {} as never // mediationRecipientModuleConfig
  )
  const requestAndAwaitGrant = jest.spyOn(api, 'requestAndAwaitGrant').mockResolvedValue(granted)

  return { api, granted, mediationRecipientService, mediationRepository, requestAndAwaitGrant }
}

describe('DidCommMediationRecipientApi.provision patch', () => {
  it('requests mediation and makes the grant the default on first use', async () => {
    const { api, granted, mediationRecipientService, requestAndAwaitGrant } = makeApi(null)

    await expect(api.provision(connection)).resolves.toBe(granted)

    expect(requestAndAwaitGrant).toHaveBeenCalledWith(connection, 60000)
    expect(mediationRecipientService.setDefaultMediator).toHaveBeenCalledWith(agentContext, granted)
  })

  it('leaves a granted default mediator as it is', async () => {
    const existing = mediationRecord(DidCommMediationState.Granted, { default: true })
    const { api, mediationRecipientService, mediationRepository, requestAndAwaitGrant } = makeApi(existing)

    await expect(api.provision(connection)).resolves.toBe(existing)

    expect(requestAndAwaitGrant).not.toHaveBeenCalled()
    expect(mediationRecipientService.setDefaultMediator).not.toHaveBeenCalled()
    expect(mediationRepository.delete).not.toHaveBeenCalled()
  })

  it.each([
    ['never set', {}],
    ['moved to another mediator', { default: false }],
  ])('makes a mediation granted earlier the default when the default was %s', async (_, tags) => {
    // The grant arrived after the 60 s wait timed out, so the setup never set the default
    const existing = mediationRecord(DidCommMediationState.Granted, tags)
    const { api, mediationRecipientService, mediationRepository, requestAndAwaitGrant } = makeApi(existing)

    await expect(api.provision(connection)).resolves.toBe(existing)

    expect(mediationRecipientService.setDefaultMediator).toHaveBeenCalledWith(agentContext, existing)
    expect(requestAndAwaitGrant).not.toHaveBeenCalled()
    expect(mediationRepository.delete).not.toHaveBeenCalled()
  })

  it.each([DidCommMediationState.Requested, DidCommMediationState.Denied])(
    'discards a %s mediation, requests it again and makes the grant the default',
    async (state) => {
      const stale = mediationRecord(state)
      const { api, granted, mediationRecipientService, mediationRepository, requestAndAwaitGrant } = makeApi(stale)

      await expect(api.provision(connection)).resolves.toBe(granted)

      expect(mediationRepository.delete).toHaveBeenCalledWith(agentContext, stale)
      expect(requestAndAwaitGrant).toHaveBeenCalledWith(connection, 60000)
      // A grant finds its record by connection id, so the stale record must be gone before the new request exists
      expect(mediationRepository.delete.mock.invocationCallOrder[0]).toBeLessThan(
        requestAndAwaitGrant.mock.invocationCallOrder[0]
      )
      expect(mediationRecipientService.setDefaultMediator).toHaveBeenCalledWith(agentContext, granted)
    }
  )

  it('rejects without setting a default when the mediator still cannot be reached', async () => {
    const { api, mediationRecipientService, requestAndAwaitGrant } = makeApi(
      mediationRecord(DidCommMediationState.Requested)
    )
    const unreachable = new Error('Message is undeliverable to connection conn-1')
    requestAndAwaitGrant.mockRejectedValue(unreachable)

    await expect(api.provision(connection)).rejects.toBe(unreachable)

    expect(mediationRecipientService.setDefaultMediator).not.toHaveBeenCalled()
  })
})

describe('DidCommRevocationNotificationService unqualified revocation registry id patch', () => {
  type Query = Record<string, unknown>
  type Tagged = { id: string; getTags: () => Record<string, unknown> }

  // Askar's tag matching for the queries the service builds: equality, array tags (every item present), $or, $and
  const matches = (tags: Record<string, unknown>, query: Query): boolean =>
    Object.entries(query).every(([key, value]) => {
      if (key === '$or') {
        return (value as Query[]).some((q) => matches(tags, q))
      }
      if (key === '$and') {
        return (value as Query[]).every((q) => matches(tags, q))
      }
      if (Array.isArray(value)) {
        const tag = tags[key]
        return Array.isArray(tag) && value.every((item) => tag.includes(item))
      }
      return tags[key] === value
    })

  const repositoryOf = <T extends Tagged>(records: T[]) => {
    const findByQuery = jest.fn(async (_ctx: unknown, query: Query) =>
      records.filter((record) => matches(record.getTags(), query))
    )
    const findSingleByQuery = jest.fn(async (ctx: unknown, query: Query) => {
      const found = await findByQuery(ctx, query)
      if (found.length > 1) {
        throw new Error('RecordDuplicateError')
      }
      return found[0] ?? null
    })
    const getSingleByQuery = jest.fn(async (ctx: unknown, query: Query) => {
      const found = await findSingleByQuery(ctx, query)
      if (!found) {
        throw new Error('RecordNotFoundError')
      }
      return found
    })
    return { findByQuery, findSingleByQuery, getSingleByQuery, update: jest.fn().mockResolvedValue(undefined) }
  }

  const DID = 'WgWxqztrNooG92RXvxSTWv'
  const UNQUALIFIED_REV_REG = `${DID}:4:${DID}:3:CL:20:default:CL_ACCUM:0`
  const QUALIFIED_REV_REG = `did:indy:bcovrin:test:${DID}/anoncreds/v0/REV_REG_DEF/20/default/0`
  const CRED_REV_ID = '5'
  const W3C_ID = 'w3c-1'

  // Tags as each holder format service sets them on the exchange record when it stores the credential:
  // the anoncreds format sets only the qualified id, the legacy indy format sets both
  const exchangeRecord = (format: 'anoncreds' | 'indy', connectionId = connection.id) =>
    new DidCommCredentialExchangeRecord({
      connectionId,
      threadId: 'thread-1',
      state: DidCommCredentialState.Done,
      role: DidCommCredentialRole.Holder,
      protocolVersion: 'v2',
      credentials: [{ credentialRecordType: 'w3c', credentialRecordId: W3C_ID }],
      tags: {
        anonCredsRevocationRegistryId: QUALIFIED_REV_REG,
        anonCredsCredentialRevocationId: CRED_REV_ID,
        ...(format === 'indy' && { anonCredsUnqualifiedRevocationRegistryId: UNQUALIFIED_REV_REG }),
      },
    })

  // The holder tags every stored AnonCreds W3C credential from an indy issuer with both forms of the id
  const w3cRecord: Tagged = {
    id: W3C_ID,
    getTags: () => ({
      anonCredsRevocationRegistryId: QUALIFIED_REV_REG,
      anonCredsUnqualifiedRevocationRegistryId: UNQUALIFIED_REV_REG,
      anonCredsCredentialRevocationId: CRED_REV_ID,
    }),
  }

  const makeService = (exchangeRecords: DidCommCredentialExchangeRecord[], w3cRecords: Tagged[] = [w3cRecord]) => {
    const credentialRepository = repositoryOf(exchangeRecords)
    const w3cCredentialRepository = repositoryOf(w3cRecords)
    const eventEmitter = { emit: jest.fn() }
    const logger = { trace: jest.fn(), debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }
    const revocationAgentContext = {
      dependencyManager: {
        resolve: (token: unknown) => {
          if (token === W3cCredentialRepository) {
            return w3cCredentialRepository
          }
          throw new Error(`Unexpected dependency ${String(token)}`)
        },
      },
    }
    const service = new DidCommRevocationNotificationService(
      credentialRepository as never,
      eventEmitter as never,
      logger as never
    )
    const messageContext = (message: unknown) =>
      ({ message, agentContext: revocationAgentContext, assertReadyConnection: () => connection }) as never

    const receiveV1 = (revocationRegistryId: string) =>
      service.v1ProcessRevocationNotification(
        messageContext(
          new DidCommRevocationNotificationV1Message({
            issueThread: `indy::${revocationRegistryId}::${CRED_REV_ID}`,
            comment: 'revoked',
          })
        )
      )
    const receiveV2 = (revocationRegistryId: string, revocationFormat: string) =>
      service.v2ProcessRevocationNotification(
        messageContext(
          new DidCommRevocationNotificationV2Message({
            credentialId: `${revocationRegistryId}::${CRED_REV_ID}`,
            revocationFormat,
            comment: 'revoked',
          })
        )
      )

    return { credentialRepository, w3cCredentialRepository, eventEmitter, logger, receiveV1, receiveV2 }
  }

  const expectRevoked = (
    record: DidCommCredentialExchangeRecord,
    { credentialRepository, eventEmitter, logger }: ReturnType<typeof makeService>
  ) => {
    expect(logger.warn).not.toHaveBeenCalled()
    expect(record.revocationNotification?.comment).toBe('revoked')
    expect(credentialRepository.update).toHaveBeenCalledWith(expect.anything(), record)
    expect(eventEmitter.emit).toHaveBeenCalledTimes(1)
  }

  const expectDropped = (
    record: DidCommCredentialExchangeRecord,
    { credentialRepository, eventEmitter, logger }: ReturnType<typeof makeService>
  ) => {
    expect(logger.warn).toHaveBeenCalledWith('Failed to process revocation notification message', expect.anything())
    expect(record.revocationNotification).toBeUndefined()
    expect(credentialRepository.update).not.toHaveBeenCalled()
    expect(eventEmitter.emit).not.toHaveBeenCalled()
  }

  it('marks an anoncreds-format credential revoked from a v1 notification with the unqualified id', async () => {
    const record = exchangeRecord('anoncreds')
    const harness = makeService([record])

    await harness.receiveV1(UNQUALIFIED_REV_REG)

    expectRevoked(record, harness)
  })

  it.each(['indy-anoncreds', 'anoncreds'])(
    'marks an anoncreds-format credential revoked from a v2 %s notification with the unqualified id',
    async (revocationFormat) => {
      const record = exchangeRecord('anoncreds')
      const harness = makeService([record])

      await harness.receiveV2(UNQUALIFIED_REV_REG, revocationFormat)

      expectRevoked(record, harness)
    }
  )

  it('finds an indy-format credential by its own tags without looking at the W3C records', async () => {
    const record = exchangeRecord('indy')
    const harness = makeService([record])

    await harness.receiveV1(UNQUALIFIED_REV_REG)

    expectRevoked(record, harness)
    expect(harness.w3cCredentialRepository.findByQuery).not.toHaveBeenCalled()
  })

  it('finds a credential by the qualified id without looking at the W3C records', async () => {
    const record = exchangeRecord('anoncreds')
    const harness = makeService([record])

    await harness.receiveV2(QUALIFIED_REV_REG, 'anoncreds')

    expectRevoked(record, harness)
    expect(harness.w3cCredentialRepository.findByQuery).not.toHaveBeenCalled()
  })

  it('ignores a notification from a connection other than the one the credential came over', async () => {
    const record = exchangeRecord('anoncreds', 'other-issuer-connection')
    const harness = makeService([record])

    await harness.receiveV1(UNQUALIFIED_REV_REG)

    expectDropped(record, harness)
  })

  it('drops a notification that matches no stored credential', async () => {
    const record = exchangeRecord('anoncreds')
    const harness = makeService([record], [])

    await harness.receiveV1(UNQUALIFIED_REV_REG)

    expectDropped(record, harness)
  })

  it('does not look at the W3C records for a qualified id that matches nothing', async () => {
    const record = exchangeRecord('anoncreds')
    const harness = makeService([record])
    const otherQualified = QUALIFIED_REV_REG.replace('/20/', '/21/')

    await harness.receiveV2(otherQualified, 'anoncreds')

    expectDropped(record, harness)
    expect(harness.w3cCredentialRepository.findByQuery).not.toHaveBeenCalled()
  })
})
