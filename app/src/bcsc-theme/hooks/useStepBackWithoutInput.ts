import { useIsFocused } from '@react-navigation/native'
import { useEffect, useRef } from 'react'

type StepBackWithoutInputOptions = {
  /** Logs the problem. Runs once each time the input goes missing, however often the screen renders. */
  report: () => void
  /** Leaves the screen. Runs once the screen is the one in view. */
  stepBack: () => void
}

/**
 * For a screen left without something it cannot render without, such as a route param or a value in
 * the store: reports it once, then steps back as soon as the screen is the one in view. The screen
 * renders nothing in the meantime. Throwing instead would put the app's error screen over a problem
 * the screen before can simply redo.
 *
 * @param missing - Whether the screen lacks what it needs
 * @param options - How to report the problem, and how to step back
 */
export const useStepBackWithoutInput = (missing: boolean, { report, stepBack }: StepBackWithoutInputOptions): void => {
  const isFocused = useIsFocused()
  // Read through refs, so callbacks written inline don't re-run the effects and report or step back twice
  const reportRef = useRef(report)
  const stepBackRef = useRef(stepBack)

  useEffect(() => {
    reportRef.current = report
    stepBackRef.current = stepBack
  }, [report, stepBack])

  useEffect(() => {
    if (missing) {
      reportRef.current()
    }
  }, [missing])

  // Under another screen it waits: a step back from there would close the screen on top instead
  useEffect(() => {
    if (missing && isFocused) {
      stepBackRef.current()
    }
  }, [missing, isFocused])
}
