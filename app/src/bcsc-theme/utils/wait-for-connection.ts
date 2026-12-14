import NetInfo from '@react-native-community/netinfo'

/**
 * Waits until the device has a network connection, or until `timeoutMs` passes.
 *
 * Resolves immediately when the device is already connected. Uses `isConnected` only: `isInternetReachable` gives
 * false negatives on VPNs and while the app is backgrounded on iOS, which would hold up a retry for no reason.
 * A `true` result means a network link is up, not that a request will succeed.
 *
 * @param timeoutMs - The longest to wait for a connection.
 * @returns `true` once connected, or `false` if still offline when the timeout passes.
 */
export const waitForConnection = (timeoutMs: number): Promise<boolean> =>
  new Promise((resolve) => {
    let done = false
    let unsubscribe = () => {}

    const finish = (online: boolean) => {
      if (done) {
        return
      }
      done = true
      clearTimeout(timer)
      unsubscribe()
      resolve(online)
    }

    const timer = setTimeout(() => finish(false), timeoutMs)

    unsubscribe = NetInfo.addEventListener(({ isConnected }) => {
      if (isConnected) {
        finish(true)
      }
    })

    // NetInfo calls the listener synchronously when it already has a state, before unsubscribe is assigned
    if (done) {
      unsubscribe()
    }
  })
