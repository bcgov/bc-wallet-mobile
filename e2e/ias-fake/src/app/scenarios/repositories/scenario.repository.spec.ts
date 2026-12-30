import type { Fault, ScenarioInput } from './scenario.repository.js'
import { ScenarioRepository } from './scenario.repository.js'

const fault = (status: number): Fault => ({ status, headers: {} })
const client = (clientId: string) => ({ kind: 'client' as const, clientId })

const input = (
  overrides: Partial<ScenarioInput> & { steps: ScenarioInput['steps']; target?: ScenarioInput['target'] }
): ScenarioInput => ({
  route: 'token',
  target: client('a'),
  sticky: false,
  echo: {},
  ...overrides,
})

const statuses = (repo: ScenarioRepository, calls: number, clientId = 'a') =>
  Array.from({ length: calls }, () => {
    const taken = repo.take('token', clientId)
    if (!taken) return 'none'
    return taken.fault ? taken.fault.status : 'pass'
  })

describe('ScenarioRepository', () => {
  let repo: ScenarioRepository

  beforeEach(() => {
    repo = new ScenarioRepository()
  })

  it('never ends a sticky scenario', () => {
    repo.upsert(input({ steps: [fault(503)], sticky: true }))
    expect(statuses(repo, 50)).toEqual(Array<number>(50).fill(503))
    expect(repo.list()[0].remaining).toBeNull()
  })

  it('ends a once scenario after one call', () => {
    repo.upsert(input({ steps: [fault(503)] }))
    expect(statuses(repo, 3)).toEqual([503, 'none', 'none'])
    expect(repo.list()).toEqual([])
  })

  it('ends an N-calls scenario after N calls and counts down', () => {
    repo.upsert(input({ steps: [fault(503), fault(503), fault(503)] }))
    expect(repo.list()[0].remaining).toBe(3)
    expect(statuses(repo, 1)).toEqual([503])
    expect(repo.list()[0].remaining).toBe(2)
    expect(statuses(repo, 4)).toEqual([503, 503, 'none', 'none'])
  })

  it('plays a sequence in order, passes on a null step, then removes it', () => {
    repo.upsert(input({ steps: [fault(503), null, fault(429)] }))
    expect(statuses(repo, 4)).toEqual([503, 'pass', 429, 'none'])
    expect(repo.list()).toEqual([])
  })

  it('replaces a scenario for the same target and route and restarts it', () => {
    const first = repo.upsert(input({ steps: [fault(503), fault(503)] }))
    statuses(repo, 1)
    const second = repo.upsert(input({ steps: [fault(500), fault(500)] }))
    expect(second.id).not.toBe(first.id)
    expect(second.remaining).toBe(2)
    expect(statuses(repo, 1)).toEqual([500])
  })

  it('lets a client scenario shadow a global one without consuming it', () => {
    const global = repo.upsert(input({ target: { kind: 'global' }, steps: [fault(500), fault(500)] }))
    const own = repo.upsert(input({ steps: [null, fault(503)] }))
    expect(repo.take('token', 'a')).toEqual({ id: own.id, fault: null })
    expect(repo.take('token', 'a')).toEqual({ id: own.id, fault: fault(503) })
    expect(repo.list({ kind: 'global' })[0].remaining).toBe(2)
    expect(repo.take('token', 'a')).toEqual({ id: global.id, fault: fault(500) })
    expect(repo.list({ kind: 'global' })[0].remaining).toBe(1)
    expect(repo.take('token', undefined)).toEqual({ id: global.id, fault: fault(500) })
    expect(repo.list({ kind: 'global' })).toEqual([])
  })

  it('keeps a client scenario away from other clients', () => {
    repo.upsert(input({ steps: [fault(503)], sticky: true }))
    expect(repo.take('token', 'b')).toBeUndefined()
    expect(repo.take('token', undefined)).toBeUndefined()
    expect(repo.take('other-route', 'a')).toBeUndefined()
  })

  it('does not let a client id of "global" see or clear global scenarios', () => {
    repo.upsert(input({ target: { kind: 'global' }, steps: [fault(500)], sticky: true }))
    expect(repo.list(client('global'))).toEqual([])
    repo.clearTarget(client('global'))
    expect(repo.list({ kind: 'global' })).toHaveLength(1)
    repo.upsert(input({ target: client('global'), steps: [fault(503)], sticky: true }))
    repo.clearTarget({ kind: 'global' })
    expect(repo.list(client('global'))).toHaveLength(1)
  })

  it('clearTarget leaves other targets alone', () => {
    repo.upsert(input({ target: client('a'), steps: [fault(503)], sticky: true }))
    repo.upsert(input({ target: client('b'), steps: [fault(503)], sticky: true }))
    repo.upsert(input({ target: { kind: 'global' }, steps: [fault(503)], sticky: true }))
    repo.clearTarget(client('a'))
    expect(repo.list(client('a'))).toEqual([])
    expect(repo.list(client('b'))).toHaveLength(1)
    expect(repo.list({ kind: 'global' })).toHaveLength(1)
    repo.clearAll()
    expect(repo.list()).toEqual([])
  })

  it('echoes a transport fault as set', () => {
    const latency: Fault = { kind: 'latency', ms: 250 }
    const drop: Fault = { kind: 'drop' }
    const view = repo.upsert(input({ steps: [latency, drop, null], echo: { sequence: [latency, drop, 'pass'] } }))
    expect(view.sequence).toEqual([{ kind: 'latency', ms: 250 }, { kind: 'drop' }, 'pass'])
    expect(view.sequence?.[1]).not.toHaveProperty('headers')
  })
})
