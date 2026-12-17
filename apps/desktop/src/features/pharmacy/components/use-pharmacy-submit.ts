import { useState } from 'react'
import { pharmacyReducer, usePharmacy, type PharmacyAction } from '@/app/store/pharmacy-store'

export const usePharmacySubmit = (onAccepted: () => void) => {
  const { data, session, dispatch } = usePharmacy()
  const [error, setError] = useState<string | null>(null)

  const submit = (action: PharmacyAction) => {
    const simulated = pharmacyReducer({ data, session }, action)
    dispatch(action)
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== session.lastRejection) {
      setError(rejection.message)
    } else {
      setError(null)
      onAccepted()
    }
  }

  return { submit, error }
}
