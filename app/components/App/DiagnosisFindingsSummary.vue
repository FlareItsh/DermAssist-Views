<script setup lang="ts">
  import type { DonutEntry } from './DonutChart.vue'
  import { DISEASE_DATABASE, type PendingPatientRegistration } from '~/composables/useDiagnosis'
  import { datasetService } from '~/api/dataset/DatasetService'
  import { diagnosisService } from '~/api/diagnosis/DiagnosisService'
  import { appointmentService } from '~/api/appointment/AppointmentService'
  import { userService } from '~/api/user/UserService'
  import { usePasswordGenerator } from '~/composables/usePasswordGenerator'
  import { parseAppointmentDateTime } from '~/composables/useAppointments'
  const { calculateAge, todayIsoDate, splitFullPhoneNumber, validatePhoneNumber } =
    useFormSanitizer()
  import { toast } from 'vue-sonner'

  interface Props {
    role?: 'patient' | 'doctor' | 'secretary'
  }

  const props = withDefaults(defineProps<Props>(), {
    role: 'patient'
  })

  const {
    currentDiagnosis,
    isScanned,
    qualityError,
    isHealthyState,
    isInconclusiveState,
    isOutOfScopeState,
    isNoneState,
    canRefineDiagnosis,
    hasCompetingDiseases,
    chartData,
    resetScanner,
    patientUuid,
    appointmentUuid,
    pendingPatientRegistration,
    walkInPatientInfo,
    pendingPatientName,
    isProceededToResults,
    isManualAssessment,
    previewImage,
    setDiagnosis,
    saveActiveDiagnosisState
  } = useDiagnosis()

  const { fullName: authFullName } = useAuth()
  const userName = computed(
    () =>
      authFullName.value || useCookie('user_name').value || useCookie('auth_user_name').value || ''
  )
  const authUserName = userName
  const recentNames = useCookie<string[]>('recent_names', { default: () => [] })
  const { appointments, pendingAppointments, fetchAppointments } = useAppointments()

  const hasAnyPendingRequest = computed(() => {
    return pendingAppointments.value.length > 0
  })

  const confidence = computed(() => {
    if (!currentDiagnosis.value) return 0
    if (
      currentDiagnosis.value.is_questionnaire_refined &&
      currentDiagnosis.value.refined_confidence != null
    ) {
      return Math.round(currentDiagnosis.value.refined_confidence * 100)
    }
    return Math.round(currentDiagnosis.value.confidence * 100)
  })
  const accuracy = confidence

  const showQuestionnaireModal = ref(false)

  const openQuestionnaireModal = () => {
    showQuestionnaireModal.value = true
  }

  const handleCloseQuestionnaire = () => {
    showQuestionnaireModal.value = false
  }

  const handleRefinedDiagnosis = () => {
    showQuestionnaireModal.value = false
  }

  const showScanReminder = ref(false)

  const formatCategory = (cat?: string | null) => {
    if (!cat) return ''
    return cat.charAt(0).toUpperCase() + cat.slice(1)
  }

  const isClinicalRole = computed(() => props.role === 'doctor' || props.role === 'secretary')

  const hasPatient = computed(
    () =>
      props.role === 'patient' ||
      !!patientUuid.value ||
      !!assignedName.value ||
      !!pendingPatientRegistration.value
  )

  const isTechnicalFailure = computed(() => {
    return !!(currentDiagnosis.value as any)?.is_technical_failure
  })

  const errorMessage = computed(() => {
    if (showScanReminder.value) return 'Scan required to proceed'
    if (!isScanned.value) {
      if (props.role === 'doctor' && hasPatient.value) return null
      return 'Please scan the image first'
    }
    if (isTechnicalFailure.value) {
      return (
        (currentDiagnosis.value as any)?.technical_failure_reason ||
        'Technical scan capture failure: Image quality unusable. Please rescan.'
      )
    }
    if (isNoneState.value) return 'Non-Skin/No Skin Disease Detected. Scan skin to proceed.'
    if (props.role === 'patient' && isHealthyState.value) {
      return 'Healthy skin detected. No disease present.'
    }
    if (isClinicalRole.value && !hasPatient.value) return 'Please select or register a patient'
    return null
  })

  const canProceed = computed(() => {
    if (isTechnicalFailure.value) return false
    if (!currentDiagnosis.value || !isScanned.value || isNoneState.value) return false

    if (isClinicalRole.value) {
      return hasPatient.value
    }
    return !isHealthyState.value
  })

  const showDiscardModal = ref(false)
  const isDiscarding = ref(false)

  const handleTriggerDiscard = () => {
    if (!currentDiagnosis.value && !isScanned.value) {
      resetScanner()
      return
    }
    showDiscardModal.value = true
  }

  const handleConfirmDiscard = async () => {
    isDiscarding.value = true
    try {
      const diagUuid = (currentDiagnosis.value as any)?.uuid || currentDiagnosis.value?.id
      if (diagUuid) {
        await diagnosisService.delete(String(diagUuid))
      }
      resetScanner()
      showDiscardModal.value = false
      toast.info('Scan discarded and will not be saved in your records.')
    } catch (e) {
      console.error('Failed to discard scan', e)
      resetScanner()
      showDiscardModal.value = false
    } finally {
      isDiscarding.value = false
    }
  }

  const handleSecretaryScanNext = () => {
    resetScanner()
    if (import.meta.client) {
      try {
        localStorage.removeItem('dermassist_active_diagnosis')
      } catch (e) {}
    }
    appointmentUuid.value = null
    patientUuid.value = null
    navigateTo('/Secretary/Scan')
    toast.info('Scanner cleared for next patient.')
  }

  const handleSkipScan = () => {
    if (props.role !== 'doctor') return
    if (!hasPatient.value) {
      toast.error('Please assign or register a patient to proceed')
      isPatientModalOpen.value = true
      return
    }
    const isValidApptUuid =
      !!appointmentUuid.value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appointmentUuid.value)

    if (isValidApptUuid) {
      isManualAssessment.value = false
      isProceededToResults.value = false
      saveActiveDiagnosisState()
      navigateTo(`/Doctor/Appointments/${appointmentUuid.value}`)
      return
    }

    isManualAssessment.value = true
    isProceededToResults.value = true
    saveActiveDiagnosisState()
    navigateTo('/Doctor/Scan/Results')
  }

  const handleUseExistingIntakeScan = () => {
    const intake = assignedAppointment.value?.intake_scan
    if (!intake) return
    setDiagnosis({
      id: intake.id,
      uuid: intake.uuid || intake.id,
      label: intake.label || 'Inconclusive',
      confidence: Number(intake.confidence ?? 0),
      all_probabilities: intake.probabilities || intake.all_probabilities || {},
      image_path: intake.image_path || assignedAppointment.value?.intake_scan_image || null,
      scan_type: intake.scan_type || 'in_clinic',
      user: intake.user || null,
      created_at: intake.created_at || null,
      is_inconclusive: intake.is_inconclusive,
      is_out_of_scope: intake.is_out_of_scope,
      out_of_scope_category: intake.out_of_scope_category,
      clinical_feedback: intake.clinical_feedback,
      is_questionnaire_refined: intake.is_questionnaire_refined,
      questionnaire_answers: intake.questionnaire_answers,
      refined_label: intake.refined_label,
      refined_confidence: intake.refined_confidence,
      refined_probabilities: intake.refined_probabilities,
      clinical_evidence: intake.clinical_evidence
    } as any)
    if (assignedAppointment.value?.intake_scan_image) {
      previewImage.value = assignedAppointment.value.intake_scan_image
    }
    isProceededToResults.value = true
    saveActiveDiagnosisState()
    navigateTo('/Doctor/Scan/Results')
  }

  const handleProceed = async () => {
    if (canProceed.value) {
      if (props.role === 'secretary') {
        try {
          const diagUuid = (currentDiagnosis.value as any)?.uuid || currentDiagnosis.value?.id
          if (diagUuid) {
            const isValidUuid = (val?: string | null) =>
              !!val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)

            if (
              isValidUuid(patientUuid.value) &&
              !pendingPatientRegistration.value &&
              patientUuid.value !== 'pending_new_patient' &&
              patientUuid.value !== 'walk_in_guest'
            ) {
              await diagnosisService
                .update(String(diagUuid), { patient_uuid: patientUuid.value })
                .catch(() => {})
            }

            if (appointmentUuid.value) {
              await appointmentService
                .attachInClinicScan(appointmentUuid.value, String(diagUuid))
                .catch(() => {})
            }
          }
          if (import.meta.client) {
            try {
              localStorage.removeItem('dermassist_active_diagnosis')
            } catch (e) {}
          }
          toast.success('Intake scan attached successfully! Ready for doctor consultation.')
          resetScanner()
          navigateTo('/Secretary/Appointments')
        } catch (secErr) {
          console.error('Failed to complete secretary intake scan:', secErr)
          toast.error('Failed to save intake scan. Please try again.')
        }
        return
      }

      if (props.role === 'doctor') {
        try {
          if ((currentDiagnosis.value as any).uuid || currentDiagnosis.value.id) {
            const uuid = (currentDiagnosis.value as any).uuid || currentDiagnosis.value.id
            const isValidUuid = (val?: string | null) =>
              !!val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)

            if (
              isValidUuid(patientUuid.value) &&
              !pendingPatientRegistration.value &&
              patientUuid.value !== 'pending_new_patient' &&
              patientUuid.value !== 'walk_in_guest'
            ) {
              await diagnosisService.update(uuid, { patient_uuid: patientUuid.value })
            }
          }
        } catch (e) {
          console.error('Failed to update patient on diagnosis', e)
        }
        navigateTo('/Doctor/Scan/Results')
      } else {
        const diagUuid = (currentDiagnosis.value as any)?.uuid || currentDiagnosis.value?.id
        if (diagUuid) {
          try {
            await diagnosisService.update(String(diagUuid), { status: 'completed' })
          } catch (e) {
            console.error('Failed to confirm diagnosis status', e)
          }
        }
        navigateTo('/Patient/Scan/Results')
      }
    } else {
      if (isClinicalRole.value && !hasPatient.value) {
        toast.error('Please assign or register a patient to proceed')
        isPatientModalOpen.value = true
        return
      }
      showScanReminder.value = true
      setTimeout(() => {
        showScanReminder.value = false
      }, 3000)
    }
  }

  const info = computed(() => {
    if (!currentDiagnosis.value) {
      return {
        description: 'Perform a scan for clinical description.',
        prescription: 'No findings yet.',
        guidelines: ['Waiting for scan...']
      }
    }
    if (isNoneState.value) {
      return DISEASE_DATABASE['None']
    }
    if (isOutOfScopeState.value) {
      return DISEASE_DATABASE['OutOfScope']
    }
    if (isInconclusiveState.value) {
      return DISEASE_DATABASE['Inconclusive']
    }
    const label = isHealthyState.value ? 'Clear' : currentDiagnosis.value.label
    return DISEASE_DATABASE[label] || DISEASE_DATABASE['Clear']
  })

  const isEditingName = ref(false)
  const tempUserName = ref(userName.value || 'Guest User')
  const nameInput = ref<HTMLInputElement | null>(null)

  const toggleEditName = () => {
    if (isEditingName.value) {
      const newName = tempUserName.value.trim()
      if (newName) {
        userName.value = newName
        const history = [...(recentNames.value || [])]
        const filtered = history.filter(n => n !== newName)
        recentNames.value = [newName, ...filtered].slice(0, 5)
      }
      isEditingName.value = false
    } else {
      tempUserName.value = userName.value || 'Guest User'
      isEditingName.value = true
      nextTick(() => {
        nameInput.value?.focus()
      })
    }
  }

  const isPatientModalOpen = ref(false)
  const { getStorageUrl } = useStorage()
  const { generatePin, generateTemporaryPassword, copyToClipboard } = usePasswordGenerator()

  // ─── Modal State: Mode & Date Filters ─────────────────────────────────────
  const activeModalTab = ref<'appointments' | 'registered' | 'register'>('appointments')
  const patientSearchQuery = ref('')
  const selectedDateFilter = ref<'today' | 'tomorrow' | 'custom' | 'all'>('today')

  const getTodayStr = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const getTomorrowStr = () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const year = tomorrow.getFullYear()
    const month = String(tomorrow.getMonth() + 1).padStart(2, '0')
    const day = String(tomorrow.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const customSelectedDate = ref(getTodayStr())

  // Assigned patient & appointment tracking
  const assignedName = ref('')
  const assignedAppointment = ref<any | null>(null)

  // Fetch doctor-registered patients
  const doctorRegisteredPatients = ref<any[]>([])
  const loadDoctorPatients = async () => {
    if (!isClinicalRole.value) return
    try {
      const res = await userService.listDoctorPatients({ per_page: 100 })
      doctorRegisteredPatients.value = (res?.data ?? res ?? []).map((p: any) => ({
        ...p,
        _source: 'registered'
      }))
    } catch {
      // silent fail
    }
  }

  onMounted(() => {
    if (isClinicalRole.value) {
      loadDoctorPatients()
      fetchAppointments()
    }
  })

  const formatPatientDate = (dateStr?: string) => {
    if (!dateStr) return 'N/A'
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return dateStr
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  }

  // ─── Structured Appointments (Appointment-Centric) ─────────────────────────
  const availableAppointments = computed(() => {
    // Only include confirmed/scheduled appointments (exclude unaccepted pending requests)
    const all = appointments.value.filter(a =>
      ['confirmed', 'scheduled', 'checked_in', 'in_consultation'].includes(a.status?.toLowerCase())
    )
    const todayStr = getTodayStr()
    const tomorrowStr = getTomorrowStr()

    const list: any[] = []

    for (const appt of all) {
      // Exclude non-active / completed / cancelled appointments
      if (
        ['completed', 'cancelled', 'declined', 'rejected', 'no_show', 'pending'].includes(
          appt.status?.toLowerCase()
        )
      ) {
        continue
      }

      // Strictly require a scheduled date (never fall back to created_at)
      const rawDateStr = appt.raw_scheduled_at || appt.scheduled_at || appt.date
      if (!rawDateStr) continue

      const pStart = parseAppointmentDateTime(rawDateStr)
      if (!pStart.date) continue

      let endTime = ''
      if (appt.raw_scheduled_end_at || appt.scheduled_end_at) {
        endTime = parseAppointmentDateTime(appt.raw_scheduled_end_at || appt.scheduled_end_at).time
      }

      const patient = appt.patient || {}
      const patientName =
        patient.first_name && patient.last_name
          ? `${patient.first_name} ${patient.last_name}`
          : appt.doctor && isClinicalRole.value
            ? appt.doctor
            : 'Patient'

      list.push({
        id: appt.id || appt.uuid,
        uuid: appt.uuid || appt.id,
        date: pStart.date,
        time: pStart.time,
        endTime,
        timeRange: endTime ? `${pStart.time} - ${endTime}` : pStart.time,
        raw_scheduled_at: rawDateStr,
        isToday: pStart.date === todayStr,
        isTomorrow: pStart.date === tomorrowStr,
        status: appt.status || 'scheduled',
        purpose: appt.purpose || 'Consultation',
        patient,
        patient_uuid: appt.patient_uuid || patient.uuid,
        patientName,
        patientEmail: patient.email || '',
        patientAge: calculateAge(patient.date_of_birth) ?? patient.age ?? appt.patient_age,
        patientGender: patient.gender || appt.patient_gender,
        avatar_path: patient.avatar_path,
        intake_scan: appt.intake_scan || null,
        intake_scan_image: appt.intake_scan_image || null,
        home_scan: appt.home_scan || null,
        home_scan_image: appt.home_scan_image || null
      })
    }

    // Sort chronologically by appointment time
    return list.sort((a, b) => {
      const timeA = new Date(a.raw_scheduled_at).getTime()
      const timeB = new Date(b.raw_scheduled_at).getTime()
      return timeA - timeB
    })
  })

  // Counts for pills
  const todayAppointmentsCount = computed(
    () => availableAppointments.value.filter(a => a.isToday).length
  )
  const tomorrowAppointmentsCount = computed(
    () => availableAppointments.value.filter(a => a.isTomorrow).length
  )
  const allAppointmentsCount = computed(() => availableAppointments.value.length)
  const registeredPatientsCount = computed(() => doctorRegisteredPatients.value.length)

  // Filtered Appointments based on selected date & search query
  const filteredAppointments = computed(() => {
    let list = availableAppointments.value

    if (selectedDateFilter.value === 'today') {
      const todayStr = getTodayStr()
      list = list.filter(a => a.date === todayStr)
    } else if (selectedDateFilter.value === 'tomorrow') {
      const tomorrowStr = getTomorrowStr()
      list = list.filter(a => a.date === tomorrowStr)
    } else if (selectedDateFilter.value === 'custom') {
      if (customSelectedDate.value) {
        list = list.filter(a => a.date === customSelectedDate.value)
      }
    }

    const q = patientSearchQuery.value.trim().toLowerCase()
    if (q) {
      list = list.filter(a => {
        const name = (a.patientName || '').toLowerCase()
        const email = (a.patientEmail || '').toLowerCase()
        const purpose = (a.purpose || '').toLowerCase()
        const time = (a.timeRange || '').toLowerCase()
        const date = (a.date || '').toLowerCase()
        return (
          name.includes(q) ||
          email.includes(q) ||
          purpose.includes(q) ||
          time.includes(q) ||
          date.includes(q)
        )
      })
    }

    return list
  })

  // Registered Patients (including Active Staged Patient if present)
  const allRegisteredPatients = computed(() => {
    const list = [...doctorRegisteredPatients.value]
    if (pendingPatientRegistration.value) {
      const p = pendingPatientRegistration.value
      list.unshift({
        uuid: 'pending_new_patient',
        first_name: p.firstName,
        last_name: p.lastName,
        email: p.email,
        contact_number: p.contact_number,
        date_of_birth: p.date_of_birth,
        age: p.age,
        gender: p.gender,
        isPendingCreation: true,
        account_status: 'Staged (Unsaved)'
      })
    }
    return list
  })

  // Filtered Registered Patients (for Walk-Ins)
  const filteredRegisteredPatients = computed(() => {
    let list = allRegisteredPatients.value
    const q = patientSearchQuery.value.trim().toLowerCase()
    if (q) {
      list = list.filter((p: any) => {
        const name = `${p.first_name || ''} ${p.last_name || ''}`.toLowerCase()
        const email = (p.email || '').toLowerCase()
        return name.includes(q) || email.includes(q)
      })
    }
    return list
  })

  const selectedPatientName = computed(() => {
    if (assignedName.value) return assignedName.value
    if (walkInPatientInfo.value) {
      return `${walkInPatientInfo.value.firstName} ${walkInPatientInfo.value.lastName}`
    }
    if (pendingPatientName.value) return pendingPatientName.value
    if (pendingPatientRegistration.value) {
      return `${pendingPatientRegistration.value.firstName} ${pendingPatientRegistration.value.lastName}`
    }
    if (patientUuid.value) {
      const reg = doctorRegisteredPatients.value.find(p => p.uuid === patientUuid.value)
      if (reg) return `${reg.first_name} ${reg.last_name}`
      const appt = availableAppointments.value.find(a => a.patient_uuid === patientUuid.value)
      if (appt) return appt.patientName
    }
    return ''
  })

  // Watch pendingPatientRegistration to restore assignedName when navigating across pages
  watch(
    () => pendingPatientRegistration.value,
    val => {
      if (val) {
        assignedName.value = `${val.firstName} ${val.lastName}`
        if (!userName.value) userName.value = assignedName.value
      }
    },
    { immediate: true }
  )

  // Watch patientUuid and appointmentUuid with loaded lists to re-hydrate assignedName & appointment after navigation
  watch(
    [patientUuid, appointmentUuid, doctorRegisteredPatients, availableAppointments],
    ([uuid, apptUuid, patients, appts]) => {
      if ((uuid || apptUuid) && !assignedName.value && !pendingPatientRegistration.value) {
        if (uuid === 'walk_in_guest' && walkInPatientInfo.value) {
          assignedName.value = `${walkInPatientInfo.value.firstName} ${walkInPatientInfo.value.lastName}`
          if (!userName.value) userName.value = assignedName.value
          return
        }
        if (apptUuid) {
          const apptByUuid = (appts || []).find(
            (a: any) => a.id === apptUuid || a.uuid === apptUuid
          )
          if (apptByUuid) {
            assignedName.value = apptByUuid.patientName
            assignedAppointment.value = apptByUuid
            if (!userName.value) userName.value = apptByUuid.patientName
            if (!patientUuid.value && apptByUuid.patient_uuid) {
              patientUuid.value = apptByUuid.patient_uuid
            }
            return
          }
        }
        const reg = (patients || []).find((p: any) => p.uuid === uuid)
        if (reg) {
          assignedName.value = `${reg.first_name} ${reg.last_name}`
          if (!userName.value) userName.value = assignedName.value
          return
        }
        const appt = (appts || []).find((a: any) => a.patient_uuid === uuid)
        if (appt) {
          assignedName.value = appt.patientName
          assignedAppointment.value = appt
          if (!userName.value) userName.value = appt.patientName
        }
      }
    },
    { immediate: true }
  )

  const selectAppointment = (appt: any) => {
    patientUuid.value = appt.patient_uuid
    appointmentUuid.value = appt.id || appt.uuid || null
    pendingPatientRegistration.value = null
    assignedName.value = appt.patientName
    userName.value = appt.patientName
    assignedAppointment.value = appt
    saveActiveDiagnosisState()
    isPatientModalOpen.value = false
    toast.success(
      `Assigned to ${appt.patientName} (${appt.isToday ? 'Today' : formatPatientDate(appt.date)} at ${appt.time})`
    )
  }

  const selectRegisteredPatient = (patient: any) => {
    if (patient.isPendingCreation) {
      patientUuid.value = 'pending_new_patient'
      assignedName.value = `${patient.first_name} ${patient.last_name}`
      userName.value = assignedName.value
      assignedAppointment.value = null
      saveActiveDiagnosisState()
      isPatientModalOpen.value = false
      toast.success(`Assigned to ${assignedName.value} (Staged Patient)`)
      return
    }
    patientUuid.value = patient.uuid
    appointmentUuid.value = null
    pendingPatientRegistration.value = null
    assignedName.value = `${patient.first_name} ${patient.last_name}`
    userName.value = assignedName.value
    assignedAppointment.value = null
    saveActiveDiagnosisState()
    isPatientModalOpen.value = false
    toast.success(`Assigned to ${assignedName.value} (Walk-in)`)
  }

  const clearAssignedPatient = () => {
    patientUuid.value = null
    appointmentUuid.value = null
    pendingPatientRegistration.value = null
    walkInPatientInfo.value = null
    assignedName.value = ''
    userName.value = ''
    assignedAppointment.value = null
    saveActiveDiagnosisState()
    isPatientModalOpen.value = false
    toast.info('Assigned patient cleared.')
  }

  // Register Patient Form State
  const registerPasswordPin = ref<number>(generatePin())
  const isRegisterPasswordManuallyEdited = ref(false)
  const registerForm = reactive({
    firstName: '',
    middleName: '',
    lastName: '',
    email: '',
    contact_number: '',
    password: generateTemporaryPassword({ firstName: '', lastName: '' }, registerPasswordPin.value),
    date_of_birth: '',
    age: '',
    gender: 'Female',
    street: '',
    barangay: ''
  })
  const isSubmittingRegistration = ref(false)
  const registrationError = ref<string | null>(null)
  const calculatedRegisterAge = computed(() => calculateAge(registerForm.date_of_birth))

  // Synchronize generated temporary password with typed patient name (until manually customized)
  watch(
    () => [registerForm.firstName, registerForm.lastName],
    ([first, last]) => {
      if (!isRegisterPasswordManuallyEdited.value) {
        registerForm.password = generateTemporaryPassword(
          { firstName: first, lastName: last },
          registerPasswordPin.value
        )
      }
    }
  )

  const handleRegenerateRegisterPassword = () => {
    registerPasswordPin.value = generatePin()
    isRegisterPasswordManuallyEdited.value = false
    registerForm.password = generateTemporaryPassword(
      { firstName: registerForm.firstName, lastName: registerForm.lastName },
      registerPasswordPin.value
    )
  }

  const openRegistrationForm = () => {
    activeModalTab.value = 'register'
  }

  const resetRegisterForm = () => {
    registerForm.firstName = ''
    registerForm.middleName = ''
    registerForm.lastName = ''
    registerForm.email = ''
    registerForm.contact_number = ''
    registerPasswordPin.value = generatePin()
    isRegisterPasswordManuallyEdited.value = false
    registerForm.password = generateTemporaryPassword(
      { firstName: '', lastName: '' },
      registerPasswordPin.value
    )
    registerForm.date_of_birth = ''
    registerForm.age = ''
    registerForm.gender = 'Female'
    registerForm.street = ''
    registerForm.barangay = ''
    registrationError.value = null
  }

  // Reset registration form inputs only when the modal is closed
  watch(isPatientModalOpen, isOpen => {
    if (!isOpen) {
      resetRegisterForm()
      activeModalTab.value = 'appointments'
    }
  })

  const handleRegisterPatient = async () => {
    if (
      !registerForm.firstName.trim() ||
      !registerForm.lastName.trim() ||
      !registerForm.email.trim() ||
      !registerForm.password
    ) {
      registrationError.value = 'First Name, Last Name, Email, and Password are required.'
      return
    }

    if (registerForm.contact_number) {
      const parts = splitFullPhoneNumber(registerForm.contact_number)
      const res = validatePhoneNumber(parts.national, parts.dialCode)
      if (!res.valid) {
        registrationError.value = res.error
        return
      }
    }

    const regEmail = registerForm.email.trim().toLowerCase()
    const matchedAppointment = availableAppointments.value.find(
      (a: any) => a.patient?.email && a.patient.email.toLowerCase() === regEmail
    )
    const existingPatient =
      doctorRegisteredPatients.value.find(
        (p: any) => p.email && p.email.toLowerCase() === regEmail
      ) || matchedAppointment

    if (existingPatient) {
      const patientUuidVal =
        existingPatient.patient_uuid || existingPatient.patient?.uuid || existingPatient.uuid
      const pName =
        existingPatient.patientName || `${existingPatient.first_name} ${existingPatient.last_name}`
      patientUuid.value = patientUuidVal
      appointmentUuid.value = matchedAppointment
        ? matchedAppointment.uuid || matchedAppointment.id || null
        : null
      pendingPatientRegistration.value = null
      walkInPatientInfo.value = null
      assignedName.value = pName
      userName.value = pName
      assignedAppointment.value = matchedAppointment || null
      saveActiveDiagnosisState()
      toast.success(`Assigned to existing registered patient ${pName}`)
      activeModalTab.value = 'appointments'
      isPatientModalOpen.value = false
      resetRegisterForm()
      return
    }

    isSubmittingRegistration.value = true
    registrationError.value = null

    try {
      const payload: PendingPatientRegistration = {
        firstName: registerForm.firstName.trim(),
        middleName: registerForm.middleName?.trim() || undefined,
        lastName: registerForm.lastName.trim(),
        email: registerForm.email.trim(),
        contact_number: registerForm.contact_number?.trim() || undefined,
        password: registerForm.password,
        date_of_birth: registerForm.date_of_birth || undefined,
        age: calculatedRegisterAge.value ?? undefined,
        gender: registerForm.gender || undefined,
        street: registerForm.street?.trim() || undefined,
        barangay: registerForm.barangay?.trim() || undefined
      }

      const res = await userService.createDoctorPatient(payload)
      const createdUser = res?.user?.data ?? res?.user ?? res?.data ?? res

      patientUuid.value = createdUser.uuid
      assignedName.value = `${createdUser.first_name} ${createdUser.last_name}`
      userName.value = assignedName.value
      assignedAppointment.value = null
      pendingPatientRegistration.value = null
      walkInPatientInfo.value = null

      saveActiveDiagnosisState()

      if (currentDiagnosis.value?.uuid) {
        try {
          await diagnosisService.update(currentDiagnosis.value.uuid, {
            patient_uuid: createdUser.uuid
          })
        } catch (linkErr) {
          console.error('Failed to link diagnosis with newly created patient uuid:', linkErr)
        }
      }

      await loadDoctorPatients()

      toast.success(
        `Patient account for ${createdUser.first_name} ${createdUser.last_name} created and assigned successfully!`
      )

      activeModalTab.value = 'appointments'
      isPatientModalOpen.value = false
      resetRegisterForm()
    } catch (e: any) {
      console.error('Registration failed:', e)
      const msg =
        e?.data?.message || e?.response?._data?.message || 'Failed to register patient account.'
      registrationError.value = msg
      toast.error(msg)
    } finally {
      isSubmittingRegistration.value = false
    }
  }
</script>

<template>
  <div class="bg-card flex h-full flex-col rounded-3xl border-gray-100 p-6">
    <h1 class="text-foreground text-2xl font-bold">Scan Results</h1>

    <div class="custom-scrollbar flex-1 overflow-y-auto pr-2">
      <div class="my-4">
        <AppDonutChart
          :data="chartData"
          :size="140"
          :stroke-width="22"
          :is-inconclusive="isInconclusiveState"
        />
      </div>

      <div class="flex flex-col gap-4">
        <div class="flex items-center gap-1.5">
          <p class="text-foreground text-lg font-semibold">
            Confidence: <span class="text-foreground ml-2 font-normal">{{ confidence }}%</span>
          </p>
          <AppConfidenceTooltip
            align="end"
            :chart-data="chartData"
            :confidence="confidence"
            :is-inconclusive="isInconclusiveState"
          />
        </div>

        <!-- Bayesian Multimodal Refinement Indicator / Trigger Card -->
        <AppQuestionnaireAnswersCard
          v-if="
            currentDiagnosis?.is_questionnaire_refined ||
            (currentDiagnosis?.questionnaire_answers &&
              Object.keys(currentDiagnosis.questionnaire_answers).length > 0)
          "
          :diagnosis="currentDiagnosis"
          :allow-retake="props.role === 'patient'"
          @retake="openQuestionnaireModal"
        />

        <div
          v-else-if="props.role === 'patient' && isScanned && canRefineDiagnosis"
          class="border-primary/20 from-primary/5 via-card to-primary/10 relative overflow-hidden rounded-2xl border bg-gradient-to-br p-4 shadow-xs"
        >
          <div class="flex items-start gap-3">
            <div
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              :class="
                isInconclusiveState || hasCompetingDiseases
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'bg-primary/10 text-primary'
              "
            >
              <Icon
                :name="
                  isInconclusiveState || hasCompetingDiseases
                    ? 'lucide:alert-circle'
                    : 'lucide:clipboard-check'
                "
                class="h-4 w-4"
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <h4 class="text-foreground text-xs font-bold">
                  {{
                    isInconclusiveState || hasCompetingDiseases
                      ? 'Clarify Ambiguous Scan (Recommended)'
                      : 'Have Different Symptoms? Verify Diagnosis (Optional)'
                  }}
                </h4>
                <span
                  v-if="hasCompetingDiseases"
                  class="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                >
                  Competing Contenders
                </span>
              </div>
              <p class="text-muted-foreground mt-0.5 text-[11px] leading-relaxed">
                {{
                  isInconclusiveState || hasCompetingDiseases
                    ? 'Visual AI detected multiple competing contenders. Answer quick symptom questions to mathematically separate them and reach a conclusive diagnosis.'
                    : 'If your physical symptoms feel different (e.g. tingling, blistering, burning, or lip border area), answer quick questions to refine or confirm the diagnosis.'
                }}
              </p>
              <AppButton
                :variant="isInconclusiveState || hasCompetingDiseases ? 'primary' : 'outline'"
                size="sm"
                class="mt-2.5 h-8 rounded-xl px-3.5 text-xs font-bold shadow-xs"
                @click="openQuestionnaireModal"
              >
                <Icon
                  name="lucide:sparkles"
                  class="mr-1.5 h-3.5 w-3.5"
                />
                {{
                  isInconclusiveState || hasCompetingDiseases
                    ? 'Clarify with Clinical Assessment'
                    : 'Verify Symptoms'
                }}
              </AppButton>
            </div>
          </div>
        </div>

        <div class="flex flex-col">
          <div class="group flex flex-col gap-1">
            <p class="text-md text-foreground font-semibold">Patient / Appointment:</p>
            <div
              v-if="isClinicalRole"
              class="mt-2"
            >
              <div
                v-if="selectedPatientName"
                class="flex items-center justify-between rounded-2xl border border-gray-100 bg-gray-50/50 p-3"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <div
                    class="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  >
                    <Icon
                      name="material-symbols:person"
                      class="text-xl"
                    />
                  </div>
                  <div class="min-w-0">
                    <p class="truncate text-sm font-bold text-gray-900">
                      {{ selectedPatientName }}
                    </p>
                    <p
                      class="mt-0.5 flex items-center gap-1.5 truncate text-xs font-medium text-gray-500"
                    >
                      <span
                        v-if="assignedAppointment"
                        class="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                      >
                        <Icon
                          name="material-symbols:schedule"
                          class="text-xs"
                        />
                        {{
                          assignedAppointment.isToday
                            ? 'Today'
                            : formatPatientDate(assignedAppointment.date)
                        }}
                        • {{ assignedAppointment.time }}
                      </span>
                      <span
                        v-else-if="pendingPatientRegistration"
                        class="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700"
                      >
                        <Icon
                          name="material-symbols:pending-actions"
                          class="text-xs"
                        />
                        New Patient (Pending)
                      </span>
                      <span
                        v-else
                        class="text-primary bg-primary/5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold"
                      >
                        <Icon
                          name="material-symbols:badge-outline"
                          class="text-xs"
                        />
                        Walk-in Patient
                      </span>
                      <span
                        v-if="assignedAppointment?.purpose"
                        class="truncate text-gray-400"
                      >
                        • {{ assignedAppointment.purpose }}
                      </span>
                    </p>
                  </div>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <AppButton
                    variant="ghost"
                    size="sm"
                    class="hover:text-primary rounded-xl text-xs font-bold text-gray-500"
                    @click="isPatientModalOpen = true"
                  >
                    Change
                  </AppButton>
                  <AppButton
                    variant="ghost"
                    size="sm"
                    class="rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                    @click="clearAssignedPatient"
                    title="Clear assigned patient"
                  >
                    <Icon
                      name="lucide:x"
                      class="mr-1 text-xs"
                    />
                    Clear
                  </AppButton>
                </div>
              </div>

              <!-- Existing Secretary Intake Scan Notice (Doctor Role) -->
              <div
                v-if="
                  selectedPatientName &&
                  props.role === 'doctor' &&
                  !isScanned &&
                  assignedAppointment?.intake_scan
                "
                class="mt-2.5 flex items-center justify-between gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-3 py-2.5"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <img
                    v-if="assignedAppointment.intake_scan_image"
                    :src="getStorageUrl(assignedAppointment.intake_scan_image)"
                    alt="Intake scan thumbnail"
                    class="h-9 w-9 shrink-0 rounded-xl border border-emerald-200 object-cover"
                  />
                  <div
                    v-else
                    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700"
                  >
                    <Icon
                      name="lucide:scan-eye"
                      class="text-base"
                    />
                  </div>
                  <div class="min-w-0">
                    <p class="truncate text-xs font-bold text-emerald-950">Intake Scan Ready</p>
                    <p class="truncate text-[11px] font-medium text-emerald-700">
                      {{ assignedAppointment.intake_scan.label || 'Captured at triage' }}
                      <span v-if="assignedAppointment.intake_scan.confidence != null">
                        •
                        {{ Math.round(Number(assignedAppointment.intake_scan.confidence) * 100) }}%
                      </span>
                    </p>
                  </div>
                </div>
                <AppButton
                  variant="unstyled"
                  size="unstyled"
                  rounded="unstyled"
                  class="shrink-0 cursor-pointer rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition-colors hover:bg-emerald-700 active:scale-95"
                  @click="handleUseExistingIntakeScan"
                >
                  Use Intake Scan
                </AppButton>
              </div>
              <AppButton
                v-if="!selectedPatientName"
                variant="outline"
                class="w-full justify-between rounded-2xl border-2 border-dashed py-6 transition-colors hover:bg-gray-50"
                @click="isPatientModalOpen = true"
              >
                <span class="flex items-center gap-3 font-bold text-gray-500">
                  <Icon
                    name="material-symbols:person-add-outline"
                    class="text-xl"
                  />
                  Assign Patient
                </span>
                <Icon
                  name="material-symbols:chevron-right-rounded"
                  class="text-xl text-gray-400"
                />
              </AppButton>

              <AppModal
                v-model="isPatientModalOpen"
                :title="
                  activeModalTab === 'register'
                    ? 'Register Patient Account'
                    : activeModalTab === 'registered'
                      ? 'Select Walk-In Patient'
                      : 'Assign Appointment Patient'
                "
                :description="
                  activeModalTab === 'register'
                    ? 'Register a new patient account linked exclusively to your care.'
                    : activeModalTab === 'registered'
                      ? 'Select a registered patient under your clinic for an unscheduled scan.'
                      : 'Select a scheduled appointment patient for this clinical scan session.'
                "
                size="2xl"
                compact
                hide-scrollbar
              >
                <!-- Clear current assignment notice / button inside modal if patient is assigned -->
                <div
                  v-if="
                    patientUuid || pendingPatientRegistration || walkInPatientInfo || assignedName
                  "
                  class="mb-3.5 flex items-center justify-between rounded-2xl border border-gray-200/80 bg-gray-50 px-3.5 py-2 text-xs"
                >
                  <span class="truncate font-medium text-gray-600">
                    Currently assigned:
                    <strong class="text-gray-900">{{ selectedPatientName || assignedName }}</strong>
                  </span>
                  <button
                    type="button"
                    @click="clearAssignedPatient"
                    class="ml-2 inline-flex cursor-pointer items-center gap-1 font-bold text-rose-600 transition-colors hover:text-rose-800"
                  >
                    <Icon
                      name="lucide:x"
                      class="text-xs"
                    />
                    Clear Assignment
                  </button>
                </div>

                <!-- Mode Navigation Tabs -->
                <div
                  class="mb-4 flex items-center gap-1.5 rounded-2xl bg-gray-100/80 p-1 text-xs font-bold"
                >
                  <button
                    type="button"
                    @click="activeModalTab = 'appointments'"
                    class="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all"
                    :class="
                      activeModalTab === 'appointments'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-500 hover:text-gray-900'
                    "
                  >
                    <Icon
                      name="material-symbols:calendar-clock-outline"
                      class="text-primary text-base"
                    />
                    <span>Appointments</span>
                    <span
                      class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      :class="
                        activeModalTab === 'appointments'
                          ? 'bg-primary/10 text-primary'
                          : 'bg-gray-200 text-gray-600'
                      "
                    >
                      {{ allAppointmentsCount }}
                    </span>
                  </button>

                  <button
                    type="button"
                    @click="activeModalTab = 'registered'"
                    class="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all"
                    :class="
                      activeModalTab === 'registered'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-500 hover:text-gray-900'
                    "
                  >
                    <Icon
                      name="material-symbols:person-outline-rounded"
                      class="text-base text-indigo-600"
                    />
                    <span>Registered (Walk-In)</span>
                    <span
                      class="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                      :class="
                        activeModalTab === 'registered'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-gray-200 text-gray-600'
                      "
                    >
                      {{ registeredPatientsCount }}
                    </span>
                  </button>

                  <button
                    type="button"
                    @click="openRegistrationForm"
                    class="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 transition-all"
                    :class="
                      activeModalTab === 'register'
                        ? 'bg-white text-gray-900 shadow-sm'
                        : 'text-gray-500 hover:text-gray-900'
                    "
                  >
                    <Icon
                      name="material-symbols:person-add-outline-rounded"
                      class="text-base text-emerald-600"
                    />
                    <span>+ New Patient</span>
                  </button>
                </div>

                <!-- 1. Appointments View -->
                <div
                  v-if="activeModalTab === 'appointments'"
                  class="flex flex-col gap-3.5"
                >
                  <!-- Search Bar & Date Picker Row -->
                  <div class="flex flex-col gap-2 sm:flex-row">
                    <div class="relative flex-1">
                      <Icon
                        name="material-symbols:search-rounded"
                        class="absolute top-1/2 left-3.5 -translate-y-1/2 text-lg text-gray-400"
                      />
                      <input
                        v-model="patientSearchQuery"
                        type="text"
                        placeholder="Search patient by name, email, time, or purpose..."
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 pr-9 pl-10 text-xs font-medium transition-all outline-none focus:bg-white focus:ring-2"
                      />
                      <button
                        v-if="patientSearchQuery"
                        type="button"
                        @click="patientSearchQuery = ''"
                        class="absolute top-1/2 right-3 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        <Icon
                          name="material-symbols:close-rounded"
                          class="text-base"
                        />
                      </button>
                    </div>

                    <!-- Custom Date Input -->
                    <div class="relative flex items-center">
                      <input
                        type="date"
                        v-model="customSelectedDate"
                        @change="selectedDateFilter = 'custom'"
                        class="focus:border-primary focus:ring-primary/20 h-10 cursor-pointer rounded-xl border border-gray-200 bg-gray-50 px-3 text-xs font-bold text-gray-700 transition-all outline-none focus:bg-white focus:ring-2"
                        title="Filter by specific date"
                      />
                    </div>
                  </div>

                  <!-- Date Filter Buttons Row -->
                  <div
                    class="custom-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-bold"
                  >
                    <button
                      type="button"
                      @click="selectedDateFilter = 'today'"
                      class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 transition-all"
                      :class="
                        selectedDateFilter === 'today'
                          ? 'bg-primary text-white shadow-sm'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      "
                    >
                      <Icon
                        name="material-symbols:today-outline"
                        class="text-sm"
                      />
                      <span>Today ({{ formatPatientDate(getTodayStr()) }})</span>
                      <span
                        class="py-0.2 rounded-full px-1.5 text-[10px] font-black"
                        :class="
                          selectedDateFilter === 'today'
                            ? 'bg-white/20 text-white'
                            : 'bg-gray-200 text-gray-700'
                        "
                        >{{ todayAppointmentsCount }}</span
                      >
                    </button>

                    <button
                      type="button"
                      @click="selectedDateFilter = 'tomorrow'"
                      class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 transition-all"
                      :class="
                        selectedDateFilter === 'tomorrow'
                          ? 'bg-primary text-white shadow-sm'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      "
                    >
                      <Icon
                        name="material-symbols:event-outline"
                        class="text-sm"
                      />
                      <span>Tomorrow</span>
                      <span
                        class="py-0.2 rounded-full px-1.5 text-[10px] font-black"
                        :class="
                          selectedDateFilter === 'tomorrow'
                            ? 'bg-white/20 text-white'
                            : 'bg-gray-200 text-gray-700'
                        "
                        >{{ tomorrowAppointmentsCount }}</span
                      >
                    </button>

                    <button
                      type="button"
                      @click="selectedDateFilter = 'all'"
                      class="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 transition-all"
                      :class="
                        selectedDateFilter === 'all'
                          ? 'bg-primary text-white shadow-sm'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      "
                    >
                      <span>All Dates</span>
                      <span
                        class="py-0.2 rounded-full px-1.5 text-[10px] font-black"
                        :class="
                          selectedDateFilter === 'all'
                            ? 'bg-white/20 text-white'
                            : 'bg-gray-200 text-gray-700'
                        "
                        >{{ allAppointmentsCount }}</span
                      >
                    </button>
                  </div>

                  <!-- Appointment List -->
                  <div
                    class="custom-scrollbar flex max-h-[46vh] flex-col gap-2.5 overflow-y-auto pr-1"
                  >
                    <!-- Empty State -->
                    <div
                      v-if="filteredAppointments.length === 0"
                      class="rounded-3xl border border-dashed border-gray-200 bg-gray-50/70 px-4 py-8 text-center"
                    >
                      <div
                        class="bg-primary/10 text-primary mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                      >
                        <Icon
                          name="material-symbols:event-busy-outline-rounded"
                          class="text-2xl"
                        />
                      </div>
                      <h4 class="text-sm font-bold text-gray-800">
                        {{
                          selectedDateFilter === 'today'
                            ? `No appointments scheduled for Today (${formatPatientDate(getTodayStr())})`
                            : selectedDateFilter === 'tomorrow'
                              ? 'No appointments scheduled for Tomorrow'
                              : 'No appointments found on this date'
                        }}
                      </h4>
                      <p class="mx-auto mt-1 max-w-sm text-xs text-gray-400">
                        {{
                          selectedDateFilter === 'today'
                            ? 'There are no active appointments on your schedule for today. You can view upcoming dates or choose from registered walk-in patients.'
                            : 'Try selecting another date or viewing all scheduled appointments.'
                        }}
                      </p>

                      <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          v-if="selectedDateFilter === 'today' && tomorrowAppointmentsCount > 0"
                          @click="selectedDateFilter = 'tomorrow'"
                          class="hover:border-primary hover:text-primary cursor-pointer rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 shadow-sm transition-all"
                        >
                          View Tomorrow ({{ tomorrowAppointmentsCount }})
                        </button>
                        <button
                          type="button"
                          @click="selectedDateFilter = 'all'"
                          class="hover:border-primary hover:text-primary cursor-pointer rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 shadow-sm transition-all"
                        >
                          View All Dates ({{ allAppointmentsCount }})
                        </button>
                        <button
                          type="button"
                          @click="activeModalTab = 'registered'"
                          class="bg-primary/10 hover:bg-primary/20 text-primary cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition-all"
                        >
                          Select Walk-In Patient
                        </button>
                      </div>
                    </div>

                    <!-- Appointment Cards -->
                    <button
                      v-for="appt in filteredAppointments"
                      :key="appt.uuid || appt.id"
                      @click="selectAppointment(appt)"
                      type="button"
                      class="group flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-all"
                      :class="
                        assignedAppointment?.uuid === appt.uuid
                          ? 'border-primary bg-primary/5 ring-primary/30 shadow-sm ring-1'
                          : 'hover:border-primary/40 border-gray-100 hover:bg-gray-50/80'
                      "
                    >
                      <img
                        :src="
                          appt.avatar_path
                            ? getStorageUrl(appt.avatar_path)
                            : `https://ui-avatars.com/api/?name=${encodeURIComponent(appt.patientName)}&background=7B5EF5&color=fff&size=128`
                        "
                        class="h-12 w-12 shrink-0 rounded-xl border border-gray-100 object-cover"
                        alt="Patient Avatar"
                      />

                      <div class="min-w-0 flex-1">
                        <div class="flex items-center justify-between gap-2">
                          <p
                            class="group-hover:text-primary truncate text-sm font-bold text-gray-900 transition-colors"
                          >
                            {{ appt.patientName }}
                          </p>

                          <!-- Time & Date Pill -->
                          <div class="flex shrink-0 items-center gap-1.5">
                            <span
                              class="inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-bold"
                              :class="
                                appt.isToday
                                  ? 'border border-emerald-500/20 bg-emerald-500/10 text-emerald-700'
                                  : 'bg-primary/10 text-primary border-primary/20 border'
                              "
                            >
                              <Icon
                                name="material-symbols:schedule"
                                class="text-xs"
                              />
                              {{ appt.isToday ? 'Today' : formatPatientDate(appt.date) }} •
                              {{ appt.time }}
                            </span>
                          </div>
                        </div>

                        <!-- Demographics & Purpose -->
                        <div class="mt-1 flex items-center gap-2 truncate text-xs text-gray-500">
                          <span
                            v-if="appt.patientEmail"
                            class="truncate"
                            >{{ appt.patientEmail }}</span
                          >
                          <span v-if="appt.patientEmail && (appt.patientGender || appt.patientAge)"
                            >•</span
                          >
                          <span v-if="appt.patientGender || appt.patientAge">
                            {{
                              [appt.patientGender, appt.patientAge ? `${appt.patientAge} yrs` : '']
                                .filter(Boolean)
                                .join(', ')
                            }}
                          </span>
                        </div>

                        <div class="mt-1 flex items-center gap-2 text-[11px] text-gray-500">
                          <span class="inline-flex items-center gap-1 font-medium text-gray-600">
                            <Icon
                              name="material-symbols:medical-information-outline-rounded"
                              class="text-primary text-xs"
                            />
                            Purpose: <strong class="text-gray-800">{{ appt.purpose }}</strong>
                          </span>
                          <span class="text-gray-300">•</span>
                          <span
                            class="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-600 capitalize"
                          >
                            {{ appt.status.replace('_', ' ') }}
                          </span>
                        </div>
                      </div>

                      <!-- Selection Checkmark -->
                      <div
                        v-if="assignedAppointment?.uuid === appt.uuid"
                        class="bg-primary flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-sm"
                      >
                        <Icon
                          name="material-symbols:check-small-rounded"
                          class="text-xl"
                        />
                      </div>
                    </button>
                  </div>
                </div>

                <!-- 2. Registered Patients / Walk-Ins View -->
                <div
                  v-else-if="activeModalTab === 'registered'"
                  class="flex flex-col gap-3.5"
                >
                  <div class="relative">
                    <Icon
                      name="material-symbols:search-rounded"
                      class="absolute top-1/2 left-3.5 -translate-y-1/2 text-lg text-gray-400"
                    />
                    <input
                      v-model="patientSearchQuery"
                      type="text"
                      placeholder="Search registered walk-in patients..."
                      class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 pr-9 pl-10 text-xs font-medium transition-all outline-none focus:bg-white focus:ring-2"
                    />
                    <button
                      v-if="patientSearchQuery"
                      type="button"
                      @click="patientSearchQuery = ''"
                      class="absolute top-1/2 right-3 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <Icon
                        name="material-symbols:close-rounded"
                        class="text-base"
                      />
                    </button>
                  </div>

                  <p class="text-xs text-gray-400">
                    Patients registered under your clinic. Select any patient to perform an
                    unscheduled scan.
                  </p>

                  <div
                    class="custom-scrollbar flex max-h-[46vh] flex-col gap-2 overflow-y-auto pr-1"
                  >
                    <div
                      v-if="filteredRegisteredPatients.length === 0"
                      class="py-10 text-center text-gray-400"
                    >
                      <Icon
                        name="material-symbols:person-off-outline"
                        class="mb-2 text-4xl opacity-40"
                      />
                      <p class="text-sm font-medium">No registered patients found.</p>
                      <p class="mt-1 text-xs text-gray-400">
                        Register a new patient account using the button below.
                      </p>
                    </div>

                    <button
                      v-for="patient in filteredRegisteredPatients"
                      :key="patient.uuid"
                      @click="selectRegisteredPatient(patient)"
                      type="button"
                      class="group flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-all"
                      :class="
                        (patientUuid === patient.uuid ||
                          (patient.isPendingCreation &&
                            (patientUuid === 'pending_new_patient' ||
                              !!pendingPatientRegistration))) &&
                        !assignedAppointment
                          ? 'border-primary bg-primary/5 ring-primary/30 shadow-sm ring-1'
                          : 'hover:border-primary/40 border-gray-100 hover:bg-gray-50/80'
                      "
                    >
                      <img
                        :src="
                          patient.avatar_path
                            ? getStorageUrl(patient.avatar_path)
                            : `https://ui-avatars.com/api/?name=${encodeURIComponent(patient.first_name + '+' + patient.last_name)}&background=7B5EF5&color=fff&size=128`
                        "
                        class="h-12 w-12 shrink-0 rounded-xl border border-gray-100 object-cover"
                        alt="Patient Avatar"
                      />

                      <div class="min-w-0 flex-1">
                        <div class="flex items-center justify-between gap-2">
                          <p
                            class="group-hover:text-primary truncate text-sm font-bold text-gray-900 transition-colors"
                          >
                            {{ patient.first_name }} {{ patient.last_name }}
                          </p>
                          <span
                            v-if="patient.isPendingCreation"
                            class="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-black tracking-wider text-amber-800 uppercase"
                          >
                            Staged Scan Patient
                          </span>
                          <span
                            v-else
                            class="bg-primary/10 text-primary border-primary/20 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-black tracking-wider uppercase"
                          >
                            Registered ({{ patient.account_status || 'Active' }})
                          </span>
                        </div>

                        <div class="mt-0.5 flex items-center gap-2 truncate text-xs text-gray-500">
                          <span
                            v-if="patient.email"
                            class="truncate"
                            >{{ patient.email }}</span
                          >
                          <span
                            v-if="
                              patient.email &&
                              (patient.gender || patient.age || patient.date_of_birth)
                            "
                            >•</span
                          >
                          <span v-if="patient.gender || patient.age || patient.date_of_birth">
                            {{
                              [
                                patient.gender,
                                (calculateAge(patient.date_of_birth) ?? patient.age)
                                  ? `${calculateAge(patient.date_of_birth) ?? patient.age} yrs`
                                  : ''
                              ]
                                .filter(Boolean)
                                .join(', ')
                            }}
                          </span>
                        </div>
                      </div>

                      <div
                        v-if="patientUuid === patient.uuid && !assignedAppointment"
                        class="bg-primary flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-sm"
                      >
                        <Icon
                          name="material-symbols:check-small-rounded"
                          class="text-xl"
                        />
                      </div>
                    </button>
                  </div>
                </div>

                <!-- 3. Register Patient Form View -->
                <div
                  v-else-if="activeModalTab === 'register'"
                  class="flex flex-col gap-3 py-0.5"
                >
                  <div
                    v-if="registrationError"
                    class="flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700"
                  >
                    <Icon
                      name="material-symbols:error-rounded"
                      class="shrink-0 text-xl text-rose-600"
                    />
                    <p>{{ registrationError }}</p>
                  </div>

                  <!-- Names Row -->
                  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label class="mb-1 block text-xs font-bold text-gray-700"
                        >First Name <span class="text-rose-500">*</span></label
                      >
                      <input
                        v-model="registerForm.firstName"
                        type="text"
                        placeholder="First Name"
                        required
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 px-3.5 text-xs font-medium text-gray-900 transition-all outline-none focus:ring-2"
                      />
                    </div>
                    <div>
                      <label class="mb-1 block text-xs font-bold text-gray-700"
                        >Last Name <span class="text-rose-500">*</span></label
                      >
                      <input
                        v-model="registerForm.lastName"
                        type="text"
                        placeholder="Last Name"
                        required
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 px-3.5 text-xs font-medium text-gray-900 transition-all outline-none focus:ring-2"
                      />
                    </div>
                  </div>

                  <!-- Email & Contact Number Row -->
                  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label class="mb-1 block text-xs font-bold text-gray-700"
                        >Email Address <span class="text-rose-500">*</span></label
                      >
                      <input
                        v-model="registerForm.email"
                        type="email"
                        placeholder="patient@example.com"
                        required
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 px-3.5 text-xs font-medium text-gray-900 transition-all outline-none focus:ring-2"
                      />
                    </div>
                    <div>
                      <AppPhoneInput
                        v-model="registerForm.contact_number"
                        label="Contact Number"
                        placeholder="917 123 4567"
                      />
                    </div>
                  </div>

                  <!-- Temporary Password -->
                  <div>
                    <div class="mb-1 flex items-center justify-between">
                      <label class="block text-xs font-bold text-gray-700"
                        >Temporary Password <span class="text-rose-500">*</span></label
                      >
                      <span class="text-[11px] font-medium text-gray-400"
                        >Auto-generated for easy sharing</span
                      >
                    </div>
                    <div class="flex items-center gap-2">
                      <input
                        v-model="registerForm.password"
                        @input="isRegisterPasswordManuallyEdited = true"
                        type="text"
                        required
                        placeholder="Temporary password"
                        class="text-primary focus:border-primary focus:ring-primary/20 h-10 flex-1 rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 font-mono text-xs font-bold transition-all outline-none focus:ring-2"
                      />
                      <button
                        type="button"
                        @click="copyToClipboard(registerForm.password, 'Temporary password')"
                        title="Copy Password"
                        class="hover:text-primary flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white px-3 text-xs font-bold text-gray-700 shadow-sm transition-all hover:bg-gray-50 active:scale-95"
                      >
                        <Icon
                          name="material-symbols:content-copy-outline-rounded"
                          class="text-base"
                        />
                        <span class="hidden sm:inline">Copy</span>
                      </button>
                      <button
                        type="button"
                        @click="handleRegenerateRegisterPassword"
                        title="Generate New Password"
                        class="hover:text-primary flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white px-3 text-xs font-bold text-gray-700 shadow-sm transition-all hover:bg-gray-50 active:scale-95"
                      >
                        <Icon
                          name="material-symbols:refresh-rounded"
                          class="text-base"
                        />
                        <span class="hidden sm:inline">Regenerate</span>
                      </button>
                    </div>
                  </div>

                  <!-- Date of Birth & Gender Row (Auto calculates Age!) -->
                  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div class="mb-1 flex items-center justify-between">
                        <label class="block text-xs font-bold text-gray-700">Date of Birth</label>
                        <span
                          v-if="calculatedRegisterAge !== null"
                          class="bg-primary/10 text-primary inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        >
                          <Icon
                            name="heroicons:cake-20-solid"
                            size="10"
                          />
                          {{ calculatedRegisterAge }} yrs old
                        </span>
                      </div>
                      <input
                        v-model="registerForm.date_of_birth"
                        type="date"
                        :max="todayIsoDate"
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 px-3.5 text-xs font-medium text-gray-900 transition-all outline-none focus:ring-2"
                      />
                    </div>
                    <div>
                      <label class="mb-1 block text-xs font-bold text-gray-700">Gender</label>
                      <select
                        v-model="registerForm.gender"
                        class="focus:border-primary focus:ring-primary/20 h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-xs font-medium text-gray-900 transition-all outline-none focus:ring-2"
                      >
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                  </div>
                </div>

                <template #footer>
                  <div
                    v-if="activeModalTab === 'register'"
                    class="flex w-full items-center justify-end gap-2"
                  >
                    <AppButton
                      variant="ghost"
                      @click="activeModalTab = 'appointments'"
                      class="rounded-xl px-5 font-bold text-gray-500 hover:text-gray-700"
                    >
                      Cancel
                    </AppButton>
                    <AppButton
                      class="bg-primary hover:bg-primary/90 rounded-xl px-6 font-bold text-white shadow-md"
                      @click="handleRegisterPatient"
                      :disabled="isSubmittingRegistration"
                    >
                      <Icon
                        v-if="isSubmittingRegistration"
                        name="svg-spinners:ring-resize"
                        class="mr-1.5 text-base"
                      />
                      {{ isSubmittingRegistration ? 'Assigning...' : 'Create & Assign Patient' }}
                    </AppButton>
                  </div>
                  <div
                    v-else
                    class="flex w-full items-center justify-between"
                  >
                    <AppButton
                      variant="outline"
                      @click="clearAssignedPatient"
                      class="rounded-xl px-4 text-xs font-bold"
                      v-if="selectedPatientName"
                    >
                      Clear Selection
                    </AppButton>
                    <div v-else></div>
                    <AppButton
                      variant="ghost"
                      @click="isPatientModalOpen = false"
                      class="rounded-xl px-6 font-bold text-gray-500"
                    >
                      Close
                    </AppButton>
                  </div>
                </template>
              </AppModal>
            </div>
            <div
              v-else
              class="flex items-center gap-1"
            >
              <span
                v-if="!isEditingName"
                class="text-foreground cursor-pointer rounded px-1 font-normal transition-colors hover:bg-gray-50"
                @click="toggleEditName"
              >
                {{ userName || 'Guest User' }}
              </span>
              <input
                v-else
                ref="nameInput"
                v-model="tempUserName"
                class="border-primary text-foreground border-b bg-transparent px-1 font-normal outline-none"
                list="recent-names"
                @keyup.enter="toggleEditName"
                @blur="toggleEditName"
              />
            </div>
          </div>

          <p class="text-md text-foreground font-semibold">
            Date:
            <span class="text-foreground ml-2 font-normal">{{
              new Date().toLocaleDateString()
            }}</span>
          </p>
        </div>

        <div>
          <p class="text-md text-foreground font-semibold">Condition Status</p>
          <div class="mb-1 flex flex-wrap items-center gap-2">
            <p
              class="text-md font-bold"
              :class="{
                'text-rose-600': isTechnicalFailure,
                'text-gray-500': !isTechnicalFailure && (isHealthyState || isNoneState),
                'text-purple-600 dark:text-purple-400': !isTechnicalFailure && isOutOfScopeState,
                'text-warning': !isTechnicalFailure && isInconclusiveState && !isOutOfScopeState,
                'text-primary':
                  !isTechnicalFailure && !isHealthyState && !isInconclusiveState && !isNoneState
              }"
            >
              {{
                isTechnicalFailure
                  ? 'Technical Scan Failure'
                  : isNoneState
                    ? 'Non-Skin/No Skin Disease Detected'
                    : isOutOfScopeState
                      ? 'Out-of-Scope Condition'
                      : isInconclusiveState
                        ? 'Inconclusive Finding'
                        : isHealthyState
                          ? 'No skin disease detected'
                          : currentDiagnosis?.label || 'Waiting...'
              }}
            </p>
            <AppBadge
              v-if="isTechnicalFailure"
              color="danger"
              size="sm"
            >
              Capture Failed
            </AppBadge>
            <template v-else-if="isOutOfScopeState">
              <AppBadge
                color="purple"
                size="sm"
              >
                Out-of-Scope
              </AppBadge>
              <AppBadge
                v-if="currentDiagnosis?.out_of_scope_category"
                color="purple"
                variant="subtle"
                size="sm"
                :uppercase="false"
              >
                Possible Match: {{ formatCategory(currentDiagnosis.out_of_scope_category) }}
              </AppBadge>
            </template>
            <AppBadge
              v-else-if="isInconclusiveState"
              color="warning"
              size="sm"
            >
              Clinical Advisory
            </AppBadge>
            <AppBadge
              v-else-if="isNoneState"
              color="gray"
              size="sm"
            >
              Non-Skin
            </AppBadge>
          </div>

          <!-- Technical Failure Advisory Card -->
          <div
            v-if="isTechnicalFailure"
            class="my-2 space-y-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 shadow-xs"
          >
            <div class="flex items-start gap-3">
              <div
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600"
              >
                <Icon
                  name="lucide:alert-circle"
                  size="18"
                />
              </div>
              <div class="space-y-1">
                <h4 class="text-xs font-bold text-rose-950 sm:text-sm">Scan Quality Unusable</h4>
                <p class="text-xs text-rose-800">
                  {{
                    (currentDiagnosis as any)?.technical_failure_reason ||
                    'Image is blurry, out-of-focus, or corrupted. No valid inference could be produced.'
                  }}
                </p>
                <p class="text-[11px] text-rose-700/80">
                  Please retake the scan with adequate lighting and focus.
                </p>
              </div>
            </div>
          </div>

          <!-- Out-of-Scope Dedicated Advisory Banner -->
          <div
            v-if="isOutOfScopeState"
            class="my-2 space-y-2.5 rounded-2xl border border-purple-200 bg-purple-50 p-4 text-purple-900 shadow-xs"
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-1.5 text-xs font-bold text-purple-800">
                <Icon
                  name="lucide:stethoscope"
                  size="16"
                  class="shrink-0 text-purple-600"
                />
                <span>Out-of-Scope Disease Gate</span>
              </div>
              <span
                class="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-purple-700 uppercase"
                >Zero-Shot Triage</span
              >
            </div>
            <p class="text-xs leading-relaxed font-semibold text-purple-950">
              {{
                currentDiagnosis?.clinical_feedback ||
                'This skin condition appears to be outside our 3 primary focus areas (Acne, Eczema, Herpes). Please consult a licensed dermatologist for comprehensive evaluation.'
              }}
            </p>
            <div class="border-t border-purple-200/80 pt-2">
              <p class="mb-1.5 text-[11px] font-bold text-purple-900">
                Common Examples in this Category:
              </p>
              <div class="flex flex-wrap gap-1.5">
                <span
                  class="rounded-md border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-purple-800 shadow-2xs"
                  >Psoriasis</span
                >
                <span
                  class="rounded-md border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-purple-800 shadow-2xs"
                  >Ringworm (Tinea)</span
                >
                <span
                  class="rounded-md border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-purple-800 shadow-2xs"
                  >Vitiligo</span
                >
                <span
                  class="rounded-md border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-purple-800 shadow-2xs"
                  >Rosacea</span
                >
                <span
                  class="rounded-md border border-purple-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-purple-800 shadow-2xs"
                  >Hives / Urticaria</span
                >
              </div>
            </div>
          </div>

          <!-- Inconclusive Advisory Banner -->
          <div
            v-else-if="isInconclusiveState"
            class="border-warning-border bg-warning-subtle my-3 rounded-2xl border p-3.5 shadow-2xs transition-all"
          >
            <div class="flex items-start gap-3">
              <div
                class="border-warning-border text-warning flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border bg-white shadow-2xs"
              >
                <Icon
                  name="lucide:alert-triangle"
                  size="15"
                />
              </div>
              <div class="flex-1 space-y-1">
                <div class="flex items-center justify-between">
                  <h4 class="text-foreground text-xs font-semibold tracking-tight">
                    Clinical Advisory
                  </h4>
                  <span
                    class="border-warning-border text-warning-text rounded-full border bg-white px-2 py-0.5 text-[10px] font-semibold shadow-2xs"
                  >
                    Inconclusive
                  </span>
                </div>
                <p class="text-muted-foreground text-xs leading-relaxed">
                  {{
                    currentDiagnosis?.clinical_feedback ||
                    'This skin scan could not be matched with high certainty to our 3 priority conditions (Acne, Eczema, Herpes). Please consult a licensed dermatologist for comprehensive evaluation.'
                  }}
                </p>
              </div>
            </div>
          </div>

          <!-- Non-Skin Advisory Banner -->
          <div
            v-else-if="isNoneState"
            class="bg-muted/40 border-border text-muted-foreground my-2 space-y-1 rounded-2xl border p-3.5"
          >
            <div class="text-foreground flex items-center gap-1.5 text-xs font-bold">
              <Icon
                name="lucide:image-off"
                size="14"
                class="text-muted-foreground shrink-0"
              />
              <span>Image Gate Notice</span>
            </div>
            <p class="text-xs leading-relaxed">
              The uploaded image does not appear to be a human skin photo. Please retake or upload a
              clear, focused photo of the skin lesion.
            </p>
          </div>
          <p class="text-md text-foreground mb-3 font-normal">{{ info.description }}</p>
        </div>

        <div>
          <p class="text-md text-foreground mb-1 font-semibold">Guidelines</p>
          <ul class="text-md text-foreground list-disc space-y-1 pl-5 font-normal">
            <li
              v-for="(guideline, i) in info.guidelines"
              :key="i"
            >
              {{ guideline }}
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="mt-3 flex w-full flex-col gap-2">
      <!-- Validation / Status Reminder Notice -->
      <div
        v-if="errorMessage"
        class="flex items-center gap-1.5 text-xs font-semibold text-rose-500"
      >
        <Icon
          name="lucide:alert-circle"
          class="shrink-0 text-sm"
        />
        <span>{{ errorMessage }}</span>
      </div>
      <div
        v-else-if="props.role === 'doctor' && !isScanned && hasPatient"
        class="flex items-center gap-1.5 text-xs font-medium text-gray-500"
      >
        <Icon
          name="lucide:info"
          class="text-primary shrink-0 text-sm"
        />
        <span>Scan skin for AI analysis, or skip straight to manual clinical notes.</span>
      </div>

      <!-- Secretary Action Bar -->
      <div
        v-if="props.role === 'secretary'"
        class="flex w-full items-center gap-2"
      >
        <!-- Discard Button -->
        <AppButton
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleTriggerDiscard"
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-500 shadow-2xs transition-all hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 active:scale-95"
          title="Discard Scan"
        >
          <Icon
            name="iconamoon:trash-light"
            class="text-xl"
          />
        </AppButton>

        <!-- Scan Next Patient Button (Only when scan captured) -->
        <AppButton
          v-if="isScanned"
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleSecretaryScanNext"
          class="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-gray-200 bg-white px-3 text-xs font-bold text-gray-700 shadow-2xs transition-all hover:bg-gray-50 active:scale-95"
          title="Clear scanner and scan next arriving patient"
        >
          <Icon
            name="lucide:rotate-ccw"
            class="text-sm text-gray-500"
          />
          <span class="hidden 2xl:inline">Scan Next Patient</span>
          <span class="2xl:hidden">Next Patient</span>
        </AppButton>

        <!-- Save & Return to Appointments Button (Primary Action) -->
        <AppButton
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleProceed"
          :disabled="!canProceed"
          class="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-bold transition-all duration-200 active:scale-95 sm:text-sm"
          :class="[
            canProceed
              ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 active:bg-emerald-800'
              : 'cursor-not-allowed border border-gray-200 bg-gray-100 text-gray-400 opacity-60 shadow-none'
          ]"
          title="Save intake scan and return to appointments list"
        >
          <Icon
            name="lucide:check-circle-2"
            class="shrink-0 text-base"
          />
          <span class="hidden truncate 2xl:inline">Save &amp; Return to Appointments</span>
          <span class="truncate 2xl:hidden">Save &amp; Return</span>
        </AppButton>
      </div>

      <!-- Doctor / Patient Action Bar -->
      <div
        v-else
        class="flex w-full items-center justify-between gap-2.5"
      >
        <AppButton
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleTriggerDiscard"
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gray-200 bg-white text-gray-500 shadow-2xs transition-all hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 active:scale-95"
          title="Discard Scan"
        >
          <Icon
            name="iconamoon:trash-light"
            class="text-xl"
          />
        </AppButton>

        <!-- Doctor Skip Scan Button (only before a scan is taken) -->
        <AppButton
          v-if="props.role === 'doctor' && !isScanned"
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleSkipScan"
          class="border-primary/30 text-primary hover:bg-primary/5 hover:border-primary/50 flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl border bg-white px-4 text-xs font-bold shadow-2xs transition-all active:scale-95 sm:text-sm"
          title="Skip AI skin scan and proceed directly to manual clinical notes"
        >
          <Icon
            name="lucide:file-edit"
            class="shrink-0 text-base"
          />
          <span class="truncate">Skip Scan</span>
        </AppButton>

        <AppButton
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          @click="handleProceed"
          :disabled="!canProceed"
          class="flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold transition-all duration-200 active:scale-95"
          :class="[
            canProceed
              ? 'bg-primary text-primary-foreground shadow-sm hover:opacity-90'
              : 'cursor-not-allowed border border-gray-200 bg-gray-100 text-gray-400 opacity-60 shadow-none'
          ]"
        >
          <span>Proceed</span>
          <Icon
            name="lucide:arrow-right"
            class="text-base"
          />
        </AppButton>
      </div>
    </div>

    <!-- Discard Scan Confirmation Modal -->
    <AppModalConfirmation
      v-model="showDiscardModal"
      title="Discard Unsaved Scan?"
      message="Are you sure you want to discard this scan? It will be deleted immediately and will not be saved in your records."
      confirm-text="Discard Scan"
      cancel-text="Keep Scan"
      confirm-variant="danger"
      :loading="isDiscarding"
      @confirm="handleConfirmDiscard"
      @cancel="showDiscardModal = false"
    />

    <!-- Clinical Questionnaire Modal -->
    <AppModalClinicalQuestionnaireModal
      v-model="showQuestionnaireModal"
      :diagnosis-uuid="currentDiagnosis?.uuid"
      :prior-label="currentDiagnosis?.label"
      :prior-confidence="currentDiagnosis?.confidence"
      :prior-probabilities="currentDiagnosis?.all_probabilities"
      @refined="handleRefinedDiagnosis"
    />
  </div>
</template>
