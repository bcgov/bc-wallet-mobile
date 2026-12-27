import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { ScreenWrapper, useTheme } from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import React from 'react'
import TransferScanLockoutContent from './TransferScanLockoutContent'
import { useTransferScanLockoutViewModel } from './useTransferScanLockoutViewModel'

type TransferScanLockoutScreenProps = {
  navigation: StackNavigationProp<BCSCMainStackParams, BCSCScreens.TransferScanLockout>
}

const TransferScanLockoutScreen = ({ navigation }: TransferScanLockoutScreenProps) => {
  const { Spacing } = useTheme()
  const { isWaiting, minutes, handleOpenHelp } = useTransferScanLockoutViewModel(navigation)

  return (
    <ScreenWrapper padded={false} scrollViewContainerStyle={{ padding: Spacing.lg, gap: Spacing.md }}>
      {isWaiting ? <TransferScanLockoutContent minutes={minutes} onOpenHelp={handleOpenHelp} /> : null}
    </ScreenWrapper>
  )
}

export default TransferScanLockoutScreen
