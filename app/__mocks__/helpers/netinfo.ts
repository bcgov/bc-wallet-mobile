import NetInfo, { NetInfoChangeHandler, NetInfoState } from '@react-native-community/netinfo'

type NetworkState = Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>

/**
 * Drives the global NetInfo jest mock the way the real module behaves: a new listener is called synchronously with
 * the current state, and each later change reaches every listener still subscribed.
 */
export const mockNetwork = (initial: Partial<NetworkState> = {}) => {
  let state = { isConnected: true, isInternetReachable: true, ...initial } as NetInfoState
  const listeners = new Set<NetInfoChangeHandler>()

  jest.mocked(NetInfo.addEventListener).mockImplementation((listener) => {
    listeners.add(listener)
    listener(state)
    return () => {
      listeners.delete(listener)
    }
  })

  return {
    setConnected: (isConnected: boolean) => {
      state = { ...state, isConnected } as NetInfoState
      // Copied so a listener that unsubscribes while being notified doesn't change the set mid-loop
      ;[...listeners].forEach((listener) => listener(state))
    },
    get listenerCount() {
      return listeners.size
    },
  }
}
