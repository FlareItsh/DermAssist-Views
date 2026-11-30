<script setup lang="ts">
  import { ref, computed, watch, onMounted, nextTick } from 'vue'
  import { $api } from '~/composables/useApi'
  import { clinicalNoteService, type ClinicalNote } from '~/api/clinicalNote/ClinicalNoteService'
  import { appointmentService } from '~/api/appointment/AppointmentService'
  import { datasetService } from '~/api/dataset/DatasetService'
  import { outOfScopeDatasetService } from '~/api/dataset/OutOfScopeDatasetService'
  import { diagnosisService } from '~/api/diagnosis/DiagnosisService'
  import { recordService } from '~/api/record/RecordService'
  import { userService } from '~/api/user/UserService'
  import {
    medicineService,
    type Medicine,
    type MedicineVariant
  } from '~/api/medicine/MedicineService'
  import { parseAppointmentDateTime } from '~/composables/useAppointments'
  import { useDoctorSubscription } from '~/composables/useDoctorSubscription'
  import { toast } from 'vue-sonner'
  import PdfExportUpgradeModal from '~/components/App/Modal/PdfExportUpgradeModal.vue'

  const props = defineProps<{
    appointmentUuid?: string
    diagnosisId?: number | null
    diagnosisUuid?: string | null
    skipLoad?: boolean
    isFinishMode?: boolean
    contributeToDataset?: boolean
    contributeToOutOfScopeDataset?: boolean
    isOutOfScope?: boolean
    conditionName?: string
    detectedCategory?: string | null
    activeAppeal?: any | null
  }>()

  const emit = defineEmits<{
    (e: 'completed'): void
    (e: 'saved', payload?: { conversationUuid?: string; followUpScheduled?: boolean }): void
    (e: 'require-patient-account'): void
  }>()
  const {
    patientUuid,
    appointmentUuid: diagnosisAppointmentUuid,
    pendingPatientRegistration,
    walkInPatientInfo,
    saveActiveDiagnosisState
  } = useDiagnosis()
  const { fullName: authFullName, role: authRole, uuid: authUuid } = useAuth()
  const userName = computed(() => authFullName.value || useCookie('user_name').value || '')
  const userRole = computed(() => authRole.value || useCookie('user_role').value || '')
  const userUuid = computed(() => authUuid.value || useCookie('user_uuid').value || '')

  const storageKey = computed(() => {
    if (props.diagnosisUuid) return `draft_clinical_note_diag_${props.diagnosisUuid}`
    if (props.appointmentUuid) return `draft_clinical_note_appt_${props.appointmentUuid}`
    return 'draft_clinical_note_active'
  })

  const getTodayStr = () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  const get7DaysLater = () => {
    const d = new Date()
    d.setDate(d.getDate() + 7)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  const note = ref<ClinicalNote>({
    history_of_present_illness: '',
    systemic_symptoms: '',
    physical_exam: '',
    differential_diagnosis: '',
    final_diagnosis: '',
    prescription: '',
    patient_education: '',
    follow_up_date: '',
    follow_up_instructions: ''
  })

  const noFollowUp = ref(true)
  const followUpDateOnly = ref('')
  const followUpTimeOnly = ref('09:00')
  const followUpEndTimeOnly = ref('10:00')
  const followUpLocation = ref('')
  const customFollowUpLocation = ref('')
  const wasLocationAutofilled = ref(false)
  const followUpError = ref<string | null>(null)
  const followUpSectionRef = ref<HTMLElement | null>(null)

  const { clinics, fetchClinics } = useDoctorClinics()

  // Adaptive Medicine Library & Prescription Workflow
  const { data: medicinesResponse, pending: isLoadingMedicines } = medicineService.useList(
    {},
    {
      key: `clinicalNoteMedicines-${userUuid.value || 'anon'}`
    }
  )
  const availableMedicines = computed<Medicine[]>(() => {
    const res = medicinesResponse.value as any
    if (Array.isArray(res?.data)) return res.data
    if (Array.isArray(res)) return res
    return []
  })

  const selectedMedicineUuid = ref<string>('')
  const selectedVariantUuid = ref<string>('')
  const rxUnit = ref<string>('')
  const rxFrequency = ref<string>('')
  const rxDuration = ref<string>('')
  const rxQuantity = ref<string>('')
  const isQuantityManuallyEdited = ref<boolean>(false)
  const rxInstructions = ref<string>('')
  const instructionsTextareaRef = ref<HTMLTextAreaElement | null>(null)

  const resizeInstructions = () => {
    const el = instructionsTextareaRef.value
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 42), 160)}px`
    }
  }

  watch(rxInstructions, val => {
    if (!val) {
      nextTick(() => {
        if (instructionsTextareaRef.value) {
          instructionsTextareaRef.value.style.height = 'auto'
        }
      })
    } else {
      nextTick(() => {
        resizeInstructions()
      })
    }
  })

  const currentMedicine = computed<Medicine | null>(() => {
    return availableMedicines.value.find(m => m.uuid === selectedMedicineUuid.value) || null
  })

  const currentVariants = computed<MedicineVariant[]>(() => {
    return currentMedicine.value?.variants || []
  })

  const currentVariant = computed<MedicineVariant | null>(() => {
    return currentVariants.value.find(v => v.uuid === selectedVariantUuid.value) || null
  })

  const calculateSuggestedQuantity = (
    frequencyStr: string,
    durationStr: string,
    unitStr: string,
    medName: string
  ): string => {
    const combinedDesc = `${medName} ${unitStr}`.toLowerCase()

    // 1. Topical / Liquid / Spray detection -> default to #1 tube / bottle
    if (
      /cream|ointment|gel|lotion|foam|solution|shampoo|suspension|spray|drops|tube|bottle/i.test(
        combinedDesc
      )
    ) {
      if (/bottle|solution|shampoo|suspension|syrup|drops/i.test(combinedDesc)) {
        return '#1 bottle'
      }
      return '#1 tube'
    }

    if (!frequencyStr && !durationStr) return ''

    // 2. Parse daily frequency
    let dailyRate: number | null = null
    const freq = frequencyStr.toLowerCase()

    if (/once\s*daily|\bod\b|q\.?d\.?|every\s*24\s*h/i.test(freq)) {
      dailyRate = 1
    } else if (/twice\s*daily|\bbid\b|q12h|every\s*12\s*h|2x\s*a\s*day/i.test(freq)) {
      dailyRate = 2
    } else if (
      /three\s*times\s*daily|thrice\s*daily|\btid\b|q8h|every\s*8\s*h|3x\s*a\s*day/i.test(freq)
    ) {
      dailyRate = 3
    } else if (/four\s*times\s*daily|\bqid\b|q6h|every\s*6\s*h|4x\s*a\s*day/i.test(freq)) {
      dailyRate = 4
    } else if (/every\s*other\s*day|\bqod\b/i.test(freq)) {
      dailyRate = 0.5
    } else if (/weekly|once\s*a\s*week/i.test(freq)) {
      dailyRate = 1 / 7
    } else {
      const numMatch = freq.match(/(\d+)\s*x/)
      if (numMatch) {
        dailyRate = parseInt(numMatch[1], 10)
      } else {
        dailyRate = 1
      }
    }

    // 3. Parse duration days
    let days: number | null = null
    const dur = durationStr.toLowerCase()
    const num = parseInt(dur.replace(/[^\d]/g, ''), 10)

    if (!isNaN(num) && num > 0) {
      if (/month/i.test(dur)) {
        days = num * 30
      } else if (/week/i.test(dur)) {
        days = num * 7
      } else {
        days = num
      }
    } else if (/week/i.test(dur)) {
      days = 7
    } else if (/month/i.test(dur)) {
      days = 30
    }

    if (dailyRate !== null && days !== null) {
      const total = Math.ceil(dailyRate * days)
      const unit = /cap/i.test(combinedDesc)
        ? 'capsules'
        : /tab/i.test(combinedDesc)
          ? 'tablets'
          : 'tablets'
      return `#${total} ${unit}`
    }

    return ''
  }

  const triggerQuantityCalculation = () => {
    if (isQuantityManuallyEdited.value) return
    const medName = currentMedicine.value?.name || ''
    const unit = rxUnit.value || currentVariant.value?.unit || ''
    const freq = rxFrequency.value || currentVariant.value?.default_frequency || ''
    const dur = rxDuration.value || ''
    const calculated = calculateSuggestedQuantity(freq, dur, unit, medName)
    if (calculated) {
      rxQuantity.value = calculated
    }
  }

  // Watch Dropdown 1: Medicine Selection -> auto-selects first variant and auto-fills fields
  watch(selectedMedicineUuid, newMedUuid => {
    isQuantityManuallyEdited.value = false
    if (!newMedUuid) {
      selectedVariantUuid.value = ''
      rxUnit.value = ''
      rxFrequency.value = ''
      rxQuantity.value = ''
      return
    }
    const med = availableMedicines.value.find(m => m.uuid === newMedUuid)
    if (med && med.variants && med.variants.length > 0) {
      const first = med.variants[0]
      selectedVariantUuid.value = first.uuid
      rxUnit.value = first.unit
      rxFrequency.value = first.default_frequency
    } else {
      selectedVariantUuid.value = ''
      rxUnit.value = ''
      rxFrequency.value = ''
    }
    triggerQuantityCalculation()
  })

  // Watch Dropdown 2: Strength / Dosage -> reactively updates Unit and Frequency
  watch(selectedVariantUuid, newVarUuid => {
    if (!newVarUuid) return
    const v = currentVariants.value.find(item => item.uuid === newVarUuid)
    if (v) {
      rxUnit.value = v.unit
      rxFrequency.value = v.default_frequency
    }
    triggerQuantityCalculation()
  })

  watch([rxFrequency, rxDuration], () => {
    triggerQuantityCalculation()
  })

  const resetQuantityToAuto = () => {
    isQuantityManuallyEdited.value = false
    triggerQuantityCalculation()
  }

  const onQuantityInput = () => {
    if (!rxQuantity.value.trim()) {
      isQuantityManuallyEdited.value = false
      triggerQuantityCalculation()
    } else {
      isQuantityManuallyEdited.value = true
    }
  }

  const sanitizeDurationDigits = (raw: string): string => {
    const digits = raw.replace(/\D+/g, '').replace(/^0+/, '')
    if (!digits) return ''
    const num = parseInt(digits, 10)
    if (isNaN(num) || num <= 0) return ''
    return num > 365 ? '365' : String(num)
  }

  const handleDurationKeyDown = (e: KeyboardEvent) => {
    const allowedControlKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Enter',
      'Escape',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End'
    ]
    if (allowedControlKeys.includes(e.key)) return
    if ((e.ctrlKey || e.metaKey) && ['a', 'c', 'v', 'x'].includes(e.key.toLowerCase())) return
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault()
    }
  }

  const handleDurationInput = (e: Event) => {
    const target = e.target as HTMLInputElement
    const cleaned = sanitizeDurationDigits(target.value)
    if (target.value !== cleaned) {
      target.value = cleaned
    }
    rxDuration.value = cleaned
  }

  const handleDurationBlur = () => {
    const cleaned = sanitizeDurationDigits(rxDuration.value)
    if (!cleaned) {
      rxDuration.value = ''
      return
    }
    const num = parseInt(cleaned, 10)
    if (num < 1) {
      rxDuration.value = '1'
    } else if (num > 365) {
      rxDuration.value = '365'
    } else {
      rxDuration.value = String(num)
    }
  }

  watch(rxDuration, val => {
    const cleaned = sanitizeDurationDigits(String(val ?? ''))
    if (val !== cleaned) {
      rxDuration.value = cleaned
    }
  })

  const handleAddMedicationToPrescription = () => {
    if (!currentMedicine.value || !currentVariant.value) {
      toast.warning('Please select a medicine and dosage variant from the library.')
      return
    }

    const trimmedDur = rxDuration.value.trim()
    let durationPart = ''
    if (trimmedDur) {
      const days = parseInt(trimmedDur, 10)
      if (isNaN(days) || days < 1 || days > 365) {
        toast.warning('Duration must be between 1 and 365 days.')
        return
      }
      durationPart = ` for ${days} ${days === 1 ? 'day' : 'days'}`
    }

    const medName = currentMedicine.value.name
    const strength = `${currentVariant.value.dosage}${rxUnit.value ? ` ${rxUnit.value}` : ''}`
    const qtyPart = rxQuantity.value.trim()
      ? ` #${rxQuantity.value.trim().replace(/^#\s*/, '')}`
      : ''
    const freq = rxFrequency.value.trim() || currentVariant.value.default_frequency
    const instructPart = rxInstructions.value.trim() ? ` (${rxInstructions.value.trim()})` : ''

    const entry = `• ${medName} ${strength}${qtyPart} — ${freq}${durationPart}${instructPart}`

    if (note.value.prescription && note.value.prescription.trim()) {
      note.value.prescription = `${note.value.prescription.trim()}\n${entry}`
    } else {
      note.value.prescription = entry
    }

    // Reset modifier inputs
    rxDuration.value = ''
    rxQuantity.value = ''
    rxInstructions.value = ''
    isQuantityManuallyEdited.value = false

    toast.success(`Added ${medName} to prescription draft.`)
  }

  const handleClearPrescriptionDraft = () => {
    note.value.prescription = ''
  }

  // Prescription Pad & Post-Finish Printing / Report Export Flow
  const showPrescriptionPadModal = ref(false)
  const showPostFinishPrompt = ref(false)
  const isPreviewSaving = ref(false)
  const isDownloadingRxPdf = ref(false)
  const isDownloadingReportPdf = ref(false)
  const hasDownloadedReportPdf = ref(false)
  const savedPayload = ref<{ conversationUuid?: string; followUpScheduled?: boolean } | undefined>(
    undefined
  )

  const hasPrescription = computed(() => {
    return Boolean(note.value.prescription && note.value.prescription.trim())
  })

  const { canExportPdf, fetchSubscription } = useDoctorSubscription()
  const showExportUpgradeModal = ref(false)

  const isEligibleStaff = computed(() => {
    const role = useAuth().role.value || useCookie('user_role').value
    return role === 'doctor' || role === 'secretary'
  })

  const isExportLocked = computed(() => {
    return isEligibleStaff.value && !canExportPdf.value
  })

  onMounted(() => {
    if (isEligibleStaff.value) {
      fetchSubscription()
    }
  })

  const effectiveDiagUuid = computed(() => {
    return (
      props.diagnosisUuid ||
      (note.value as any)?.diagnosis_uuid ||
      (note.value as any)?.in_clinic_diagnosis_uuid ||
      null
    )
  })

  const handleExportClinicalReportPdf = async () => {
    if (isExportLocked.value) {
      showExportUpgradeModal.value = true
      return
    }

    const diagUuid = effectiveDiagUuid.value
    if (!diagUuid) {
      toast.error('Clinical report ID not found.')
      return
    }

    isDownloadingReportPdf.value = true
    try {
      const blob = await recordService.downloadPdf(String(diagUuid))
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `clinical-assessment-${String(diagUuid).slice(0, 8)}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      hasDownloadedReportPdf.value = true
      toast.success('Clinical assessment PDF downloaded successfully')
    } catch (err: any) {
      if ((err?.status === 403 || err?.statusCode === 403) && isEligibleStaff.value) {
        showExportUpgradeModal.value = true
      } else {
        toast.error(err?.data?.message || err?.message || 'Failed to export clinical report')
      }
    } finally {
      isDownloadingReportPdf.value = false
    }
  }

  const handleOpenPostFinishRxPreview = () => {
    showPrescriptionPadModal.value = true
  }

  const handleDownloadRxPdf = async () => {
    // If note is modified, quickly sync draft before download
    if (props.diagnosisUuid) {
      try {
        await clinicalNoteService.saveForDiagnosis(props.diagnosisUuid, note.value)
      } catch (e) {
        // continue to download
      }
    }

    const diagUuid = effectiveDiagUuid.value
    if (!diagUuid) {
      toast.error('Diagnosis record reference missing.')
      return
    }

    isDownloadingRxPdf.value = true
    try {
      const blob = await $api<Blob>(`/diagnoses/${diagUuid}/prescription/pdf`, {
        responseType: 'blob'
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `prescription-${String(diagUuid).slice(0, 8)}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      toast.success('Prescription PDF downloaded successfully!')
    } catch (err: any) {
      console.error('Failed to download prescription PDF:', err)
      toast.error('Failed to download PDF. Please try again.')
    } finally {
      isDownloadingRxPdf.value = false
    }
  }

  const handleOpenPrescriptionPreview = async () => {
    if (!note.value.prescription || !note.value.prescription.trim()) {
      toast.warning('Please add medications to the prescription draft first.')
      return
    }

    isPreviewSaving.value = true
    try {
      if (props.diagnosisUuid) {
        await clinicalNoteService.saveForDiagnosis(props.diagnosisUuid, note.value)
      } else if (props.appointmentUuid) {
        await clinicalNoteService.save(props.appointmentUuid, note.value)
      }
      showPrescriptionPadModal.value = true
    } catch (e) {
      console.error('Failed to sync draft for prescription preview:', e)
      showPrescriptionPadModal.value = true
    } finally {
      isPreviewSaving.value = false
    }
  }

  const handleFinishAndExit = () => {
    showPostFinishPrompt.value = false
    emit('saved', savedPayload.value)
  }

  const handleOpenMedicineLibrary = () => {
    navigateTo(userRole.value === 'secretary' ? '/secretary/medicines' : '/doctor/medicines')
  }

  const effectiveFollowUpLocation = computed(() => {
    if (followUpLocation.value === '__custom__') {
      return customFollowUpLocation.value.trim()
    }
    return followUpLocation.value.trim()
  })

  watch(followUpTimeOnly, newStart => {
    if (!newStart) return
    const [h, m] = newStart.split(':').map(Number)
    const endHour = (h + 1) % 24
    followUpEndTimeOnly.value = `${String(endHour).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  })

  const parseFollowUpDate = (val: string) => {
    if (!val) {
      noFollowUp.value = true
      return
    }
    noFollowUp.value = false
    const parts = val.replace('T', ' ').split(' ')
    if (parts[0]) {
      followUpDateOnly.value = parts[0]
    }
    if (parts[1]) {
      const timeParts = parts[1].split(':')
      if (timeParts.length >= 2) {
        followUpTimeOnly.value = `${timeParts[0].padStart(2, '0')}:${timeParts[1].padStart(2, '0')}`
      }
    }
  }

  const syncFollowUpDate = () => {
    if (noFollowUp.value) {
      note.value.follow_up_date = ''
    } else if (followUpDateOnly.value) {
      note.value.follow_up_date = `${followUpDateOnly.value} ${followUpTimeOnly.value}:00`
    }
  }

  watch([noFollowUp, followUpDateOnly, followUpTimeOnly, followUpEndTimeOnly], () => {
    followUpError.value = null
    syncFollowUpDate()
  })

  const isSaving = ref(false)
  const isLoaded = ref(false)
  const showSuccess = ref(false)
  const isExplicitSaveRequested = ref(false)
  const hasSavedFollowUp = ref(false)

  const loadDraftIfExists = () => {
    try {
      const raw = localStorage.getItem(storageKey.value)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed.note) {
          note.value = { ...note.value, ...parsed.note }
        }
        if (typeof parsed.noFollowUp === 'boolean') {
          // If no follow-up date was selected, ensure it defaults to not required
          if (!parsed.followUpDateOnly && !note.value.follow_up_date) {
            noFollowUp.value = true
          } else {
            noFollowUp.value = parsed.noFollowUp
          }
        } else {
          noFollowUp.value = true
        }
        if (parsed.followUpDateOnly) {
          followUpDateOnly.value = parsed.followUpDateOnly
        }
        if (parsed.followUpTimeOnly) {
          followUpTimeOnly.value = parsed.followUpTimeOnly
        }
        if (parsed.followUpEndTimeOnly) {
          followUpEndTimeOnly.value = parsed.followUpEndTimeOnly
        }
        if (parsed.followUpLocation) {
          followUpLocation.value = parsed.followUpLocation
        }
        if (parsed.customFollowUpLocation) {
          customFollowUpLocation.value = parsed.customFollowUpLocation
        }
        if (note.value.follow_up_date) {
          parseFollowUpDate(note.value.follow_up_date)
        }
      } else {
        noFollowUp.value = true
        followUpDateOnly.value = ''
      }
    } catch (e) {
      console.error('Failed to parse draft from localStorage', e)
    }
  }

  const resolveDefaultDiagnosis = (): string => {
    if (props.activeAppeal?.suggested_label) {
      return props.activeAppeal.suggested_label
    }
    if (props.isOutOfScope) {
      return ''
    }
    const cond = (props.conditionName || '').trim()
    if (!cond) return ''

    const lower = cond.toLowerCase()
    if (lower === 'clear' || lower === 'healthy' || lower === 'no skin disease detected') {
      return 'No skin disease detected'
    }
    if (
      lower === 'inconclusive' ||
      lower === 'inconclusive finding' ||
      lower === 'inconclusive / outside priority scope' ||
      lower === 'none' ||
      lower === 'non-skin' ||
      lower === 'non-skin/no skin disease detected' ||
      lower === 'non-skin / out of scope' ||
      lower === 'outofscope' ||
      lower === 'out of scope condition' ||
      lower === 'out of scope' ||
      lower === 'unsupported'
    ) {
      return ''
    }
    return cond
  }

  onMounted(async () => {
    await fetchClinics()
    if (props.skipLoad || props.isFinishMode) {
      loadDraftIfExists()
      if (!note.value.final_diagnosis) {
        note.value.final_diagnosis = resolveDefaultDiagnosis()
      }
      isLoaded.value = true
      return
    }

    try {
      if (props.appointmentUuid) {
        const existing = await clinicalNoteService.getByAppointment(props.appointmentUuid)
        if (
          existing &&
          (existing.history_of_present_illness || existing.final_diagnosis || existing.prescription)
        ) {
          note.value = { ...note.value, ...existing }
          parseFollowUpDate(note.value.follow_up_date || '')
        } else {
          loadDraftIfExists()
        }
        if (!note.value.final_diagnosis) {
          note.value.final_diagnosis = resolveDefaultDiagnosis()
        }
      } else {
        loadDraftIfExists()
        if (!note.value.final_diagnosis) {
          note.value.final_diagnosis = resolveDefaultDiagnosis()
        }
      }
    } catch (e) {
      console.error('Failed to load clinical note', e)
      loadDraftIfExists()
      if (!note.value.final_diagnosis) {
        note.value.final_diagnosis = resolveDefaultDiagnosis()
      }
    } finally {
      isLoaded.value = true
    }
  })

  watch(
    () => props.activeAppeal?.suggested_label,
    newLabel => {
      if (newLabel && typeof newLabel === 'string' && newLabel.trim()) {
        note.value.final_diagnosis = newLabel.trim()
      }
    }
  )

  watch(
    () => props.conditionName,
    newCond => {
      if (!note.value.final_diagnosis && newCond) {
        note.value.final_diagnosis = resolveDefaultDiagnosis()
      }
    }
  )

  // Auto-save draft on note changes
  watch(
    [
      note,
      noFollowUp,
      followUpDateOnly,
      followUpTimeOnly,
      followUpEndTimeOnly,
      followUpLocation,
      customFollowUpLocation
    ],
    () => {
      if (!isLoaded.value) return
      try {
        const draftData = {
          note: note.value,
          noFollowUp: noFollowUp.value,
          followUpDateOnly: followUpDateOnly.value,
          followUpTimeOnly: followUpTimeOnly.value,
          followUpEndTimeOnly: followUpEndTimeOnly.value,
          followUpLocation: followUpLocation.value,
          customFollowUpLocation: customFollowUpLocation.value
        }
        localStorage.setItem(storageKey.value, JSON.stringify(draftData))
      } catch (e) {
        console.error('Failed to save draft to localStorage', e)
      }
    },
    { deep: true }
  )

  const {
    blockedSlots,
    dutySlots,
    isTimeBlockedOnDate,
    isTimeRangeBlockedOnDate,
    isWholeDayBlocked,
    getBlockedTimesForDate,
    getDutySlotsForDate,
    getDutyClinicForDateAndTime,
    resolveDutyClinicSelection,
    hasDutyOnDate,
    isTimeRangeWithinDutyHours,
    getDutyRangesLabel,
    findEarliestAvailableSlot
  } = useBlockedDates()
  const { appointments, pendingAppointments, fetchAppointments, isApptTimeConflicting } =
    useAppointments()
  const scheduledFollowUpUuid = ref<string | undefined>()

  // Smart autofill clinic location from duty preset when date, time, or schedule data change
  watch(
    [followUpDateOnly, followUpTimeOnly, followUpEndTimeOnly, dutySlots, clinics],
    ([date, start, end]) => {
      if (!date || !start) return
      const matchedDuty = getDutyClinicForDateAndTime(date, start, end)
      const resolved = resolveDutyClinicSelection(matchedDuty, clinics.value)
      if (resolved) {
        followUpLocation.value = resolved.location
        customFollowUpLocation.value = resolved.customLocation
        wasLocationAutofilled.value = true
        return
      }

      // If no duty schedule found and followUpLocation was previously autofilled or empty
      if (wasLocationAutofilled.value || !followUpLocation.value) {
        if (clinics.value.length > 0) {
          followUpLocation.value = clinics.value[0].name
          customFollowUpLocation.value = ''
        }
        wasLocationAutofilled.value = false
      }
    },
    { immediate: true }
  )

  const availableTimeSlots = [
    { value: '08:00', label: '08:00 AM' },
    { value: '09:00', label: '09:00 AM' },
    { value: '10:00', label: '10:00 AM' },
    { value: '11:00', label: '11:00 AM' },
    { value: '12:00', label: '12:00 PM' },
    { value: '13:00', label: '01:00 PM' },
    { value: '14:00', label: '02:00 PM' },
    { value: '15:00', label: '03:00 PM' },
    { value: '16:00', label: '04:00 PM' },
    { value: '17:00', label: '05:00 PM' },
    { value: '18:00', label: '06:00 PM' }
  ]

  const dateBlockedSlots = computed(() => {
    if (!followUpDateOnly.value) return []
    return getBlockedTimesForDate(followUpDateOnly.value)
  })

  const dateDutySlots = computed(() => {
    if (!followUpDateOnly.value) return []
    return getDutySlotsForDate(followUpDateOnly.value)
  })

  const hasNoDutyOnFollowUpDate = computed(() => {
    if (!followUpDateOnly.value) return false
    return !hasDutyOnDate(followUpDateOnly.value)
  })

  const isFollowUpOutsideDutyHours = computed(() => {
    if (!followUpDateOnly.value || !followUpTimeOnly.value || !followUpEndTimeOnly.value)
      return false
    return !isTimeRangeWithinDutyHours(
      followUpDateOnly.value,
      followUpTimeOnly.value,
      followUpEndTimeOnly.value
    )
  })

  const dutyRangesLabel = computed(() => {
    if (!followUpDateOnly.value) return ''
    return getDutyRangesLabel(followUpDateOnly.value)
  })

  const dateExistingAppts = computed(() => {
    if (!followUpDateOnly.value) return []
    return appointments.value
      .filter(appt => {
        const p = parseAppointmentDateTime(appt.raw_scheduled_at || appt.scheduled_at || appt.date)
        return (
          p.date === followUpDateOnly.value &&
          appt.id !== (scheduledFollowUpUuid.value || props.appointmentUuid) &&
          (appt.raw_scheduled_at || appt.scheduled_at)
        )
      })
      .map(appt => {
        const startP = parseAppointmentDateTime(appt.raw_scheduled_at || appt.scheduled_at)
        let endH = String((Number(startP.startH) + 1) % 24).padStart(2, '0')
        let endM = startP.startM
        const rawEnd = appt.raw_scheduled_end_at || appt.scheduled_end_at
        if (rawEnd) {
          const endP = parseAppointmentDateTime(rawEnd)
          endH = endP.startH
          endM = endP.startM
        }

        return {
          start_time: `${startP.startH}:${startP.startM}`,
          end_time: `${endH}:${endM}`,
          label: appt.doctor || 'Booked Patient'
        }
      })
  })

  const isSelectedDateFullyBlocked = computed(() => {
    if (!followUpDateOnly.value) return false
    return isWholeDayBlocked(followUpDateOnly.value)
  })

  const isFollowUpConflict = computed(() => {
    if (hasSavedFollowUp.value) return false
    if (!followUpDateOnly.value || !followUpTimeOnly.value) return false
    return isApptTimeConflicting(
      followUpDateOnly.value,
      followUpTimeOnly.value,
      followUpEndTimeOnly.value,
      scheduledFollowUpUuid.value || props.appointmentUuid
    )
  })

  const handleFollowUpDateSelected = (date: string) => {
    followUpDateOnly.value = date
    noFollowUp.value = false

    const earliestSlot = findEarliestAvailableSlot(date, 60, dateExistingAppts.value)
    if (earliestSlot) {
      followUpTimeOnly.value = earliestSlot.start
      followUpEndTimeOnly.value = earliestSlot.end
    } else {
      followUpTimeOnly.value = ''
      followUpEndTimeOnly.value = ''
    }
  }

  const setQuickInterval = (days: number) => {
    const target = new Date()
    target.setDate(target.getDate() + days)
    const y = target.getFullYear()
    const m = String(target.getMonth() + 1).padStart(2, '0')
    const d = String(target.getDate()).padStart(2, '0')
    handleFollowUpDateSelected(`${y}-${m}-${d}`)
  }

  const formattedSelectedDate = computed(() => {
    if (!followUpDateOnly.value) return null
    try {
      const [y, m, d] = followUpDateOnly.value.split('-').map(Number)
      const dateObj = new Date(y, m - 1, d)
      return dateObj.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      })
    } catch {
      return followUpDateOnly.value
    }
  })

  const matchedDutyShift = computed(() => {
    if (!followUpDateOnly.value) return null
    return getDutyClinicForDateAndTime(
      followUpDateOnly.value,
      followUpTimeOnly.value,
      followUpEndTimeOnly.value
    )
  })

  const findConversationUuid = (value: any): string | undefined => {
    if (!value || typeof value !== 'object') return undefined
    if (typeof value.conversation_uuid === 'string') return value.conversation_uuid
    for (const nested of Object.values(value)) {
      const found = findConversationUuid(nested)
      if (found) return found
    }
    return undefined
  }

  const findScheduledAppointment = (value: any): any | undefined => {
    if (!value || typeof value !== 'object') return undefined
    if (
      typeof value.uuid === 'string' &&
      (value.scheduled_at || value.scheduled_end_at || value.conversation_uuid)
    )
      return value
    if (
      typeof value.id === 'string' &&
      (value.scheduled_at || value.scheduled_end_at || value.conversation_uuid)
    )
      return value
    for (const nested of Object.values(value)) {
      const found = findScheduledAppointment(nested)
      if (found) return found
    }
    return undefined
  }

  const isSameScheduledTime = (rawDateTime: string | undefined, date: string, time: string) => {
    if (!rawDateTime) return false
    return (
      rawDateTime
        .replace('T', ' ')
        .replace(/Z|(\+\d{2}:\d{2})$/i, '')
        .slice(0, 16) === `${date} ${time}`
    )
  }

  const findScheduledFollowUpFromList = () => {
    if (!followUpDateOnly.value || !followUpTimeOnly.value || !patientUuid.value) return undefined
    return appointments.value.find(appt => {
      const apptPatientUuid = (appt as any).patient_uuid || (appt as any).patient?.uuid
      return (
        apptPatientUuid === patientUuid.value &&
        isSameScheduledTime(appt.raw_scheduled_at, followUpDateOnly.value, followUpTimeOnly.value)
      )
    })
  }

  const existingSelectedFollowUp = computed(() => findScheduledFollowUpFromList())

  const saveNote = async () => {
    followUpError.value = null
    if (!noFollowUp.value && (!followUpDateOnly.value || !followUpTimeOnly.value)) {
      followUpError.value = !followUpDateOnly.value
        ? "Please select a follow-up appointment date & time, or check 'No follow-up appointment required'."
        : "Please select a follow-up appointment time, or check 'No follow-up appointment required'."
      if (followUpSectionRef.value) {
        followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    const isFollowUpPassed = (() => {
      if (!followUpDateOnly.value || !followUpTimeOnly.value) return false
      const now = new Date()
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      if (followUpDateOnly.value < todayStr) return true
      if (followUpDateOnly.value === todayStr) {
        const currentM = now.getHours() * 60 + now.getMinutes()
        const [h, m] = followUpTimeOnly.value.split(':').map(Number)
        return h * 60 + (m || 0) <= currentM
      }
      return false
    })()

    if (!noFollowUp.value && isFollowUpPassed) {
      followUpError.value =
        'The selected follow-up appointment time has already passed. Please choose a future time.'
      if (followUpSectionRef.value) {
        followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    if (
      !noFollowUp.value &&
      followUpDateOnly.value &&
      followUpEndTimeOnly.value <= followUpTimeOnly.value
    ) {
      followUpError.value = 'Follow-up appointment end time must be after the start time.'
      if (followUpSectionRef.value) {
        followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    if (!noFollowUp.value && isFollowUpConflict.value) {
      if (existingSelectedFollowUp.value) {
        scheduledFollowUpUuid.value = existingSelectedFollowUp.value.id
      } else {
        followUpError.value =
          'An appointment is already scheduled during this time slot. Please choose a different time.'
        if (followUpSectionRef.value) {
          followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
        return
      }
    }

    if (
      !noFollowUp.value &&
      followUpDateOnly.value &&
      isTimeRangeBlockedOnDate(
        followUpDateOnly.value,
        followUpTimeOnly.value,
        followUpEndTimeOnly.value
      )
    ) {
      followUpError.value =
        "The selected time slot is marked as unavailable on your schedule. Please select another time or date, or check 'No follow-up appointment required'."
      if (followUpSectionRef.value) {
        followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    if (
      !noFollowUp.value &&
      followUpDateOnly.value &&
      !patientUuid.value &&
      !pendingPatientRegistration.value &&
      !props.appointmentUuid
    ) {
      followUpError.value =
        "A registered patient account is required to schedule a follow-up appointment. Please click 'Create Patient Account' above to register the patient, or check 'No follow-up appointment required'."
      if (followUpSectionRef.value) {
        followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      emit('require-patient-account')
      return
    }

    isSaving.value = true
    showSuccess.value = false
    let scheduledConversationUuid: string | undefined
    let didScheduleFollowUp = false
    const alreadyScheduledFollowUp = existingSelectedFollowUp.value
    try {
      // Create pending patient account now when finishing diagnosis and save
      if (pendingPatientRegistration.value) {
        // If patientUuid is already a real valid UUID of an existing assigned patient, don't create another account!
        const isValidExistingPatientUuid =
          patientUuid.value &&
          patientUuid.value !== 'pending_new_patient' &&
          patientUuid.value !== 'walk_in_guest' &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(patientUuid.value)

        if (isValidExistingPatientUuid) {
          pendingPatientRegistration.value = null
          walkInPatientInfo.value = null
          saveActiveDiagnosisState()
        } else {
          try {
            const isWalkIn = !!pendingPatientRegistration.value.is_walk_in
            const res = await userService.createDoctorPatient(pendingPatientRegistration.value)
            const createdUser = res?.user?.data ?? res?.user ?? res?.data ?? res
            patientUuid.value = createdUser.uuid
            userName.value = `${createdUser.first_name} ${createdUser.last_name}`
            pendingPatientRegistration.value = null
            walkInPatientInfo.value = null
            saveActiveDiagnosisState()

            if (props.diagnosisUuid) {
              try {
                await diagnosisService.update(props.diagnosisUuid, {
                  patient_uuid: createdUser.uuid
                })
              } catch (linkErr) {
                console.error('Failed to link diagnosis with newly created patient uuid:', linkErr)
              }
            }
            if (isWalkIn) {
              toast.success(
                `Patient record for ${createdUser.first_name} ${createdUser.last_name} created successfully!`
              )
            } else {
              toast.success(
                `Account for ${createdUser.first_name} ${createdUser.last_name} created successfully!`
              )
            }
          } catch (accountErr: any) {
            console.error('Failed to create pending patient account:', accountErr)
            const msg =
              accountErr?.data?.message ||
              accountErr?.response?._data?.message ||
              'Failed to create patient account.'
            toast.error(msg)
            isSaving.value = false
            return
          }
        }
      }

      syncFollowUpDate()

      if (props.diagnosisUuid) {
        ;(note.value as any).diagnosis_uuid = props.diagnosisUuid
        ;(note.value as any).in_clinic_diagnosis_uuid = props.diagnosisUuid
      }
      if (props.isFinishMode) {
        ;(note.value as any).status = 'completed'
      }

      // Determine target active appointment (strictly require valid UUIDs)
      const isUuid = (val?: unknown): val is string =>
        typeof val === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())

      const allActiveAppointments = [
        ...(Array.isArray(appointments.value) ? appointments.value : []),
        ...(Array.isArray(pendingAppointments?.value) ? pendingAppointments.value : [])
      ]
      const matchedActiveAppointmentUuid = patientUuid.value
        ? allActiveAppointments.find(
            a =>
              (a.patient_uuid === patientUuid.value ||
                (a as any).patient?.uuid === patientUuid.value) &&
              [
                'confirmed',
                'scheduled',
                'checked_in',
                'in_consultation',
                'pending',
                'reschedule_proposed',
                'reschedule_requested'
              ].includes(a.status)
          )?.id
        : null

      const targetAppointmentUuid = isUuid(props.appointmentUuid)
        ? props.appointmentUuid
        : isUuid(diagnosisAppointmentUuid.value)
          ? diagnosisAppointmentUuid.value
          : isUuid(matchedActiveAppointmentUuid)
            ? matchedActiveAppointmentUuid
            : null

      if (targetAppointmentUuid) {
        const saved = await clinicalNoteService.save(targetAppointmentUuid, note.value)
        note.value = { ...note.value, ...saved }
      } else if (props.diagnosisUuid) {
        const saved = await clinicalNoteService.saveForDiagnosis(props.diagnosisUuid, note.value)
        note.value = { ...note.value, ...saved }
      } else if (isUuid(patientUuid.value)) {
        const saved = await clinicalNoteService.saveForPatient(patientUuid.value, note.value)
        note.value = { ...note.value, ...saved }
      } else {
        throw new Error(
          'Neither appointmentUuid, diagnosisUuid, nor patientUuid provided for saving clinical note.'
        )
      }

      if (props.diagnosisUuid) {
        try {
          await diagnosisService.update(props.diagnosisUuid, { status: 'completed' })
        } catch (diagErr) {
          console.error('Failed to set diagnosis status to completed:', diagErr)
        }
      }

      // Mark active appointment as completed when in finish mode
      if (props.isFinishMode && targetAppointmentUuid) {
        try {
          await appointmentService.update(targetAppointmentUuid, { status: 'completed' })
        } catch (statusErr: any) {
          console.error('Failed to mark appointment as completed:', statusErr)
          if (
            statusErr?.data?.code === 'IN_CLINIC_SCAN_REQUIRED' ||
            statusErr?.statusCode === 422
          ) {
            toast.warning(
              statusErr.data?.message ||
                'Consultation scan requirement not met. Please capture an in-clinic scan or document a clinical exception.'
            )
          }
        }
      }

      // Schedule follow-up appointment if patient account exists
      if (alreadyScheduledFollowUp) {
        didScheduleFollowUp = true
        scheduledFollowUpUuid.value = alreadyScheduledFollowUp.id
        scheduledConversationUuid = alreadyScheduledFollowUp.conversation_uuid
        hasSavedFollowUp.value = true
      } else if (
        isExplicitSaveRequested.value &&
        !noFollowUp.value &&
        followUpDateOnly.value &&
        patientUuid.value
      ) {
        try {
          const scheduled = await userService.scheduleAppointmentForPatient(patientUuid.value, {
            scheduled_at: `${followUpDateOnly.value} ${followUpTimeOnly.value}:00`,
            scheduled_end_at: `${followUpDateOnly.value} ${followUpEndTimeOnly.value}:00`,
            location: effectiveFollowUpLocation.value || 'Doctor Clinic',
            purpose:
              note.value.follow_up_instructions || 'Follow-up appointment for diagnosis assessment'
          })
          didScheduleFollowUp = true
          const scheduledAppointment = findScheduledAppointment(scheduled)
          scheduledFollowUpUuid.value = scheduledAppointment?.uuid || scheduledAppointment?.id
          scheduledConversationUuid = findConversationUuid(scheduled)
          hasSavedFollowUp.value = true
        } catch (err: any) {
          console.error('Failed to auto-schedule follow-up appointment:', err)
          await fetchAppointments()
          const scheduledFromList = findScheduledFollowUpFromList()
          if (scheduledFromList) {
            didScheduleFollowUp = true
            scheduledFollowUpUuid.value = scheduledFromList.id
            scheduledConversationUuid = scheduledFromList.conversation_uuid
            hasSavedFollowUp.value = true
          } else {
            followUpError.value =
              err.data?.message ||
              err.message ||
              'Conflict detected: Failed to schedule appointment.'
            if (followUpSectionRef.value) {
              followUpSectionRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
            isSaving.value = false
            return
          }
        }
      }

      // Save to research dataset based on scan type (out-of-scope → separate storage, standard → normal dataset)
      // Save ONLY when doctor explicitly checked the agreement box (contributeToDataset or contributeToOutOfScopeDataset)
      if (
        props.contributeToOutOfScopeDataset === true &&
        props.isOutOfScope &&
        props.diagnosisUuid
      ) {
        try {
          await outOfScopeDatasetService.saveFromDiagnosis(props.diagnosisUuid)
        } catch (datasetErr) {
          console.error('Failed to save scan to out-of-scope research dataset:', datasetErr)
        }
      } else if (props.contributeToDataset === true && !props.isOutOfScope && props.diagnosisUuid) {
        try {
          await datasetService.saveFromDiagnosis(props.diagnosisUuid)
        } catch (datasetErr) {
          console.error('Failed to save scan to retraining dataset:', datasetErr)
        }
      }

      // Clear draft after successful save
      try {
        localStorage.removeItem(storageKey.value)
      } catch (e) {
        // silent fail
      }

      // Refresh appointments in memory so local state immediately reflects completion and new follow-up
      try {
        await fetchAppointments()
      } catch (fetchErr) {
        console.error('Failed to refresh appointments list:', fetchErr)
      }

      // Dispatch appropriate toast for feedback
      if (props.isFinishMode) {
        if (didScheduleFollowUp) {
          toast.success('Appointment completed and follow-up scheduled successfully!')
        } else if (targetAppointmentUuid) {
          toast.success('Appointment marked as completed and clinical note saved successfully!')
        } else {
          toast.success('Clinical assessment and consultation note saved successfully!')
        }
      } else {
        if (didScheduleFollowUp) {
          toast.success('Clinical note saved and follow-up scheduled successfully!')
        } else {
          toast.success('Clinical note saved successfully.')
        }
      }

      followUpError.value = null
      showSuccess.value = true

      if (props.isFinishMode) {
        savedPayload.value = {
          conversationUuid: scheduledConversationUuid,
          followUpScheduled: didScheduleFollowUp
        }
        emit('completed')
        showPostFinishPrompt.value = true
      } else {
        emit('saved', {
          conversationUuid: scheduledConversationUuid,
          followUpScheduled: didScheduleFollowUp
        })
      }

      setTimeout(() => {
        showSuccess.value = false
      }, 3000)
    } catch (e: any) {
      console.error('Failed to save clinical note', e)
      const validationErrors = e?.data?.errors ? Object.values(e.data.errors).flat().join(' ') : ''
      const errMsg =
        validationErrors ||
        e?.data?.message ||
        e?.data?.error ||
        e?.response?._data?.message ||
        e?.response?._data?.error ||
        e?.message ||
        'Failed to save clinical note. Please try again.'
      toast.error(errMsg)
    } finally {
      isSaving.value = false
    }
  }

  const saveWithoutAccount = async () => {
    noFollowUp.value = true
    followUpError.value = null
    isExplicitSaveRequested.value = true
    try {
      await saveNote()
    } finally {
      isExplicitSaveRequested.value = false
    }
  }

  const handleSaveClick = async () => {
    if (!noFollowUp.value && followUpDateOnly.value) {
      if (!followUpTimeOnly.value) {
        toast.error(
          "Please select a follow-up appointment time, or check 'No follow-up appointment required'."
        )
        return
      }
      if (hasNoDutyOnFollowUpDate.value) {
        toast.error('Cannot schedule follow-up: You have no scheduled duty hours on this date.')
        return
      }
      if (isFollowUpOutsideDutyHours.value) {
        toast.error(
          `Cannot schedule follow-up: Time is outside your duty hours (${dutyRangesLabel.value}).`
        )
        return
      }
      if (isFollowUpConflict.value) {
        toast.error(
          'Cannot schedule follow-up: The selected time conflicts with an existing appointment.'
        )
        return
      }
    }
    isExplicitSaveRequested.value = true
    try {
      await saveNote()
    } finally {
      isExplicitSaveRequested.value = false
    }
  }
</script>

<template>
  <div
    v-if="!isLoaded"
    class="flex items-center justify-center py-20"
  >
    <Icon
      name="svg-spinners:180-ring-with-bg"
      class="text-primary text-6xl opacity-50"
    />
  </div>
  <div
    v-else
    class="relative space-y-6 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:space-y-8 sm:p-6"
  >
    <div
      class="relative z-10 flex flex-col gap-4 border-b border-gray-100 pb-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex items-center gap-3 sm:gap-4">
        <div
          class="bg-primary/10 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg sm:h-11 sm:w-11"
        >
          <Icon
            name="material-symbols:edit-document-outline-rounded"
            class="text-primary text-xl sm:text-2xl"
          />
        </div>
        <div class="min-w-0 flex-1">
          <h2 class="text-base font-bold tracking-tight text-gray-900 sm:text-xl">
            Clinical SOAP Note
          </h2>
          <p class="mt-0.5 text-[11px] font-normal text-gray-500 sm:text-xs">
            Official medical documentation and assessment.
          </p>
        </div>
      </div>
      <div class="flex w-full items-center sm:w-auto">
        <AppButton
          type="button"
          :loading="isSaving"
          @click="handleSaveClick"
          :class="[
            showSuccess ? 'bg-green-600 hover:bg-green-700' : 'bg-primary hover:bg-primary/90',
            'flex w-full items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-all active:scale-95 sm:w-auto sm:px-6 sm:py-2.5 sm:text-sm'
          ]"
        >
          <Icon
            v-if="showSuccess"
            name="material-symbols:check-circle-rounded"
            class="text-xl"
          />
          <Icon
            v-else-if="!isSaving"
            name="material-symbols:save-outline-rounded"
            class="text-xl"
          />
          {{
            showSuccess
              ? 'Saved!'
              : isSaving
                ? 'Saving...'
                : isFinishMode
                  ? 'Finish Diagnosis & Save'
                  : 'Save Note'
          }}
        </AppButton>
      </div>
    </div>

    <div class="relative z-10 space-y-6 sm:space-y-8">
      <!-- Subjective -->
      <section class="group">
        <h3 class="mb-3.5 flex items-center gap-2.5 text-sm font-bold text-gray-900 sm:text-base">
          <span
            class="flex h-6 w-6 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-bold text-indigo-700 shadow-xs sm:h-7 sm:w-7"
            >S</span
          >
          Subjective
        </h3>
        <div class="grid gap-4 sm:grid-cols-2 sm:gap-6">
          <div class="flex flex-col gap-1.5 sm:gap-2">
            <label class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
              >History of Present Illness</label
            >
            <textarea
              v-model="note.history_of_present_illness"
              rows="3"
              placeholder="Duration, symptoms, triggers..."
              class="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-gray-300 bg-white p-3 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:p-3.5 sm:text-sm"
            ></textarea>
          </div>
          <div class="flex flex-col gap-1.5 sm:gap-2">
            <label class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
              >Systemic Symptoms</label
            >
            <textarea
              v-model="note.systemic_symptoms"
              rows="3"
              placeholder="Fever, fatigue, other affected areas..."
              class="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-gray-300 bg-white p-3 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:p-3.5 sm:text-sm"
            ></textarea>
          </div>
        </div>
      </section>

      <!-- Objective -->
      <section class="group">
        <h3 class="mb-3.5 flex items-center gap-2.5 text-sm font-bold text-gray-900 sm:text-base">
          <span
            class="flex h-6 w-6 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-xs font-bold text-blue-700 shadow-xs sm:h-7 sm:w-7"
            >O</span
          >
          Objective
        </h3>
        <div class="flex flex-col gap-1.5 sm:gap-2">
          <label class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
            >Physical Exam Findings</label
          >
          <textarea
            v-model="note.physical_exam"
            rows="3"
            placeholder="Visual inspection details, lesion description..."
            class="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-gray-300 bg-white p-3 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:p-3.5 sm:text-sm"
          ></textarea>
        </div>
      </section>

      <!-- Assessment -->
      <section class="group">
        <h3 class="mb-3.5 flex items-center gap-2.5 text-sm font-bold text-gray-900 sm:text-base">
          <span
            class="flex h-6 w-6 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 shadow-xs sm:h-7 sm:w-7"
            >A</span
          >
          Assessment
        </h3>
        <div class="grid gap-4 sm:grid-cols-2 sm:gap-6">
          <div class="flex flex-col gap-1.5 sm:gap-2">
            <div class="flex min-h-[20px] items-center">
              <label class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >Differential Diagnosis</label
              >
            </div>
            <textarea
              v-model="note.differential_diagnosis"
              rows="2"
              placeholder="Alternative possible diagnoses..."
              class="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-gray-300 bg-white p-3 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:p-3.5 sm:text-sm"
            ></textarea>
          </div>
          <div class="flex flex-col gap-1.5 sm:gap-2">
            <div class="flex min-h-[20px] items-center justify-between">
              <label class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >Final Diagnosis</label
              >
              <span
                v-if="props.isOutOfScope"
                class="rounded-md bg-purple-100 px-2 py-0.5 text-[9px] font-bold text-purple-700 uppercase sm:text-[10px]"
                >Other Condition (Not in Main 3)</span
              >
            </div>
            <input
              type="text"
              v-model="note.final_diagnosis"
              placeholder="Primary diagnosis..."
              class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:text-sm"
            />
          </div>
        </div>
      </section>

      <!-- Plan -->
      <section class="group">
        <h3 class="mb-3.5 flex items-center gap-2.5 text-sm font-bold text-gray-900 sm:text-base">
          <span
            class="flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-xs font-bold text-amber-700 shadow-xs sm:h-7 sm:w-7"
            >P</span
          >
          Plan
        </h3>
        <div class="grid gap-4 sm:grid-cols-2 sm:gap-6">
          <!-- Adaptive Prescription Section -->
          <div class="space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5">
            <div class="flex items-center justify-between border-b border-gray-100 pb-3">
              <div class="flex items-center gap-2">
                <div
                  class="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700"
                >
                  <Icon
                    name="lucide:pill"
                    class="text-sm"
                  />
                </div>
                <h4 class="text-xs font-bold tracking-wider text-gray-800 uppercase">
                  Prescription
                </h4>
              </div>

              <button
                type="button"
                @click="handleOpenMedicineLibrary"
                class="text-primary inline-flex items-center gap-1 text-[11px] font-semibold hover:underline"
              >
                <Icon
                  name="lucide:external-link"
                  class="text-xs"
                />
                <span>Medicine Library</span>
              </button>
            </div>

            <!-- Medication Prescribing Form -->
            <div class="grid gap-3 sm:grid-cols-12 sm:items-end">
              <!-- Row 1: Medicine Name (8 cols) -->
              <div class="sm:col-span-8">
                <label
                  class="mb-1 block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Medicine
                </label>
                <select
                  v-model="selectedMedicineUuid"
                  class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-900 shadow-xs transition-all focus:ring-2 focus:outline-none sm:text-sm"
                >
                  <option value="">Select medicine</option>
                  <option
                    v-for="med in availableMedicines"
                    :key="med.uuid"
                    :value="med.uuid"
                  >
                    {{ med.name }}
                  </option>
                </select>
              </div>

              <!-- Row 1: Strength / Dosage (4 cols) -->
              <div class="sm:col-span-4">
                <label
                  class="mb-1 block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Dosage / Strength
                </label>
                <select
                  v-model="selectedVariantUuid"
                  :disabled="!selectedMedicineUuid || currentVariants.length === 0"
                  class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-900 shadow-xs transition-all focus:ring-2 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400 sm:text-sm"
                >
                  <option value="">
                    {{
                      !selectedMedicineUuid
                        ? 'Select medicine first'
                        : currentVariants.length === 0
                          ? 'No variants'
                          : 'Select dosage'
                    }}
                  </option>
                  <option
                    v-for="v in currentVariants"
                    :key="v.uuid"
                    :value="v.uuid"
                  >
                    {{ v.dosage }} {{ v.unit }}
                  </option>
                </select>
              </div>

              <!-- Row 2: Frequency Field (6 cols) -->
              <div class="sm:col-span-6">
                <label
                  class="mb-1 block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Frequency
                </label>
                <input
                  type="text"
                  v-model="rxFrequency"
                  :disabled="!selectedVariantUuid"
                  placeholder="e.g., Apply BID, Once daily at bedtime"
                  class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400 sm:text-sm"
                />
              </div>

              <!-- Row 2: Duration in Days (3 cols) -->
              <div class="sm:col-span-3">
                <label
                  class="mb-1 block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Duration (Days)
                </label>
                <input
                  type="text"
                  inputmode="numeric"
                  pattern="[0-9]*"
                  maxlength="3"
                  :value="rxDuration"
                  @keydown="handleDurationKeyDown"
                  @input="handleDurationInput"
                  @blur="handleDurationBlur"
                  :disabled="!selectedVariantUuid"
                  placeholder="e.g. 7"
                  class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400 sm:text-sm"
                />
              </div>

              <!-- Row 2: Quantity (#) (3 cols) -->
              <div class="sm:col-span-3">
                <div class="mb-1 flex min-h-[16px] items-center justify-between">
                  <label
                    class="block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                  >
                    Quantity (#)
                  </label>
                  <button
                    v-if="isQuantityManuallyEdited && (rxDuration || rxFrequency)"
                    type="button"
                    @click="resetQuantityToAuto"
                    class="text-primary cursor-pointer text-[9px] font-semibold transition-colors hover:underline"
                    title="Recalculate quantity automatically based on Frequency and Duration"
                  >
                    Reset to Auto
                  </button>
                  <span
                    v-else-if="!isQuantityManuallyEdited && rxQuantity"
                    class="text-[9px] font-semibold text-emerald-600"
                  >
                    Auto
                  </span>
                </div>
                <input
                  type="text"
                  v-model="rxQuantity"
                  @input="onQuantityInput"
                  :disabled="!selectedVariantUuid"
                  placeholder="e.g. #1 tube, #14 caps"
                  class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs font-semibold text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400 sm:text-sm"
                />
              </div>

              <!-- Row 3: Instructions / Sig (9 cols) -->
              <div class="sm:col-span-9">
                <label
                  class="mb-1 block text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Instructions / Sig
                </label>
                <textarea
                  ref="instructionsTextareaRef"
                  v-model="rxInstructions"
                  @input="resizeInstructions"
                  :disabled="!selectedVariantUuid"
                  rows="1"
                  placeholder="Instructions (e.g. apply thin layer after cleansing, take with food)"
                  class="focus:border-primary focus:ring-primary/20 [field-sizing:content] max-h-36 min-h-[42px] w-full resize-none overflow-y-auto rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none disabled:bg-gray-100 disabled:text-gray-400 sm:text-sm"
                ></textarea>
              </div>

              <!-- Row 3: Add to Rx Button (3 cols) -->
              <div class="flex justify-end sm:col-span-3">
                <button
                  type="button"
                  @click="handleAddMedicationToPrescription"
                  :disabled="!selectedMedicineUuid || !selectedVariantUuid"
                  class="bg-primary hover:bg-primary/90 inline-flex h-[42px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-bold text-white shadow-xs transition-all disabled:opacity-40 sm:text-sm"
                >
                  <Icon
                    name="lucide:plus"
                    class="text-sm"
                  />
                  <span>Add to Rx</span>
                </button>
              </div>
            </div>

            <!-- Prescription Draft Textarea -->
            <div class="space-y-1.5 border-t border-gray-200/60 pt-3">
              <div class="flex items-center justify-between">
                <label
                  class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                >
                  Prescription Draft
                </label>
                <div class="flex items-center gap-2.5">
                  <button
                    v-if="note.prescription && note.prescription.trim()"
                    type="button"
                    :disabled="isDownloadingRxPdf"
                    @click="handleDownloadRxPdf"
                    class="flex items-center gap-1 text-[11px] font-bold text-emerald-600 transition-colors hover:text-emerald-800"
                  >
                    <Icon
                      v-if="isDownloadingRxPdf"
                      name="lucide:loader-2"
                      class="animate-spin text-xs"
                    />
                    <Icon
                      v-else
                      name="lucide:download"
                      class="text-xs"
                    />
                    <span>Download Rx</span>
                  </button>
                  <button
                    v-if="note.prescription && note.prescription.trim()"
                    type="button"
                    :disabled="isPreviewSaving"
                    @click="handleOpenPrescriptionPreview"
                    class="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 transition-colors hover:text-indigo-800"
                  >
                    <Icon
                      v-if="isPreviewSaving"
                      name="lucide:loader-2"
                      class="animate-spin text-xs"
                    />
                    <Icon
                      v-else
                      name="lucide:printer"
                      class="text-xs"
                    />
                    <span>Preview & Print Rx</span>
                  </button>
                  <button
                    v-if="note.prescription"
                    type="button"
                    @click="handleClearPrescriptionDraft"
                    class="text-[10px] font-semibold text-gray-400 hover:text-red-600"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <textarea
                v-model="note.prescription"
                rows="4"
                placeholder="Medication name, dosage, frequency, duration..."
                class="focus:border-primary focus:ring-primary/20 w-full resize-none rounded-lg border border-gray-300 bg-white p-3 font-mono text-xs text-gray-800 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:p-3.5 sm:text-sm"
              ></textarea>
            </div>
          </div>

          <!-- Patient Education & Instructions -->
          <div
            class="flex h-full flex-col space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5"
          >
            <div class="flex items-center justify-between border-b border-gray-100 pb-3">
              <div class="flex items-center gap-2">
                <div
                  class="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700"
                >
                  <Icon
                    name="lucide:book-open"
                    class="text-sm"
                  />
                </div>
                <h4 class="text-xs font-bold tracking-wider text-gray-800 uppercase">
                  Patient Education & Instructions
                </h4>
              </div>

              <button
                v-if="note.patient_education"
                type="button"
                @click="note.patient_education = ''"
                class="text-[10px] font-semibold text-gray-400 transition-colors hover:text-red-600"
              >
                Clear
              </button>
            </div>

            <div class="flex flex-1 flex-col">
              <textarea
                v-model="note.patient_education"
                placeholder="Skin care routines, triggers to avoid, lifestyle modifications, application directions..."
                class="focus:border-primary focus:ring-primary/20 min-h-[160px] w-full flex-1 resize-none rounded-lg border border-gray-300 bg-white p-3 text-xs text-gray-800 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:min-h-0 sm:p-3.5 sm:text-sm"
              ></textarea>
            </div>
          </div>

          <div
            ref="followUpSectionRef"
            class="flex flex-col gap-3 rounded-xl border p-3.5 shadow-xs transition-all sm:col-span-2 sm:gap-4 sm:p-6"
            :class="
              followUpError
                ? 'border-red-300 bg-red-50/40 ring-2 ring-red-200'
                : 'bg-card border-border/80'
            "
          >
            <!-- Section Header Bar -->
            <div
              class="border-border/60 flex flex-col justify-between gap-3 border-b pb-3 sm:flex-row sm:items-center"
            >
              <div class="flex items-center gap-3">
                <div
                  class="bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                >
                  <Icon
                    name="heroicons:calendar-days"
                    class="h-5 w-5"
                  />
                </div>
                <div>
                  <h4 class="text-foreground text-xs font-bold sm:text-sm">
                    Follow-Up Consultation Schedule
                  </h4>
                  <p class="text-muted-foreground text-[11px] sm:text-xs">
                    Book the patient's next clinical visit and auto-match clinic duty shifts.
                  </p>
                </div>
              </div>

              <!-- Follow-Up Toggle Switch -->
              <div
                class="grid w-full grid-cols-2 items-center gap-1 rounded-lg border border-gray-200 bg-gray-100 p-1 sm:flex sm:w-auto sm:gap-1.5"
              >
                <button
                  type="button"
                  @click="noFollowUp = false"
                  class="flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all"
                  :class="
                    !noFollowUp
                      ? 'text-primary bg-white font-bold shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  "
                >
                  <Icon
                    name="heroicons:check-circle"
                    class="h-3.5 w-3.5 shrink-0"
                  />
                  <span>Schedule</span>
                </button>
                <button
                  type="button"
                  @click="noFollowUp = true"
                  class="flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all"
                  :class="
                    noFollowUp
                      ? 'bg-white font-bold text-gray-900 shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  "
                >
                  <Icon
                    name="heroicons:no-symbol"
                    class="h-3.5 w-3.5 shrink-0"
                  />
                  <span>Not Required</span>
                </button>
              </div>
            </div>

            <!-- When Follow-up is Enabled -->
            <template v-if="!noFollowUp">
              <!-- Quick Interval Shortcuts -->
              <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span
                  class="text-muted-foreground mr-1 flex items-center gap-1 text-[10px] font-bold tracking-wider uppercase sm:text-xs"
                >
                  <Icon
                    name="heroicons:bolt"
                    class="h-3.5 w-3.5 text-amber-500"
                  />
                  Quick Intervals:
                </span>
                <button
                  v-for="preset in [
                    { label: '+1 Week', days: 7 },
                    { label: '+2 Weeks', days: 14 },
                    { label: '+3 Weeks', days: 21 },
                    { label: '+1 Month', days: 30 },
                    { label: '+2 Months', days: 60 }
                  ]"
                  :key="preset.days"
                  type="button"
                  @click="setQuickInterval(preset.days)"
                  class="bg-foreground/5 hover:bg-primary/10 hover:text-primary border-border/80 cursor-pointer rounded-xl border px-2.5 py-1 text-[11px] font-semibold shadow-2xs transition-all active:scale-95 sm:px-3 sm:py-1.5 sm:text-xs sm:font-bold"
                >
                  {{ preset.label }}
                </button>
              </div>

              <!-- Top Row: Calendar (Left) & Date Summary + Clinic Station (Right) -->
              <div class="grid items-start gap-4 sm:gap-6 lg:grid-cols-12">
                <!-- Left: Calendar (6 cols) -->
                <div class="flex w-full flex-col space-y-2 overflow-visible lg:col-span-6">
                  <div class="border-border/60 flex items-center justify-between border-b pb-2">
                    <span
                      class="text-foreground flex items-center gap-1.5 text-[11px] font-bold sm:text-xs"
                    >
                      <Icon
                        name="heroicons:calendar"
                        class="text-primary h-3.5 w-3.5 sm:h-4 sm:w-4"
                      />
                      Select Date
                    </span>
                    <span class="text-muted-foreground text-[10px] sm:text-[11px]"
                      >Click a date below</span
                    >
                  </div>
                  <div class="w-full overflow-visible">
                    <PatientSideComponentsCalendar
                      :min-date="getTodayStr()"
                      :selected-date="followUpDateOnly"
                      :blocked-slots="blockedSlots"
                      :duty-slots="dutySlots"
                      :show-manage-blocks-link="userRole === 'doctor'"
                      :show-appointment-details-panel="false"
                      @date-selected="handleFollowUpDateSelected"
                    />
                  </div>
                </div>

                <!-- Right: Date Summary & Clinic Branch Station (6 cols) -->
                <div class="space-y-3 sm:space-y-4 lg:col-span-6">
                  <!-- Selected Date & Duty Station Status Badge -->
                  <div
                    class="space-y-2.5 rounded-xl border border-gray-200 bg-white p-3.5 shadow-xs sm:space-y-3 sm:p-4"
                  >
                    <div class="flex items-center justify-between">
                      <span
                        class="text-muted-foreground text-[10px] font-bold tracking-wider uppercase sm:text-[11px]"
                        >Target Consultation Date</span
                      >
                      <span
                        v-if="followUpDateOnly"
                        class="text-primary bg-primary/10 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                      >
                        {{ followUpDateOnly }}
                      </span>
                    </div>

                    <div
                      v-if="formattedSelectedDate"
                      class="text-foreground flex items-center gap-2 text-xs font-bold sm:text-sm"
                    >
                      <Icon
                        name="heroicons:calendar-days"
                        class="text-primary h-4 w-4 shrink-0 sm:h-5 sm:w-5"
                      />
                      <span>{{ formattedSelectedDate }}</span>
                    </div>
                    <div
                      v-else
                      class="text-muted-foreground flex items-center gap-1.5 text-[11px] italic sm:text-xs"
                    >
                      <Icon
                        name="heroicons:cursor-arrow-rays"
                        class="text-primary h-3.5 w-3.5 shrink-0 animate-bounce sm:h-4 sm:w-4"
                      />
                      <span>Pick a date from the calendar or use the quick intervals</span>
                    </div>

                    <!-- Matched Duty Shift Badge -->
                    <div
                      v-if="matchedDutyShift"
                      class="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 pt-2 text-[11px] font-medium text-emerald-700 sm:text-xs sm:font-semibold"
                    >
                      <div class="h-2 w-2 shrink-0 rounded-full bg-emerald-500"></div>
                      <span
                        >Duty Shift:
                        <strong>{{
                          matchedDutyShift.clinic?.name || matchedDutyShift.location_name
                        }}</strong>
                        ({{ matchedDutyShift.start_time.slice(0, 5) }} -
                        {{ matchedDutyShift.end_time.slice(0, 5) }})</span
                      >
                    </div>
                  </div>

                  <!-- Clinic / Location Selector -->
                  <div
                    class="space-y-2 rounded-xl border border-gray-200 bg-white p-3.5 shadow-xs sm:space-y-2.5 sm:p-4"
                  >
                    <div class="flex items-center justify-between">
                      <label
                        class="text-muted-foreground flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase sm:text-[11px]"
                      >
                        <Icon
                          name="heroicons:building-office-2"
                          class="text-primary h-3.5 w-3.5 sm:h-4 sm:w-4"
                        />
                        Clinic Station / Location
                      </label>
                      <span
                        v-if="wasLocationAutofilled"
                        class="flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700 sm:text-[10px]"
                      >
                        <Icon
                          name="material-symbols:check-circle"
                          class="h-2.5 w-2.5 text-emerald-600 sm:h-3 sm:w-3"
                        />
                        Autofilled from Duty Preset
                      </span>
                    </div>

                    <select
                      v-if="clinics.length > 0"
                      v-model="followUpLocation"
                      @change="wasLocationAutofilled = false"
                      class="focus:border-primary focus:ring-primary/20 w-full cursor-pointer rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-gray-900 shadow-xs transition-all focus:ring-2 focus:outline-none sm:text-sm"
                    >
                      <option
                        value=""
                        disabled
                      >
                        -- Select a Clinic Location --
                      </option>
                      <option
                        v-for="c in clinics"
                        :key="c.id"
                        :value="c.name"
                      >
                        {{ c.name }} {{ c.address ? `(${c.address})` : '' }}
                      </option>
                      <option value="__custom__">+ Other / Custom Location</option>
                    </select>

                    <input
                      v-if="clinics.length === 0 || followUpLocation === '__custom__'"
                      type="text"
                      v-model="customFollowUpLocation"
                      @input="wasLocationAutofilled = false"
                      placeholder="e.g. SkinCare Clinic, Room 402"
                      class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              <!-- Full-Width Bottom Row: Time Slot Selection -->
              <div class="w-full space-y-3">
                <AppTimeRangePicker
                  v-model:start-time="followUpTimeOnly"
                  v-model:end-time="followUpEndTimeOnly"
                  :date="followUpDateOnly"
                  :blocked-slots="dateBlockedSlots"
                  :duty-slots="dateDutySlots"
                  :existing-appointments="dateExistingAppts"
                  label="Consultation Time Window"
                />

                <!-- Off-Duty on date warning -->
                <Transition name="fade-scale">
                  <div
                    v-if="followUpDateOnly && hasNoDutyOnFollowUpDate"
                    class="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-600"
                  >
                    <Icon
                      name="material-symbols:block-rounded"
                      class="mt-0.5 shrink-0 text-sm"
                    />
                    <div>
                      <p class="font-bold">Doctor is Off-Duty on this date</p>
                      <p class="mt-0.5 text-red-500">
                        You have no scheduled duty hours on this date. Please select an available
                        date from the calendar.
                      </p>
                    </div>
                  </div>
                </Transition>

                <!-- Outside Duty Hours warning -->
                <Transition name="fade-scale">
                  <div
                    v-if="
                      followUpDateOnly && !hasNoDutyOnFollowUpDate && isFollowUpOutsideDutyHours
                    "
                    class="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-600"
                  >
                    <Icon
                      name="material-symbols:warning-rounded"
                      class="mt-0.5 shrink-0 text-sm"
                    />
                    <div>
                      <p class="font-bold">Outside Doctor's Duty Hours</p>
                      <p class="mt-0.5 text-red-500">
                        Appointments must be scheduled during your active duty hours on this date:
                        <strong>{{ dutyRangesLabel }}</strong
                        >.
                      </p>
                    </div>
                  </div>
                </Transition>

                <Transition name="fade-scale">
                  <div
                    v-if="!showSuccess && isFollowUpConflict"
                    class="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-600"
                  >
                    <Icon
                      name="material-symbols:warning-rounded"
                      class="mt-0.5 shrink-0 text-sm"
                    />
                    <div>
                      <p class="font-bold">Conflicting Appointment</p>
                      <p class="mt-0.5 text-red-500">
                        An appointment is already scheduled during this time slot. Please choose a
                        different time.
                      </p>
                    </div>
                  </div>
                </Transition>
              </div>

              <!-- Blocked date / away warning banner -->
              <div
                v-if="dateBlockedSlots.length > 0"
                class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-xs font-bold text-amber-900 shadow-xs"
              >
                <Icon
                  name="material-symbols:warning-outline-rounded"
                  class="mt-0.5 shrink-0 text-lg text-amber-600"
                />
                <div class="flex flex-col gap-0.5">
                  <span>
                    {{
                      isSelectedDateFullyBlocked
                        ? 'Full Day Marked as Away / Unavailable on your schedule'
                        : 'Away / Unavailable schedule set on this date:'
                    }}
                  </span>
                  <span
                    v-if="!isSelectedDateFullyBlocked"
                    class="text-[11px] font-semibold text-amber-700"
                  >
                    Blocked ranges:
                    <template
                      v-for="(slot, idx) in dateBlockedSlots"
                      :key="idx"
                    >
                      {{ idx > 0 ? ', ' : '' }}{{ slot.start_time.slice(0, 5) }} -
                      {{ slot.end_time.slice(0, 5) }}
                    </template>
                  </span>
                </div>
              </div>
            </template>

            <!-- Disabled follow up state -->
            <div
              v-else
              class="border-border space-y-2 rounded-xl border border-dashed bg-gray-50/50 p-6 text-center"
            >
              <Icon
                name="heroicons:calendar-days"
                class="text-muted-foreground mx-auto h-8 w-8 opacity-50"
              />
              <p class="text-muted-foreground text-xs font-semibold">
                No follow-up appointment will be scheduled for this consultation.
              </p>
              <button
                type="button"
                @click="noFollowUp = false"
                class="text-primary bg-primary/10 hover:bg-primary/20 cursor-pointer rounded-lg px-4 py-2 text-xs font-bold transition"
              >
                Enable Follow-Up Scheduling
              </button>
            </div>

            <!-- Follow up validation error -->
            <div
              v-if="followUpError"
              class="flex flex-col items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-bold text-red-600 shadow-xs sm:flex-row sm:items-center"
            >
              <div class="flex items-center gap-2">
                <Icon
                  name="material-symbols:warning-outline-rounded"
                  class="shrink-0 text-base text-red-500"
                />
                <span>{{ followUpError }}</span>
              </div>
              <button
                v-if="!patientUuid"
                type="button"
                @click="saveWithoutAccount"
                class="shrink-0 cursor-pointer rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition-all hover:bg-red-700 active:scale-95"
              >
                Save Diagnosis (No Account Required)
              </button>
            </div>

            <!-- Follow-up Instructions with Quick Suggestion Chips -->
            <div class="border-border/60 space-y-2 border-t pt-2">
              <div class="flex items-center justify-between">
                <label
                  class="text-[10px] font-bold tracking-wider text-gray-500 uppercase sm:text-xs"
                  >Follow-up Instructions & Objectives</label
                >
                <span class="text-muted-foreground text-[10px] italic sm:text-[11px]"
                  >Visible on patient reminder</span
                >
              </div>

              <input
                type="text"
                v-model="note.follow_up_instructions"
                placeholder="e.g. When to return, what symptoms to monitor, biopsy review..."
                class="focus:border-primary focus:ring-primary/20 w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-xs text-gray-900 shadow-xs transition-all placeholder:text-gray-400 focus:ring-2 focus:outline-none sm:text-sm"
              />
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Official Prescription Pad Modal -->
    <AppPrescriptionPrescriptionPadModal
      v-model="showPrescriptionPadModal"
      :diagnosis-uuid="effectiveDiagUuid"
    />

    <!-- Post-Finish Export & Exit Prompt Dialog -->
    <Teleport to="body">
      <div
        v-if="showPostFinishPrompt"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      >
        <div
          class="flex w-full max-w-md flex-col overflow-hidden rounded-3xl border border-gray-100 bg-white p-6 text-center shadow-2xl sm:p-7"
        >
          <div
            class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"
          >
            <Icon
              name="lucide:check-circle-2"
              class="text-3xl"
            />
          </div>
          <h3 class="mb-1 text-lg font-bold text-gray-900">Consultation Completed &amp; Saved!</h3>
          <p class="mb-5 text-xs leading-relaxed text-gray-500">
            Clinical notes and patient assessment records are saved. Export the clinical report PDF
            now or return to the scan page.
          </p>

          <div
            v-if="hasDownloadedReportPdf"
            class="mb-4 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700"
          >
            <Icon
              name="lucide:check-circle-2"
              class="shrink-0 text-sm"
            />
            <span>Clinical Report PDF downloaded</span>
          </div>

          <div class="flex flex-col gap-2.5">
            <button
              type="button"
              :disabled="isDownloadingReportPdf || !effectiveDiagUuid"
              @click="handleExportClinicalReportPdf"
              class="bg-primary hover:bg-primary/90 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-3 text-xs font-bold text-white shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon
                v-if="isDownloadingReportPdf"
                name="lucide:loader-2"
                class="animate-spin text-sm"
              />
              <Icon
                v-else-if="isExportLocked"
                name="lucide:lock"
                class="text-sm text-white/80"
              />
              <Icon
                v-else
                name="solar:document-medicine-bold"
                class="text-sm"
              />
              <span>{{
                isDownloadingReportPdf
                  ? 'Exporting Clinical Report...'
                  : hasDownloadedReportPdf
                    ? 'Export Clinical Report Again (PDF)'
                    : 'Export Clinical Report (PDF)'
              }}</span>
              <span
                v-if="isExportLocked"
                class="ml-1 inline-flex items-center rounded-md border border-white/30 bg-white/20 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-white"
              >
                PRO
              </span>
            </button>

            <template v-if="hasPrescription">
              <button
                type="button"
                :disabled="isDownloadingRxPdf"
                @click="handleDownloadRxPdf"
                class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon
                  v-if="isDownloadingRxPdf"
                  name="lucide:loader-2"
                  class="animate-spin text-sm"
                />
                <Icon
                  v-else
                  name="lucide:download"
                  class="text-sm"
                />
                <span>Download Prescription (PDF)</span>
              </button>

              <button
                type="button"
                @click="handleOpenPostFinishRxPreview"
                class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-50 px-5 py-2.5 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-100"
              >
                <Icon
                  name="lucide:printer"
                  class="text-sm"
                />
                <span>Preview &amp; Print Prescription (Rx)</span>
              </button>
            </template>

            <button
              type="button"
              @click="handleFinishAndExit"
              class="mt-1 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-5 py-2.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-900"
            >
              <Icon
                name="lucide:arrow-left"
                class="text-sm"
              />
              <span>Go Back to Scan Page</span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- PDF Export Feature Upgrade Modal -->
    <PdfExportUpgradeModal v-model="showExportUpgradeModal" />
  </div>
</template>
