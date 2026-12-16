import { useRouter } from 'expo-router'
import { Screen } from '../../../src/components/screen'
import { BookingForm } from '../../../src/features/appointments/booking-form'
import { translate } from '../../../src/lib/i18n'

/** Booking modal (W4): booking returns to the screen that opened it
 * (the Appointments list or the Today board), where the new Appointment
 * now appears. */
const NewAppointmentScreen = () => {
  const router = useRouter()
  return (
    <Screen title={translate('Book appointment')}>
      <BookingForm mode="book" onDone={() => router.back()} onCancel={() => router.back()} />
    </Screen>
  )
}

export default NewAppointmentScreen
