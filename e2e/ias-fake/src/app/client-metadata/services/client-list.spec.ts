import { clientList } from './client-list.js'

const PROCESS_SETS = [
  [
    'IDIM L3 Remote BCSC Photo Identity Verification',
    'IDIM L3 Remote BCSC Non-Photo Identity Verification',
    'IDIM L3 Remote Non-BCSC Identity Verification',
  ],
  ['IDIM L3 Remote BCSC Photo Identity Verification', 'IDIM L3 Remote BCSC Non-Photo Identity Verification'],
  ['IDIM L3 Remote BCSC Photo Identity Verification'],
]

const on = (base: string) => clientList((path) => `${base}${path}`)

describe('clientList', () => {
  const clients = on('http://10.0.2.2:3000')

  it('has exactly one account client, found by the app through account_endpoint + "/"', () => {
    expect(clients.filter(({ client_uri }) => client_uri === 'http://10.0.2.2:3000/account/')).toHaveLength(1)
  })

  it('holds no null or undefined value', () => {
    for (const client of clients) {
      for (const value of Object.values(client)) expect(value ?? null).not.toBeNull()
    }
  })

  it('gives every sort order as a positive integer', () => {
    const orders = clients.flatMap(({ service_listing_sort_order: order }) => (order === undefined ? [] : [order]))
    expect(orders.length).toBeGreaterThan(0)
    for (const order of orders) expect(Number.isInteger(order) && order > 0).toBe(true)
  })

  it('gives every client one of the three process sets', () => {
    for (const { allowed_identification_processes: processes } of clients) {
      expect(PROCESS_SETS).toContainEqual(processes)
    }
  })

  it('differs between two bases only in the base', () => {
    const first = JSON.stringify(on('http://localhost:3000'))
    const second = JSON.stringify(on('https://other.example.test'))
    expect(first.replaceAll('http://localhost:3000', 'BASE')).toBe(
      second.replaceAll('https://other.example.test', 'BASE')
    )
  })

  it('gives every entry its own credential_types_accepted array', () => {
    const [first, ...others] = on('http://localhost:3000')
    first.credential_types_accepted.push('token')
    for (const other of others) expect(other.credential_types_accepted).toEqual(['app'])
    for (const fresh of on('http://localhost:3000')) expect(fresh.credential_types_accepted).toEqual(['app'])
  })
})
