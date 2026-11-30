<script setup lang="ts">
  import { useRoute, useRouter } from 'vue-router'
  import { useAppointments } from '~/composables/useAppointments'
  import { useStorage } from '~/composables/useStorage'

  definePageMeta({
    layout: 'dashboard-sidebar-layout'
  })

  const route = useRoute()
  const router = useRouter()
  const uuid = route.params.uuid as string

  const { appointments, completedAppointments, pending, fetchAppointments } = useAppointments()
  const { getStorageUrl } = useStorage()

  onMounted(() => {
    if (!appointments.value.length) {
      fetchAppointments()
    }
  })

  const appointment = computed(() => {
    return (
      appointments.value.find(a => a.uuid === uuid || a.id === uuid) ||
      completedAppointments.value.find(a => a.uuid === uuid || a.id === uuid)
    )
  })

  const formattedDate = computed(() => {
    if (!appointment.value?.date) return 'TBD'
    return new Date(appointment.value.date).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
  })

  const patientName = computed(() => {
    const p = appointment.value?.patient
    if (p) {
      const full = `${p.first_name || ''} ${p.last_name || ''}`.trim()
      if (full) return full
    }
    return appointment.value?.doctor || 'Patient'
  })

  const showScanViewerModal = ref(false)
  const scanViewerInitialTab = ref<'intake' | 'home'>('intake')

  const openScanViewer = (tab: 'intake' | 'home' = 'intake') => {
    scanViewerInitialTab.value = tab
    showScanViewerModal.value = true
  }

  const goToIntakeScan = () => {
    showScanViewerModal.value = false
    const appt = appointment.value
    if (!appt) return
    router.push({
      path: '/Secretary/Scan',
      query: {
        appointment_uuid: appt.uuid || appt.id,
        patient_uuid: appt.patient_uuid || appt.patient?.uuid || ''
      }
    })
  }

  const getInitials = (name: string): string => {
    if (!name) return ''
    const cleanName = name.replace(/^Dr\.\s+/i, '')
    const parts = cleanName.trim().split(/\s+/)
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase()
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  }
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden bg-gray-50/50 p-6">
    <!-- Header -->
    <div class="mb-8 flex items-center gap-4">
      <AppButton
        variant="ghost"
        size="icon"
        @click="router.back()"
        class="rounded-full bg-white shadow-sm ring-1 ring-gray-200"
      >
        <svg
          class="h-5 w-5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M10 19l-7-7m0 0l7-7m-7 7h18"
          />
        </svg>
      </AppButton>
      <div>
        <h1 class="text-3xl font-bold text-gray-900">Clinical Consultation</h1>
        <p class="text-gray-500">Review patient history and record clinical notes.</p>
      </div>
    </div>

    <div
      v-if="pending"
      class="flex flex-1 items-center justify-center"
    >
      <Icon
        name="material-symbols:sync"
        class="animate-spin text-4xl text-indigo-500"
      />
    </div>

    <div
      v-else-if="appointment"
      class="custom-scrollbar flex-1 space-y-6 overflow-y-auto pr-2"
    >
      <!-- Patient Information Card -->
      <div class="flex items-start gap-6 rounded-3xl border border-gray-200 bg-white p-6 shadow-sm">
        <button
          v-if="appointment.diagnosis_image"
          type="button"
          class="h-24 w-24 shrink-0 cursor-pointer overflow-hidden rounded-2xl border-2 border-indigo-100 bg-gray-50 transition hover:border-indigo-300"
          title="Click to inspect lesion photo"
          @click="
            openScanViewer(
              appointment.intake_scan || appointment.in_clinic_diagnosis ? 'intake' : 'home'
            )
          "
        >
          <img
            :src="getStorageUrl(appointment.diagnosis_image)"
            class="h-full w-full object-cover"
          />
        </button>
        <div
          v-else
          class="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-2 border-indigo-100 bg-indigo-50 text-2xl font-bold text-indigo-600"
        >
          {{ getInitials(patientName) }}
        </div>
        <div class="flex-1 space-y-4">
          <div>
            <h2 class="text-2xl font-bold text-gray-900">{{ patientName }}</h2>
            <div class="mt-1 flex items-center gap-2">
              <AppBadge color="primary">{{ appointment.time }}</AppBadge>
              <span class="text-gray-400">•</span>
              <span class="text-sm font-medium text-gray-600">{{ formattedDate }}</span>
            </div>
          </div>

          <div
            class="flex flex-wrap gap-4 rounded-2xl border border-indigo-100/50 bg-indigo-50/50 p-4"
          >
            <div class="flex min-w-[140px] flex-1 flex-col">
              <span class="text-[10px] font-bold tracking-widest text-indigo-400 uppercase"
                >Reported Condition</span
              >
              <span class="font-bold text-indigo-900">{{ appointment.info }}</span>
            </div>
            <div
              class="flex min-w-[140px] flex-1 flex-col"
              v-if="appointment.home_scan"
            >
              <span class="text-[10px] font-bold tracking-widest text-indigo-400 uppercase"
                >Patient Home Scan</span
              >
              <span class="font-mono font-bold text-indigo-700">Attached (Preserved)</span>
            </div>
            <div class="flex min-w-[140px] flex-1 flex-col">
              <span class="text-[10px] font-bold tracking-widest text-emerald-500 uppercase"
                >Intake Scan</span
              >
              <span
                class="font-mono font-bold"
                :class="
                  appointment.in_clinic_diagnosis_id || appointment.in_clinic_diagnosis
                    ? 'text-emerald-700'
                    : 'text-gray-500'
                "
              >
                {{
                  appointment.in_clinic_diagnosis_id || appointment.in_clinic_diagnosis
                    ? 'Captured & Ready'
                    : 'Not Captured'
                }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Unified Clinical Imaging Hub (Both Intake & Patient Home Scan preserved) -->
      <AppClinicalImagingHub
        :intake-scan="appointment.intake_scan || appointment.in_clinic_diagnosis"
        :home-scan="appointment.home_scan"
        :fallback-label="appointment.info"
        :patient-name="patientName"
        role="secretary"
        @inspect="openScanViewer"
        @capture="goToIntakeScan"
      />

      <!-- Clinical Note Form -->
      <AppClinicalNoteForm
        :appointment-uuid="uuid"
        :diagnosis-id="appointment.in_clinic_diagnosis_id || appointment.diagnosis_id"
        :diagnosis-uuid="appointment.in_clinic_diagnosis?.uuid || appointment.diagnosis?.uuid"
        :condition-name="
          appointment.in_clinic_diagnosis?.label || appointment.diagnosis?.label || appointment.info
        "
        :is-out-of-scope="
          appointment.in_clinic_diagnosis?.is_out_of_scope || appointment.diagnosis?.is_out_of_scope
        "
        :detected-category="
          appointment.in_clinic_diagnosis?.out_of_scope_category ||
          appointment.diagnosis?.out_of_scope_category
        "
        :active-appeal="appointment.in_clinic_diagnosis?.appeal || appointment.diagnosis?.appeal"
      />
    </div>

    <div
      v-else
      class="flex flex-col items-center justify-center py-20 text-center"
    >
      <h3 class="text-xl font-bold text-gray-900">Appointment not found</h3>
      <p class="mt-2 text-gray-500">The consultation you are looking for does not exist.</p>
    </div>

    <!-- Full Clinical Scan Viewer Modal -->
    <AppModalClinicalScanViewerModal
      :is-open="showScanViewerModal"
      :intake-scan="appointment?.intake_scan || appointment?.in_clinic_diagnosis"
      :home-scan="appointment?.home_scan"
      :initial-tab="scanViewerInitialTab"
      :patient-name="patientName"
      :can-retake="true"
      @close="showScanViewerModal = false"
      @retake="goToIntakeScan"
    />
  </div>
</template>
