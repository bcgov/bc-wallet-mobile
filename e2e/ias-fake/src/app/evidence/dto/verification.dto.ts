export type VerificationPrompt = { id: number; prompt: string }

export type VerificationId = string

export type VerificationResponse = { id: string; sha256: string; prompts: VerificationPrompt[] }

export type VerificationStatusResponse =
  | { id: string; status: 'pending'; avg_turnaround_time_message: string }
  | { id: string; status: 'verified' }
  | { id: string; status: 'cancelled'; status_message?: string }
