export type ClientView = {
  client_id: string
  /** `client_name` as registered; null when the client sent none. */
  client_name: string | null
  /** True when an Approved or Completed device code binds the client to an identity. */
  enrolled: boolean
  /** ISO 8601 arrival time of the client's newest logged call; null when none is logged. */
  last_call: string | null
}

export type ClientsView = { clients: ClientView[] }

export type CatalogueView = { routes: { route: string; faults: { name: string; status: number }[] }[] }
