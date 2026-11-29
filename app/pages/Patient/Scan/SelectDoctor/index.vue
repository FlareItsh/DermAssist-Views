<script setup lang="ts">
  import { ref, computed, onMounted } from 'vue'
  import { useRoute, useRouter } from '#app'
  import { toast } from 'vue-sonner'
  import { userService } from '~/api/user/UserService'
  import { conversationService } from '~/api/conversation/ConversationService'
  import { appointmentService } from '~/api/appointment/AppointmentService'

  definePageMeta({
    layout: 'dashboard-sidebar-layout',
    alias: ['/patient/scan/select-doctor', '/Patient/Scan/SelectDoctor']
  })

  const route = useRoute()
  const router = useRouter()
  const diagnosisUuid = computed(
    () => (route.query.diagnosis_uuid as string) || (route.query.diagnosis as string) || ''
  )
  const actionType = computed(() => (route.query.action as string) || 'appointment')

  const { getStorageUrl } = useStorage()
  const { uuid: authUuid } = useAuth()
  const userUuid = computed(() => authUuid.value || useCookie('user_uuid').value || '')
  const { selectDoctor } = useDoctorSelection()

  const allNearbyDoctors = ref<any[]>([])
  const isLoading = ref(true)
  const isSubmitting = ref(false)
  const isDoctorRegistered = ref(false)

  const haversineDistance = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371
    const dLat = (lat2 - lat1) * (Math.PI / 180)
    const dLng = (lng2 - lng1) * (Math.PI / 180)
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2)
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  }

  const parseCoordinate = (value: unknown): number | null => {
    const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? ''))
    return Number.isFinite(parsed) ? parsed : null
  }

  const fetchAllDoctors = async () => {
    try {
      const patientRes = await userService.show(userUuid.value as string, { t: Date.now() })
      const patient = patientRes?.data ?? patientRes

      isDoctorRegistered.value = Boolean(patient?.is_doctor_registered)

      if (patient?.is_doctor_registered && patient?.registered_by_doctor) {
        allNearbyDoctors.value = [{ ...patient.registered_by_doctor, distance: 0 }]
        isLoading.value = false
        return
      }

      let patLat = parseCoordinate(patient?.latitude)
      let patLng = parseCoordinate(patient?.longitude)

      const doctorsRes = await userService.list({
        role: 'doctor',
        status: 'verified',
        recommended_only: 1,
        per_page: 100
      })
      const doctors: any[] = doctorsRes?.data ?? []

      if (patLat !== null && patLng !== null) {
        allNearbyDoctors.value = doctors
          .filter(d => d.latitude != null && d.longitude != null && d.uuid !== patient?.uuid)
          .map(d => ({
            ...d,
            distance: haversineDistance(
              patLat as number,
              patLng as number,
              parseFloat(d.latitude),
              parseFloat(d.longitude)
            )
          }))
          .sort((a, b) => a.distance - b.distance)
      } else {
        allNearbyDoctors.value = doctors.map(d => ({ ...d, distance: 0 }))
      }
    } catch (e) {
      console.error('Failed to fetch doctors:', e)
    } finally {
      isLoading.value = false
    }
  }

  const activeChatDoctorUuid = ref<string | null>(null)

  const getFallbackDiagnosisUuid = (): string => {
    if (diagnosisUuid.value) return diagnosisUuid.value
    if (import.meta.client) {
      try {
        const stored = localStorage.getItem('da_guest_scan_result')
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed?.diagnosis_uuid || parsed?.uuid) return parsed.diagnosis_uuid || parsed.uuid
        }
      } catch (_) {}
    }
    return ''
  }

  const handleBookAppointment = async (doc: any) => {
    const docId = doc.id || doc.uuid
    const diag = getFallbackDiagnosisUuid()
    await navigateTo({
      path: '/Patient/Appointments',
      query: {
        doctor: String(docId),
        book: 'true',
        ...(diag ? { diagnosis_uuid: diag } : {})
      }
    })
  }

  const handleSendMessage = async (doc: any) => {
    if (isSubmitting.value) return
    const docId = doc.id || doc.uuid
    const diag = getFallbackDiagnosisUuid()
    isSubmitting.value = true
    activeChatDoctorUuid.value = doc.uuid
    try {
      const convRes = await conversationService.create({ doctor_id: docId })
      const convUuid =
        convRes?.data?.id || convRes?.id || convRes?.data?.uuid || convRes?.uuid
      if (convUuid) {
        if (diag) {
          await conversationService.sendMessage(
            convUuid,
            `[SCAN_RESULT:${diag}]`
          )
          toast.success(`Scan findings shared with Dr. ${doc.last_name || 'Doctor'}!`)
        }
        await navigateTo(`/Patient/Messages/${convUuid}`)
        return
      }
    } catch (err: any) {
      console.error('Failed to dispatch doctor conversation:', err)
      toast.error(err?.data?.message || err?.message || 'Could not start conversation.')
    } finally {
      isSubmitting.value = false
      activeChatDoctorUuid.value = null
    }
  }

  const handleBack = () => {
    if (diagnosisUuid.value) {
      router.back()
    } else {
      navigateTo('/Patient')
    }
  }

  onMounted(() => {
    fetchAllDoctors()
  })
</script>

<template>
  <div
    class="flex flex-col sm:h-[calc(100vh-8rem)] sm:overflow-hidden sm:rounded-[2.5rem] sm:border sm:border-gray-100 sm:bg-white sm:shadow-sm"
  >
    <!-- Header -->
    <header
      class="flex shrink-0 items-center justify-between gap-2 py-4 sm:border-b sm:border-gray-100 sm:px-10 sm:py-6"
    >
      <AppButton
        variant="unstyled"
        size="unstyled"
        rounded="unstyled"
        @click="handleBack"
        class="group hover:text-primary flex shrink-0 items-center gap-1.5 text-gray-500 transition-colors sm:gap-2"
      >
        <div
          class="group-hover:bg-primary/10 flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 transition-colors sm:h-9 sm:w-9"
        >
          <Icon
            name="material-symbols:arrow-back-rounded"
            class="text-base sm:text-lg"
          />
        </div>
        <span class="xs:inline hidden text-xs font-medium sm:text-sm">
          {{ diagnosisUuid ? 'Back' : 'Back to Results' }}
        </span>
      </AppButton>

      <div class="text-center min-w-0">
        <h1 class="truncate text-base font-semibold text-gray-900 sm:text-xl">
          {{
            isDoctorRegistered
              ? 'Your Attending Dermatologist'
              : diagnosisUuid
                ? 'Choose a Dermatologist for Consultation'
                : 'Select Dermatologist'
          }}
        </h1>
        <p
          v-if="diagnosisUuid"
          class="hidden sm:block text-xs text-gray-500 mt-0.5"
        >
          Send your unlocked scan findings directly or book an appointment with a specialist.
        </p>
      </div>

      <div class="w-8 shrink-0 sm:w-32"></div>
      <!-- Spacer for center alignment -->
    </header>

    <!-- Main Content -->
    <main class="custom-scrollbar flex-1 p-0 sm:overflow-y-auto sm:p-10">
      <div
        v-if="isLoading"
        class="flex justify-center py-16 sm:py-20"
      >
        <Icon
          name="svg-spinners:ring-resize"
          class="text-primary text-3xl sm:text-4xl"
        />
      </div>

      <div
        v-else
        class="mx-auto flex max-w-5xl flex-col gap-4 pt-2.5 pb-6 sm:grid sm:grid-cols-1 sm:gap-5 sm:pt-3 sm:pb-0 md:grid-cols-2"
      >
        <div
          v-if="isDoctorRegistered"
          class="col-span-full mb-1 flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 text-gray-700 shadow-xs"
        >
          <Icon
            name="material-symbols:lock-outline"
            class="shrink-0 text-lg text-gray-400"
          />
          <p class="text-xs leading-relaxed font-normal text-gray-600 sm:text-sm">
            Your account was registered by your attending dermatologist. All appointments and scan
            findings are managed directly with them.
          </p>
        </div>

        <div
          v-for="(doc, index) in allNearbyDoctors"
          :key="doc.uuid"
          class="group relative flex flex-col justify-between rounded-2xl border border-gray-100 bg-white p-4 shadow-xs transition-all duration-200 hover:border-gray-200 hover:shadow-sm sm:p-5"
        >
          <!-- Nearest Match Badge -->
          <div
            v-if="index === 0 && !isDoctorRegistered"
            class="bg-primary absolute -top-2.5 left-4 z-10 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold text-white shadow-xs sm:-top-3 sm:left-6 sm:px-3 sm:py-0.5 sm:text-xs"
          >
            <Icon
              name="solar:shield-check-bold"
              size="12"
              class="shrink-0"
            />
            <span>Nearest Dermatologist</span>
          </div>

          <!-- Top Row: Avatar & Doctor Details -->
          <div class="flex items-start gap-3.5 sm:gap-4">
            <!-- Doctor Avatar -->
            <div class="relative shrink-0">
              <img
                :src="doc.avatar_path ? getStorageUrl(doc.avatar_path) : ''"
                :onerror="`this.src='https://ui-avatars.com/api/?name=${encodeURIComponent((doc.first_name || 'D') + '+' + (doc.last_name || 'r'))}&background=7B5EF5&color=fff&size=256'`"
                class="h-14 w-14 rounded-2xl object-cover sm:h-16 sm:w-16"
                alt="Doctor photo"
              />
              <span
                class="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-emerald-500 shadow ring-2 ring-white"
              >
                <Icon
                  name="lucide:check"
                  class="size-3 text-white"
                />
              </span>
            </div>

            <!-- Doctor Details -->
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <h4
                  class="group-hover:text-primary truncate text-sm font-semibold text-gray-900 transition-colors sm:text-base"
                >
                  Dr. {{ doc.first_name }} {{ doc.last_name }}
                </h4>
                <div
                  class="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 sm:text-xs"
                >
                  <Icon
                    name="material-symbols:verified-rounded"
                    size="13"
                    class="shrink-0 text-emerald-600"
                  />
                  <span>Verified</span>
                </div>
              </div>

              <p
                v-if="doc.affiliation"
                class="mt-0.5 truncate text-xs font-normal text-gray-500"
              >
                {{ doc.affiliation }}
              </p>

              <div
                class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-gray-500"
              >
                <div class="flex items-center gap-1 truncate">
                  <Icon
                    name="material-symbols:location-on-outline"
                    size="14"
                    class="shrink-0 text-gray-400"
                  />
                  <span class="truncate">{{ doc.city }}, {{ doc.province }}</span>
                </div>
                <template v-if="doc.distance > 0">
                  <span class="text-gray-300">•</span>
                  <span class="font-medium text-gray-600"
                    >{{ Math.round(doc.distance * 10) / 10 }} km away</span
                  >
                </template>
              </div>
            </div>
          </div>

          <!-- Action Buttons: 50/50 Dual Actions -->
          <div class="mt-4 grid grid-cols-2 gap-2.5 border-t border-gray-100 pt-3">
            <button
              type="button"
              class="bg-primary hover:bg-primary/90 text-white min-w-0 flex h-9.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold shadow-xs transition-all active:scale-[0.98] disabled:opacity-60"
              :disabled="isSubmitting"
              @click="handleBookAppointment(doc)"
            >
              <Icon
                name="lucide:calendar-plus"
                class="size-3.5 shrink-0"
              />
              <span class="truncate">Book Appointment</span>
            </button>
            <button
              type="button"
              class="border-input hover:bg-muted/60 text-foreground min-w-0 flex h-9.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border bg-background px-3 text-xs font-semibold shadow-xs transition-all active:scale-[0.98] disabled:opacity-60"
              :disabled="isSubmitting"
              @click="handleSendMessage(doc)"
            >
              <Icon
                v-if="activeChatDoctorUuid === doc.uuid"
                name="lucide:loader-2"
                class="size-3.5 shrink-0 animate-spin"
              />
              <Icon
                v-else
                name="lucide:message-circle"
                class="size-3.5 shrink-0"
              />
              <span class="truncate">{{
                activeChatDoctorUuid === doc.uuid ? 'Opening...' : 'Send Message'
              }}</span>
            </button>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>
