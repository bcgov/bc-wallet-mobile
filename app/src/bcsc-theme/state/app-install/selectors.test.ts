import { selectAppInstall } from '@/bcsc-theme/state/app-install/selectors'
import { BCSCState, BCState, initialState } from '@/store'

const stateWith = (bcsc: Partial<BCSCState>): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, ...bcsc },
})

describe('selectAppInstall', () => {
  it('reads the install details', () => {
    const install = selectAppInstall(
      stateWith({
        installId: 'install-id',
        appBuildHistory: [
          { version: '4.1.0', build: '200' },
          { version: '4.0.0', build: '100' },
        ],
        registeredBuild: { version: '4.0.0', build: '100' },
      })
    )

    expect(install).toEqual({
      installId: 'install-id',
      buildHistory: [
        { version: '4.1.0', build: '200' },
        { version: '4.0.0', build: '100' },
      ],
      registeredBuild: { version: '4.0.0', build: '100' },
    })
  })

  it('reads an install with nothing recorded yet', () => {
    const install = selectAppInstall(stateWith({ appBuildHistory: undefined as never }))

    expect(install).toEqual({ installId: undefined, buildHistory: [], registeredBuild: undefined })
  })
})
