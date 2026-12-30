export interface Resettable {
  /** Drops all state, restoring any seed data. */
  resetAll(): void
  /** Drops the state belonging to one client (device registration). */
  reset(clientId: string): void
}
