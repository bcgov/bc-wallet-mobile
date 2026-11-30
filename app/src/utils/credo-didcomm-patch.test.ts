// Exercises the real @credo-ts/didcomm build patched by
// .yarn/patches/@credo-ts-didcomm-npm-0.7.0-e7c274e2fd.patch (#5144).
// Delete these cases when the provision() part of the patch is dropped.
import {
  DidCommConnectionRecord,
  DidCommMediationRecipientApi,
  DidCommMediationRecord,
  DidCommMediationRole,
  DidCommMediationState,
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
