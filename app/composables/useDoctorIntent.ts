export interface DoctorIntent {
  doctorUuid: string
  doctorName: string
  doctorAvatarUrl?: string | null
  action: 'appointment' | 'message'
  guestToken?: string | null
  diagnosisUuid?: string | null
}

export const useDoctorIntent = () => {
  const intent = useCookie<DoctorIntent | null>('pending_doctor_intent', {
    maxAge: 86400,
    path: '/'
  })

  const setDoctorIntent = (i: DoctorIntent) => {
    intent.value = i
  }

  const getDoctorIntent = (): DoctorIntent | null => intent.value ?? null

  const clearDoctorIntent = () => {
    intent.value = null
  }

  return { intent, setDoctorIntent, getDoctorIntent, clearDoctorIntent }
}
