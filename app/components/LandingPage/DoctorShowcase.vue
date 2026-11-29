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
  const guestTokenCookie = useCookie<string | null>('da_guest_token')

  const doctors = ref<any[]>([])
  const isLoading = ref(true)
  const hasError = ref(false)

  // Carousel & Scroll Animation State
  const carouselRef = ref<HTMLElement | null>(null)
  const activeDotIndex = ref(0)
  const hasMultiple = computed(() => doctors.value.length > 3)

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
    if (d.doctor_affiliation?.summary) {
      return d.doctor_affiliation.summary.replace(/^Owner:\s*/i, '')
    }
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

  const getActiveGuestToken = (): string | null => {
    if (guestTokenCookie.value) return guestTokenCookie.value
    if (import.meta.client) {
      try {
        const stored = localStorage.getItem('da_guest_scan_result')
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed?.guest_token) return parsed.guest_token
        }
      } catch (_) {}
    }
    return null
  }

  const getActiveScanUuid = (): string | null => {
    if (import.meta.client) {
      try {
        const stored = localStorage.getItem('da_guest_scan_result')
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed?.diagnosis_uuid || parsed?.uuid) return parsed.diagnosis_uuid || parsed.uuid
        }
      } catch (_) {}
    }
    return null
  }

  const handleBook = (d: any) => {
    const activeScanUuid = getActiveScanUuid()
    if (isAuthenticated.value && role.value?.toLowerCase().includes('patient')) {
      const q = activeScanUuid ? `&diagnosis_uuid=${activeScanUuid}` : ''
      navigateTo(`/Patient/Appointments?doctor=${d.uuid}&book=true${q}`)
      return
    }
    const guestToken = getActiveGuestToken()
    setDoctorIntent({
      doctorUuid: d.uuid,
      doctorName: getDoctorName(d),
      doctorAvatarUrl: getDoctorAvatar(d),
      action: 'appointment',
      guestToken,
      diagnosisUuid: activeScanUuid
    })
    const query = new URLSearchParams({
      doctor_uuid: d.uuid,
      action: 'appointment'
    })
    if (guestToken) query.set('claim_scan', guestToken)
    if (activeScanUuid) query.set('diagnosis_uuid', activeScanUuid)
    navigateTo(`/Auth/Login?${query.toString()}`)
  }

  const handleMessage = (d: any) => {
    const activeScanUuid = getActiveScanUuid()
    if (isAuthenticated.value && role.value?.toLowerCase().includes('patient')) {
      const q = activeScanUuid ? `&diagnosis_uuid=${activeScanUuid}` : ''
      navigateTo(`/Patient/Appointments?doctor=${d.uuid}&chat=true${q}`)
      return
    }
    const guestToken = getActiveGuestToken()
    setDoctorIntent({
      doctorUuid: d.uuid,
      doctorName: getDoctorName(d),
      doctorAvatarUrl: getDoctorAvatar(d),
      action: 'message',
      guestToken,
      diagnosisUuid: activeScanUuid
    })
    const query = new URLSearchParams({
      doctor_uuid: d.uuid,
      action: 'message'
    })
    if (guestToken) query.set('claim_scan', guestToken)
    if (activeScanUuid) query.set('diagnosis_uuid', activeScanUuid)
    navigateTo(`/Auth/Login?${query.toString()}`)
  }

  // Smooth Scroll Handlers
  const scrollPrev = () => {
    if (!carouselRef.value) return
    const el = carouselRef.value
    const cardWidth = (el.firstElementChild?.clientWidth ?? 350) + 24
    if (el.scrollLeft <= 10) {
      // Loop to end
      el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
    } else {
      el.scrollBy({ left: -cardWidth, behavior: 'smooth' })
    }
  }

  const scrollNext = () => {
    if (!carouselRef.value) return
    const el = carouselRef.value
    const cardWidth = (el.firstElementChild?.clientWidth ?? 350) + 24
    const maxScroll = el.scrollWidth - el.clientWidth
    if (el.scrollLeft >= maxScroll - 10) {
      // Loop to beginning
      el.scrollTo({ left: 0, behavior: 'smooth' })
    } else {
      el.scrollBy({ left: cardWidth, behavior: 'smooth' })
    }
  }

  const handleScroll = () => {
    if (!carouselRef.value) return
    const el = carouselRef.value
    const cardWidth = (el.firstElementChild?.clientWidth ?? 300) + 24
    const idx = Math.round(el.scrollLeft / cardWidth)
    activeDotIndex.value = Math.max(0, Math.min(doctors.value.length - 1, idx))
  }

  const scrollToCard = (idx: number) => {
    if (!carouselRef.value) return
    const el = carouselRef.value
    const cardWidth = (el.firstElementChild?.clientWidth ?? 300) + 24
    el.scrollTo({ left: idx * cardWidth, behavior: 'smooth' })
    activeDotIndex.value = idx
  }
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
        message.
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

    <!-- Scrollable Carousel Track -->
    <div
      v-else
      class="relative"
      :class="hasMultiple ? 'px-0 sm:px-14' : 'px-0'"
    >
      <!-- Left Navigation Arrow (desktop/tablet when > 3 doctors) -->
      <button
        v-if="hasMultiple"
        type="button"
        aria-label="Scroll left"
        class="border-border/80 text-foreground hover:bg-muted/70 hover:border-primary/40 absolute top-1/2 left-0 z-20 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border bg-card shadow-sm transition-all hover:scale-105 active:scale-95 sm:left-1 sm:flex"
        @click="scrollPrev"
      >
        <Icon
          name="lucide:chevron-left"
          class="size-5"
        />
      </button>

      <!-- Right Navigation Arrow (desktop/tablet when > 3 doctors) -->
      <button
        v-if="hasMultiple"
        type="button"
        aria-label="Scroll right"
        class="border-border/80 text-foreground hover:bg-muted/70 hover:border-primary/40 absolute top-1/2 right-0 z-20 hidden size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border bg-card shadow-sm transition-all hover:scale-105 active:scale-95 sm:right-1 sm:flex"
        @click="scrollNext"
      >
        <Icon
          name="lucide:chevron-right"
          class="size-5"
        />
      </button>

      <!-- Horizontal Scrollable Track with Scroll Snap -->
      <div
        ref="carouselRef"
        class="scrollbar-none flex gap-6 px-1 py-2"
        :class="hasMultiple ? 'snap-x snap-mandatory overflow-x-auto scroll-smooth' : 'flex-wrap'"
        @scroll.passive="handleScroll"
      >
        <!-- Skeleton cards -->
        <template v-if="isLoading">
          <div
            v-for="i in 3"
            :key="`sk-${i}`"
            class="border-border/80 flex w-full shrink-0 animate-pulse snap-center flex-col justify-between rounded-2xl border bg-card p-5 sm:p-6 shadow-xs sm:w-[360px] lg:w-[calc(33.333%-16px)]"
          >
            <div>
              <div class="flex items-start gap-4">
                <div class="bg-muted size-16 shrink-0 rounded-2xl" />
                <div class="flex-1 space-y-2">
                  <div class="bg-muted h-5 w-3/4 rounded-md" />
                  <div class="bg-muted h-4 w-1/2 rounded-md" />
                  <div class="bg-muted h-3 w-2/3 rounded-md" />
                </div>
              </div>
              <div class="mt-4 pt-3.5 border-t border-border/60 grid grid-cols-2 gap-2">
                <div class="bg-muted h-3.5 rounded-md" />
                <div class="bg-muted h-3.5 rounded-md" />
              </div>
            </div>
            <div class="mt-5 grid grid-cols-2 gap-3">
              <div class="bg-muted h-10 rounded-xl" />
              <div class="bg-muted h-10 rounded-xl" />
            </div>
          </div>
        </template>

        <!-- Loaded doctor cards -->
        <template v-else>
          <div
            v-for="doc in doctors"
            :key="doc.uuid"
            class="border-border/80 hover:border-primary/40 group flex flex-col justify-between rounded-2xl border bg-card p-5 sm:p-6 shadow-xs transition-all duration-200 hover:shadow-md"
            :class="[
              doctors.length === 1
                ? 'w-full max-w-lg'
                : 'w-full sm:w-[360px] lg:w-[calc(33.333%-16px)] shrink-0 snap-center sm:snap-start'
            ]"
          >
            <div>
              <!-- Doctor Info Row -->
              <div class="flex items-start gap-4">
                <!-- Avatar -->
                <div class="relative shrink-0">
                  <img
                    v-if="getDoctorAvatar(doc)"
                    :src="getDoctorAvatar(doc)"
                    :alt="getDoctorName(doc)"
                    class="size-16 rounded-2xl object-cover shadow-xs ring-2 ring-card"
                  />
                  <div
                    v-else
                    class="bg-primary/10 text-primary flex size-16 items-center justify-center rounded-2xl text-xl font-bold tracking-tight shadow-xs ring-2 ring-card"
                  >
                    {{ getDoctorInitials(doc) }}
                  </div>
                  <!-- Verified badge -->
                  <span
                    class="ring-card absolute -right-1 -bottom-1 flex size-5.5 items-center justify-center rounded-full bg-emerald-500 ring-2 text-white shadow-xs"
                    title="Verified Specialist"
                  >
                    <Icon
                      name="lucide:check"
                      class="size-3 text-white stroke-[3]"
                    />
                  </span>
                </div>

                <!-- Name & specialization -->
                <div class="min-w-0 flex-1">
                  <h3
                    class="text-foreground truncate text-base sm:text-lg font-bold tracking-tight leading-tight"
                    :title="getDoctorName(doc)"
                  >
                    {{ getDoctorName(doc) }}
                  </h3>
                  <div class="mt-1 inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                    <Icon
                      name="lucide:stethoscope"
                      class="size-3 shrink-0"
                    />
                    <span>Board-Certified Dermatologist</span>
                  </div>
                  <p
                    class="text-muted-foreground mt-1.5 truncate text-xs flex items-center gap-1.5"
                    :title="getDoctorClinic(doc)"
                  >
                    <Icon
                      name="lucide:building-2"
                      class="size-3.5 shrink-0 text-muted-foreground/60"
                    />
                    <span class="truncate">{{ getDoctorClinic(doc) }}</span>
                  </p>
                </div>
              </div>

              <!-- Meta details: Location & License Credentials -->
              <div class="mt-4 pt-3.5 border-t border-border/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <!-- Location row -->
                <div class="text-muted-foreground flex items-center gap-1.5 truncate min-w-0">
                  <Icon
                    name="lucide:map-pin"
                    class="text-muted-foreground/70 size-3.5 shrink-0"
                  />
                  <span class="truncate">
                    {{ getDoctorLocation(doc) }}
                  </span>
                </div>

                <!-- PRC Badge -->
                <div
                  v-if="doc.prc_number"
                  class="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 shrink-0"
                >
                  <Icon
                    name="lucide:shield-check"
                    class="size-3.5 shrink-0"
                  />
                  <span class="font-medium">PRC License Verified</span>
                </div>
              </div>
            </div>

            <!-- Action buttons: Equal 50/50 Grid, zero overflow, fully accessible -->
            <div class="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                class="bg-primary hover:bg-primary/90 text-primary-foreground min-w-0 flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold shadow-xs transition-all active:scale-[0.98]"
                @click="handleBook(doc)"
              >
                <Icon
                  name="lucide:calendar-plus"
                  class="size-4 shrink-0"
                />
                <span class="truncate">Book Appointment</span>
              </button>
              <button
                type="button"
                class="border-input hover:bg-muted text-foreground min-w-0 flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border bg-background px-3 text-xs font-semibold shadow-xs transition-all active:scale-[0.98]"
                :title="`Send message to ${getDoctorName(doc)}`"
                @click="handleMessage(doc)"
              >
                <Icon
                  name="lucide:message-circle"
                  class="size-4 shrink-0"
                />
                <span class="truncate">Send Message</span>
              </button>
            </div>
          </div>
        </template>
      </div>

      <!-- Mobile Pagination Dots -->
      <div
        v-if="!isLoading && doctors.length > 1"
        class="mt-6 flex items-center justify-center gap-2 sm:hidden"
      >
        <button
          v-for="(_, idx) in doctors"
          :key="`dot-${idx}`"
          type="button"
          :aria-label="`Go to doctor ${idx + 1}`"
          class="h-2 cursor-pointer rounded-full transition-all duration-300"
          :class="
            activeDotIndex === idx
              ? 'bg-primary w-6'
              : 'bg-muted-foreground/30 hover:bg-muted-foreground/50 w-2'
          "
          @click="scrollToCard(idx)"
        />
      </div>
    </div>
  </section>
</template>
