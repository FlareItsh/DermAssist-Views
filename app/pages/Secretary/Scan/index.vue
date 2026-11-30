<script setup lang="ts">
  import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
  import { useAppointments } from '~/composables/useAppointments'
  import { useDiagnosis } from '~/composables/useDiagnosis'
  import { useScanQuota } from '~/composables/useScanQuota'

  definePageMeta({
    ssr: false,
    layout: 'dashboard-sidebar-layout'
  })

  const { appointments, todayAppointments, fetchAppointments } = useAppointments()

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

  // Bidirectional sync: keep top dropdown aligned with active diagnosis appointmentUuid
  watch(
    () => appointmentUuid.value,
    val => {
      selectedAppointmentId.value = val || ''
    },
    { immediate: true }
  )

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

  const currentEncounterAppt = computed(() => {
    if (!appointmentUuid.value) return null
    return appointments.value.find(
      a => a.uuid === appointmentUuid.value || String(a.id) === appointmentUuid.value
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

    const appt = appointments.value.find(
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
    <!-- Top Action Bar: Encounter Banner & Selector -->
    <div
      class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-3.5 shadow-xs sm:p-4"
    >
      <div class="flex items-center gap-3">
        <!-- Back to Appointments Button -->
        <AppButton
          variant="ghost"
          size="sm"
          class="rounded-xl border border-gray-200 bg-gray-50/80 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100"
          @click="navigateTo('/Secretary/Appointments')"
        >
          <Icon
            name="lucide:arrow-left"
            class="mr-1.5 text-sm text-gray-500"
          />
          <span>Appointments</span>
        </AppButton>

        <div
          v-if="currentEncounterAppt"
          class="flex items-center gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-1.5"
        >
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white"
          >
            <Icon
              name="lucide:user"
              class="text-sm"
            />
          </div>
          <div>
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-bold text-gray-900">
                {{
                  currentEncounterAppt.patient
                    ? `${currentEncounterAppt.patient.first_name} ${currentEncounterAppt.patient.last_name}`
                    : currentEncounterAppt.doctor || 'Patient'
                }}
              </span>
              <span
                class="py-0.2 rounded bg-indigo-200/60 px-1.5 text-[10px] font-bold text-indigo-800"
              >
                {{ currentEncounterAppt.time }}
              </span>
            </div>
            <p class="text-[11px] text-gray-500">
              Condition:
              <span class="font-medium text-gray-700">{{
                currentEncounterAppt.info || 'Not specified'
              }}</span>
            </p>
          </div>
        </div>

        <div
          v-else
          class="flex items-center gap-2"
        >
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"
          >
            <Icon
              name="lucide:camera"
              class="text-lg"
            />
          </div>
          <div>
            <h1 class="text-sm font-bold text-gray-900 sm:text-base">Reception Triage Scanner</h1>
            <p class="text-[11px] text-gray-500">
              Pre-consultation lesion photography for arriving patients.
            </p>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <label
          for="appointment-select"
          class="text-xs font-bold text-gray-700"
        >
          {{ currentEncounterAppt ? 'Switch Patient:' : 'Select Encounter:' }}
        </label>
        <select
          id="appointment-select"
          :value="selectedAppointmentId"
          @change="handleSelectAppointment"
          class="rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-800 outline-none focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
        >
          <option value="">-- General Walk-in (Unassigned) --</option>
          <option
            v-for="appt in eligibleAppointments"
            :key="appt.uuid || appt.id"
            :value="appt.uuid || appt.id"
          >
            {{
              appt.patient
                ? `${appt.patient.first_name} ${appt.patient.last_name}`
                : appt.doctor || 'Patient'
            }}
            • {{ appt.time }} ({{ appt.info }})
          </option>
        </select>

        <button
          v-if="isScanned"
          type="button"
          @click="startNextIntake"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 shadow-2xs hover:bg-gray-50 active:scale-95"
        >
          <Icon
            name="lucide:rotate-ccw"
            class="text-sm text-gray-500"
          />
          <span>Scan Next Patient</span>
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

      <!-- Right: AI Findings & Assessment Summary (Secretary Role) -->
      <div class="flex h-full min-h-0 w-full shrink-0 flex-col lg:w-[380px] xl:w-[440px]">
        <ClientOnly>
          <AppDiagnosisFindingsSummary role="secretary" />
        </ClientOnly>
      </div>
    </div>
  </div>
</template>
