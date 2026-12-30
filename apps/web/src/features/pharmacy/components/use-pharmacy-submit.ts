import { useState } from 'react'
import { usePharmacy, type PharmacyAction } from '@/app/store/pharmacy-store'

/**
 * Dispatch-and-see for pharmacy forms (BUG-04). The store's dispatch returns
 * the verdict from its single reducer pass: a refusal records a fresh
 * `session.lastRejection`, a commit clears it. The real dispatch still
 * happens either way, so the status banner and the form always agree — but
 * only an accepted action closes the dialog, empties the cart or drops the
 * drafts; a refusal hands its message back to render in place and everything
 * typed stays put.
 */
export const usePharmacySubmit = (onAccepted: () => void) => {
  const { dispatch } = usePharmacy()
  const [error, setError] = useState<string | null>(null)

  const submit = (action: PharmacyAction) => {
    const verdict = dispatch(action)
    if (!verdict.accepted) {
      setError(verdict.rejection.message)
    } else {
      setError(null)
      onAccepted()
    }
  }

  return { submit, error }
}
