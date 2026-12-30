import { RequestLogRepository } from './request-log.repository.js'

const entry = (path: string) => ({
  time: new Date().toISOString(),
  method: 'GET',
  route: 'token',
  path,
  scenario: null,
})

describe('RequestLogRepository', () => {
  let repo: RequestLogRepository

  beforeEach(() => {
    repo = new RequestLogRepository()
  })

  it('returns entries newest first with a null status until completed', () => {
    const done = repo.open('a', entry('/1'))
    repo.open('a', entry('/2'))
    expect(repo.newestFirst('a').map((e) => [e.path, e.status])).toEqual([
      ['/2', null],
      ['/1', null],
    ])
    done(503)
    expect(repo.newestFirst('a')[1].status).toBe(503)
  })

  it('evicts the oldest entry past the cap and leaves other buckets alone', () => {
    repo.open('b', entry('/b'))
    for (let i = 0; i < 201; i++) repo.open('a', entry(`/${i}`))
    const paths = repo.newestFirst('a').map((e) => e.path)
    expect(paths).toEqual(Array.from({ length: 200 }, (_, i) => `/${200 - i}`))
    expect(repo.newestFirst('b')).toHaveLength(1)
  })

  it('does not bring back an entry completed after a clear or an eviction', () => {
    const cleared = repo.open('a', entry('/cleared'))
    repo.clear('a')
    cleared(200)
    expect(repo.newestFirst('a')).toEqual([])

    const evicted = repo.open('b', entry('/evicted'))
    for (let i = 0; i < 200; i++) repo.open('b', entry(`/${i}`))
    evicted(200)
    expect(repo.newestFirst('b').map((e) => e.path)).not.toContain('/evicted')
    expect(repo.newestFirst('b')).toHaveLength(200)
  })

  it('keeps the unattributed bucket apart from a client called "unattributed"', () => {
    repo.open(undefined, entry('/anon'))
    repo.open('unattributed', entry('/client'))
    expect(repo.newestFirst(undefined).map((e) => e.path)).toEqual(['/anon'])
    expect(repo.newestFirst('unattributed').map((e) => e.path)).toEqual(['/client'])
    repo.clear('unattributed')
    expect(repo.newestFirst(undefined)).toHaveLength(1)
    repo.clearAll()
    expect(repo.newestFirst(undefined)).toEqual([])
  })

  it('reports the time of the newest entry in a client bucket, never the unattributed one', () => {
    expect(repo.lastCallTime('a')).toBeUndefined()
    repo.open('a', { ...entry('/1'), time: '2026-01-01T00:00:00.000Z' })
    repo.open('a', { ...entry('/2'), time: '2026-01-01T00:00:05.000Z' })
    repo.open(undefined, { ...entry('/anon'), time: '2026-01-01T00:01:00.000Z' })
    expect(repo.lastCallTime('a')).toBe('2026-01-01T00:00:05.000Z')
    expect(repo.lastCallTime('unattributed')).toBeUndefined()
    repo.clear('a')
    expect(repo.lastCallTime('a')).toBeUndefined()
  })

  it('returns copies', () => {
    repo.open('a', entry('/1'))
    repo.newestFirst('a')[0].path = 'changed'
    expect(repo.newestFirst('a')[0].path).toBe('/1')
  })
})
