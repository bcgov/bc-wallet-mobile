import { ServerStatusResponseData } from '@/bcsc-theme/api/hooks/useConfigApi'
import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { FIVE_MINUTES_IN_SECONDS } from '@/constants'
import { SystemCheckNavigation, SystemCheckStrategy, SystemCheckUtils } from './system-checks'
import { closeSystemModal, openSystemModal } from './system-modal'

/** The device clock against the server's, from the last status check */
export interface ClockReading {
  isClockSkewed: boolean
  clockSkewSeconds: number | null
}

/**
 * Reads the clock from a status response: the server's Date header against the device time it arrived at.
 *
 * @param serverStatus - The last status response, or null when there is none.
 * @returns Seconds the server is ahead of the device (negative when behind), null without a response.
 */
export const getClockReading = (serverStatus: ServerStatusResponseData | null): ClockReading => {
  if (!serverStatus) {
    return { isClockSkewed: false, clockSkewSeconds: null }
  }

  const clockSkewSeconds = (serverStatus.serverTimestamp.getTime() - serverStatus.deviceTimestamp.getTime()) / 1000

  return { isClockSkewed: Math.abs(clockSkewSeconds) >= FIVE_MINUTES_IN_SECONDS, clockSkewSeconds }
}

/**
 * Opens the blocking clock screen. Skipped on the startup LoadingScreen; the check runs again once a phase
 * stack is up (see `useSystemModalsOnPhaseStack`).
 *
 * @param navigation - Navigation whose `getState()` is the phase stack's state.
 */
export const showClockSkewModal = (navigation: SystemCheckNavigation): void => {
  openSystemModal(navigation, BCSCModals.ClockSkew)
}

/**
 * System check that blocks the app while the device clock is too far off the server's for signed requests,
 * and lifts the block once it is back in sync.
 */
export class ServerClockSkewSystemCheck implements SystemCheckStrategy {
  constructor(
    private readonly clock: ClockReading,
    private readonly navigation: SystemCheckNavigation,
    private readonly utils: SystemCheckUtils
  ) {}

  runCheck() {
    return !this.clock.isClockSkewed
  }

  onFail() {
    const skewSeconds = this.clock.clockSkewSeconds ?? 0
    this.utils.logger.warn('[ServerClockSkewSystemCheck] Server clock skew detected', {
      observedSkewSeconds: Math.abs(skewSeconds),
      deviceClock: skewSeconds > 0 ? 'behind' : 'ahead',
      maxAllowedSkewSeconds: FIVE_MINUTES_IN_SECONDS,
    })

    showClockSkewModal(this.navigation)
  }

  onSuccess() {
    // No reading (a failed status check) doesn't show the clock is fixed
    if (this.clock.clockSkewSeconds === null) {
      return
    }

    closeSystemModal(this.navigation, BCSCModals.ClockSkew)
  }
}
