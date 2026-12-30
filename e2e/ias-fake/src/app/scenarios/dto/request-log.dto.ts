export type RequestLogEntry = {
  /** ISO 8601, arrival time. */
  time: string
  method: string
  /** The RouteName value. */
  route: string
  /** `req.path`, no query string. */
  path: string
  /** Null while in flight, when the connection closed first, or for a call a scenario dropped, hung or abandoned. */
  status: number | null
  /** Id of the scenario that applied a fault to the call; null on any pass-through, including an explicit 'pass' step. */
  scenario: string | null
}
