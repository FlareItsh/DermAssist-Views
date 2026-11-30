<script setup lang="ts">
  import { ref, computed, onMounted, onUnmounted } from 'vue'
  import { useAppointments } from '~/composables/useAppointments'
  import { useDiagnosis } from '~/composables/useDiagnosis'
  import { useScanQuota } from '~/composables/useScanQuota'

  definePageMeta({
    ssr: false,
    layout: 'dashboard-sidebar-layout'
  })

  const { todayAppointments, fetchAppointments } = useAppointments()

  const {
    currentDiagnosis,
    isScanned,
    appointmentUuid,
    patientUuid,
    saveActiveDiagnosisState,
    resetScanner
  } = useDiagnosis()

  const { quota, fetchQuota, isLoading: isLoadingQuota } = useScanQuota()
  const route = useRoute()
  const isMobile = ref<boolean>(import.meta.client ? window.innerWidth < 1024 : false)

  const selectedAppointmentId = ref<string>('')

  const updateViewport = () => {
    isMobile.value = window.innerWidth < 1024
  }

  onMounted(async () => {
    updateViewport()
    window.addEventListener('resize', updateViewport)
    await Promise.all([fetchAppointments(), fetchQuota()])

    if (route.query.appointment_uuid) {
      appointmentUuid.value = String(route.query.appointment_uuid)
      selectedAppointmentId.value = String(route.query.appointment_uuid)
    }
    if (route.query.patient_uuid) {
      patientUuid.value = String(route.query.patient_uuid)
    }
    if (route.query.appointment_uuid || route.query.patient_uuid) {
      saveActiveDiagnosisState()
    }
  })

  onUnmounted(() => {
    window.removeEventListener('resize', updateViewport)
  })

  const eligibleAppointments = computed(() => {
    return todayAppointments.value.filter(
      a => a.status === 'scheduled' || a.status === 'confirmed' || a.status === 'checked_in'
    )
  })

  const handleSelectAppointment = (event: Event) => {
    const target = event.target as HTMLSelectElement
    const selectedUuid = target.value
    selectedAppointmentId.value = selectedUuid

    if (!selectedUuid) {
      appointmentUuid.value = null
      patientUuid.value = null
      saveActiveDiagnosisState()
      return
    }

    const appt = todayAppointments.value.find(
      a => a.uuid === selectedUuid || String(a.id) === selectedUuid
    )
    if (appt) {
      appointmentUuid.value = appt.uuid || String(appt.id)
      patientUuid.value = appt.patient_uuid || appt.patient?.uuid || null
      saveActiveDiagnosisState()
    }
  }

  const startNextIntake = () => {
    resetScanner()
    selectedAppointmentId.value = ''
    appointmentUuid.value = null
    patientUuid.value = null
  }
</script>

<template>
  <div class="h-full min-h-0 w-full p-2 sm:p-4">
    <!-- Top Action Bar: Appointment Selector for Reception -->
    <div
      class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs"
    >
      <div class="flex items-center gap-3">
        <div
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"
        >
          <Icon
            name="lucide:camera"
            class="text-xl"
          />
        </div>
        <div>
          <h1 class="text-base font-bold text-gray-900 sm:text-lg">Reception Triage Scanner</h1>
          <p class="text-xs text-gray-500">
            Capture pre-consultation skin lesion photos for today's arriving patients.
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <label
          for="appointment-select"
          class="text-xs font-bold text-gray-700"
        >
          Assign To:
        </label>
        <select
          id="appointment-select"
          :value="selectedAppointmentId"
          @change="handleSelectAppointment"
          class="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-medium text-gray-800 outline-none focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
        >
          <option value="">-- General Walk-in (Unassigned) --</option>
          <option
            v-for="appt in eligibleAppointments"
            :key="appt.uuid || appt.id"
            :value="appt.uuid || appt.id"
          >
            {{ appt.doctor }} • {{ appt.time }} ({{ appt.info }})
          </option>
        </select>

        <button
          v-if="isScanned"
          type="button"
          @click="startNextIntake"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 shadow-2xs hover:bg-gray-50 active:scale-95"
        >
          <Icon
            name="lucide:rotate-ccw"
            class="text-sm text-gray-500"
          />
          <span>Start Next Intake</span>
        </button>
      </div>
    </div>

    <!-- Main Scanner Layout -->
    <div class="flex h-[calc(100%-80px)] min-h-0 w-full flex-col gap-5 lg:flex-row">
      <!-- Left: Camera Viewport -->
      <div class="flex h-full min-h-0 flex-1 flex-col">
        <ClientOnly>
          <AppScanner />
        </ClientOnly>
      </div>

      <!-- Right: AI Findings & Assessment Summary -->
      <div class="flex h-full min-h-0 w-full shrink-0 flex-col lg:w-[380px] xl:w-[440px]">
        <ClientOnly>
          <AppDiagnosisFindingsSummary role="doctor" />
        </ClientOnly>
      </div>
    </div>
  </div>
</template>
