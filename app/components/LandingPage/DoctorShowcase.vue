<script setup lang="ts">
  import { ref, onMounted, computed } from 'vue'
  import { userService } from '~/api/user/UserService'
  import { useAuth } from '~/composables/useAuth'
  import { useDoctorIntent } from '~/composables/useDoctorIntent'
  import { useStorage } from '~/composables/useStorage'

  const props = withDefaults(
    defineProps<{
      variant?: 'landing' | 'minimal'
      title?: string
      subtitle?: string
    }>(),
    {
      variant: 'landing',
      title: '',
      subtitle: ''
    }
  )

  const { isAuthenticated, role } = useAuth()
  const { setDoctorIntent } = useDoctorIntent()
  const { getStorageUrl } = useStorage()

  const doctors = ref<any[]>([])
  const isLoading = ref(true)
  const hasError = ref(false)

  onMounted(async () => {
    try {
      const res = await userService.listPublicDoctors()
      doctors.value = (res as any)?.data ?? (Array.isArray(res) ? res : [])
    } catch {
      hasError.value = true
    } finally {
      isLoading.value = false
    }
  })

  const getDoctorName = (d: any) =>
    `Dr. ${d.first_name ?? ''} ${d.last_name ?? ''}`.replace(/\s+/g, ' ').trim()

  const getDoctorClinic = (d: any): string => {
    if (d.owned_clinics?.length) return d.owned_clinics[0].name
    if (d.clinic_memberships?.length) return d.clinic_memberships[0].clinic?.name ?? ''
    return d.affiliation ?? d.workplace_name ?? 'Private Practice'
  }

  const getDoctorLocation = (d: any): string => {
    if (d.city && d.province) return `${d.city}, ${d.province}`
    return d.city ?? d.province ?? 'Philippines'
  }

  const getDoctorAvatar = (d: any): string | null => {
    if (d.avatar_path) return getStorageUrl(d.avatar_path)
    if (d.doctor_verification?.id_photo_path)
      return getStorageUrl(d.doctor_verification.id_photo_path)
    return null
  }

  const getDoctorInitials = (d: any): string => {
    const f = (d.first_name ?? '').charAt(0).toUpperCase()
    const l = (d.last_name ?? '').charAt(0).toUpperCase()
    return `${f}${l}` || 'DR'
  }

  const handleBook = (d: any) => {
    if (isAuthenticated.value && role.value?.toLowerCase().includes('patient')) {
      navigateTo(`/Patient/Appointments?doctor=${d.uuid}&book=true`)
      return
    }
    setDoctorIntent({
      doctorUuid: d.uuid,
      doctorName: getDoctorName(d),
      doctorAvatarUrl: getDoctorAvatar(d),
      action: 'appointment'
    })
    navigateTo(`/Auth/Login?doctor_uuid=${d.uuid}&action=appointment`)
  }

  const handleMessage = (d: any) => {
    if (isAuthenticated.value && role.value?.toLowerCase().includes('patient')) {
      navigateTo(`/Patient/Appointments?doctor=${d.uuid}&chat=true`)
      return
    }
    setDoctorIntent({
      doctorUuid: d.uuid,
      doctorName: getDoctorName(d),
      doctorAvatarUrl: getDoctorAvatar(d),
      action: 'message'
    })
    navigateTo(`/Auth/Login?doctor_uuid=${d.uuid}&action=message`)
  }

  const skeletonCount = computed(() => (isLoading.value ? 3 : 0))
</script>

<template>
  <section class="mx-auto w-full max-w-7xl">
    <!-- Minimalist Header (for Scan page / sub-pages) -->
    <div
      v-if="variant === 'minimal'"
      class="border-border/60 mb-6 flex flex-col gap-1 border-b pb-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex items-center gap-2.5">
        <div class="bg-primary h-5 w-1.5 shrink-0 rounded-full"></div>
        <div>
          <h3 class="text-foreground text-lg font-bold tracking-tight sm:text-xl">
            {{ title || 'Available Dermatologists' }}
          </h3>
          <p class="text-muted-foreground text-xs sm:text-sm">
            {{
              subtitle || 'Board-certified specialists available for consultation & appointments.'
            }}
          </p>
        </div>
      </div>
    </div>

    <!-- Default Landing Page Header -->
    <div
      v-else
      class="mb-10 flex flex-col items-center text-center"
    >
      <span
        class="bg-primary/10 text-primary mb-4 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold tracking-widest uppercase"
      >
        <Icon
          name="lucide:stethoscope"
          class="size-3.5"
        />
        Board-Certified Dermatologists
      </span>
      <h2 class="text-foreground text-3xl font-bold tracking-tight sm:text-4xl">
        Meet Our Verified Specialists
      </h2>
      <p class="text-muted-foreground mt-3 max-w-xl text-sm leading-relaxed sm:text-base">
        Connect directly with licensed dermatologists in Davao. Book an appointment or send a
        message — no referral needed.
      </p>
    </div>

    <!-- Error state -->
    <div
      v-if="hasError"
      class="flex flex-col items-center gap-3 py-16 text-center"
    >
      <Icon
        name="lucide:wifi-off"
        class="text-muted-foreground/40 size-10"
      />
      <p class="text-muted-foreground text-sm">Could not load doctors at this time.</p>
    </div>

    <!-- Empty state (after load, no doctors) -->
    <div
      v-else-if="!isLoading && doctors.length === 0"
      class="flex flex-col items-center gap-3 py-16 text-center"
    >
      <Icon
        name="lucide:user-x"
        class="text-muted-foreground/40 size-10"
      />
      <p class="text-muted-foreground text-sm">No verified specialists available right now.</p>
    </div>

    <!-- Doctor Grid -->
    <div
      v-else
      class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
    >
      <!-- Skeleton cards -->
      <template v-if="isLoading">
        <div
          v-for="i in 3"
          :key="`sk-${i}`"
          class="border-border/60 flex animate-pulse flex-col gap-4 rounded-3xl border bg-white p-6 shadow-sm"
        >
          <div class="flex items-center gap-4">
            <div class="bg-muted size-16 rounded-2xl" />
            <div class="flex-1 space-y-2">
              <div class="bg-muted h-4 w-3/4 rounded-full" />
              <div class="bg-muted h-3 w-1/2 rounded-full" />
            </div>
          </div>
          <div class="bg-muted h-3 w-full rounded-full" />
          <div class="bg-muted h-3 w-2/3 rounded-full" />
          <div class="mt-2 flex gap-3">
            <div class="bg-muted h-10 flex-1 rounded-2xl" />
            <div class="bg-muted h-10 flex-1 rounded-2xl" />
          </div>
        </div>
      </template>

      <!-- Loaded doctor cards -->
      <template v-else>
        <div
          v-for="doc in doctors"
          :key="doc.uuid"
          class="border-border/60 hover:border-primary/30 group flex flex-col rounded-3xl border bg-white p-6 shadow-sm transition-all duration-300 hover:shadow-md"
        >
          <!-- Doctor Info Row -->
          <div class="flex items-start gap-4">
            <!-- Avatar -->
            <div class="relative shrink-0">
              <img
                v-if="getDoctorAvatar(doc)"
                :src="getDoctorAvatar(doc)"
                :alt="getDoctorName(doc)"
                class="size-16 rounded-2xl object-cover shadow-sm ring-2 ring-white"
              />
              <div
                v-else
                class="bg-primary/10 text-primary flex size-16 items-center justify-center rounded-2xl text-xl font-bold tracking-tight shadow-sm ring-2 ring-white"
              >
                {{ getDoctorInitials(doc) }}
              </div>
              <!-- Verified badge -->
              <span
                class="absolute -right-1.5 -bottom-1.5 flex size-5 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white"
                title="Verified"
              >
                <Icon
                  name="lucide:check"
                  class="size-3 text-white"
                />
              </span>
            </div>

            <!-- Name & specialization -->
            <div class="min-w-0 flex-1">
              <h3 class="text-foreground truncate text-base leading-tight font-bold">
                {{ getDoctorName(doc) }}
              </h3>
              <p class="text-primary mt-0.5 text-xs font-semibold">Board-Certified Dermatologist</p>
              <p class="text-muted-foreground mt-1 truncate text-xs">
                {{ getDoctorClinic(doc) }}
              </p>
            </div>
          </div>

          <!-- Location row -->
          <div class="mt-4 flex items-center gap-1.5">
            <Icon
              name="lucide:map-pin"
              class="text-muted-foreground/70 size-3.5 shrink-0"
            />
            <span class="text-muted-foreground truncate text-xs">
              {{ getDoctorLocation(doc) }}
            </span>
          </div>

          <!-- PRC Badge -->
          <div
            v-if="doc.prc_number"
            class="mt-2 flex items-center gap-1.5"
          >
            <Icon
              name="lucide:shield-check"
              class="text-muted-foreground/70 size-3.5 shrink-0"
            />
            <span class="text-muted-foreground text-xs">PRC License Verified</span>
          </div>

          <!-- Action buttons -->
          <div class="mt-5 flex gap-3">
            <button
              type="button"
              class="bg-primary hover:bg-primary/90 flex flex-1 items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-bold text-white transition-all"
              @click="handleBook(doc)"
            >
              <Icon
                name="lucide:calendar-plus"
                class="size-3.5"
              />
              Book Appointment
            </button>
            <button
              type="button"
              class="border-border/80 text-foreground hover:bg-muted/50 flex flex-1 items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-bold transition-all"
              @click="handleMessage(doc)"
            >
              <Icon
                name="lucide:message-circle"
                class="size-3.5"
              />
              Send Message
            </button>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
