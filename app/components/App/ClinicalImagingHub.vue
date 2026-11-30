<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useStorage } from '~/composables/useStorage'

  interface Props {
    intakeScan?: any | null
    homeScan?: any | null
    fallbackLabel?: string
    patientName?: string
    role: 'doctor' | 'secretary'
    hasScanException?: boolean
    scanExceptionReason?: string | null
    enableStickyDock?: boolean
  }

  const props = withDefaults(defineProps<Props>(), {
    intakeScan: null,
    homeScan: null,
    fallbackLabel: '',
    patientName: '',
    hasScanException: false,
    scanExceptionReason: null,
    enableStickyDock: false
  })

  const emit = defineEmits<{
    (e: 'inspect', tab: 'intake' | 'home'): void
    (e: 'capture'): void
    (e: 'openException'): void
  }>()

  const { getStorageUrl } = useStorage()

  const hubRef = ref<HTMLElement | null>(null)
  const isHubOutOfView = ref(false)
  let observer: IntersectionObserver | null = null

  const hasIntake = computed(() => !!props.intakeScan)
  const hasHome = computed(() => !!props.homeScan)
  const hasBoth = computed(() => hasIntake.value && hasHome.value)
  const hasAnyImage = computed(() => !!(props.intakeScan?.image_path || props.homeScan?.image_path))

  const formatConfidence = (raw: any): number | null => {
    if (raw === null || raw === undefined || raw === '') return null
    const num = Number(raw)
    if (isNaN(num)) return null
    return Math.round(num <= 1 ? num * 100 : num)
  }

  const formatDateTime = (raw?: string): string => {
    if (!raw) return ''
    const d = new Date(raw)
    if (isNaN(d.getTime())) return ''
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  }

  const intakeCapturerLabel = computed(() => {
    const user = props.intakeScan?.user
    if (!user) return 'In-Clinic Intake'
    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim()
    const roleSlug = user.role?.slug
    if (roleSlug === 'secretary') {
      return fullName ? `Intake by ${fullName} (Secretary)` : 'Secretary Intake'
    }
    return fullName ? `Captured by Dr. ${fullName.replace(/^Dr\.\s+/i, '')}` : 'In-Clinic Scan'
  })

  const showStickyDock = computed(
    () => props.enableStickyDock && hasAnyImage.value && isHubOutOfView.value
  )

  onMounted(() => {
    if (!props.enableStickyDock || typeof IntersectionObserver === 'undefined') return
    observer = new IntersectionObserver(
      entries => {
        const entry = entries[0]
        if (entry) {
          isHubOutOfView.value = !entry.isIntersecting
        }
      },
      { threshold: 0.1 }
    )
    if (hubRef.value) {
      observer.observe(hubRef.value)
    }
  })

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })
</script>

<template>
  <div
    ref="hubRef"
    class="space-y-3"
  >
    <!-- Dual-Scan or Single-Scan Grid (Never overwrites Patient Home Scan) -->
    <div
      v-if="hasIntake || hasHome"
      class="grid gap-4"
      :class="hasBoth ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'"
    >
      <!-- Card 1: In-Clinic / Secretary Intake Scan -->
      <div
        v-if="hasIntake"
        class="relative overflow-hidden rounded-3xl border border-emerald-200/80 bg-linear-to-br from-emerald-50/75 via-white to-teal-50/35 p-5 shadow-xs transition-all sm:p-6"
      >
        <div class="flex items-start gap-4">
          <button
            v-if="intakeScan?.image_path"
            type="button"
            class="group relative h-24 w-24 shrink-0 cursor-pointer overflow-hidden rounded-2xl border-2 border-emerald-200 bg-slate-900 shadow-xs transition-all hover:border-emerald-400 hover:shadow-md sm:h-28 sm:w-28"
            title="Click to inspect full clinical photo"
            @click="emit('inspect', 'intake')"
          >
            <img
              :src="getStorageUrl(intakeScan.image_path)"
              alt="In-clinic lesion intake scan"
              class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            <span
              class="absolute inset-0 flex items-center justify-center bg-slate-950/0 transition-colors group-hover:bg-slate-950/35"
            >
              <span
                class="flex h-8 w-8 scale-90 items-center justify-center rounded-full bg-white/90 text-slate-900 opacity-0 shadow-sm transition-all group-hover:scale-100 group-hover:opacity-100"
              >
                <Icon
                  name="lucide:zoom-in"
                  class="text-base"
                />
              </span>
            </span>
          </button>
          <div
            v-else
            class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-100/80 text-emerald-700"
          >
            <Icon
              name="lucide:check-circle-2"
              class="text-2xl"
            />
          </div>

          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-700 uppercase"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                In-Clinic Intake Scan
              </span>
              <span
                v-if="formatConfidence(intakeScan?.confidence) !== null"
                class="rounded-full bg-emerald-100/90 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800"
              >
                {{ formatConfidence(intakeScan?.confidence) }}% AI
              </span>
            </div>

            <div>
              <h3 class="text-sm font-bold tracking-tight text-gray-900 sm:text-base">
                {{ intakeScan?.label || fallbackLabel || 'Clinical Lesion Scan' }}
              </h3>
              <p class="mt-0.5 text-xs text-gray-500">
                {{ intakeCapturerLabel }}
                <span v-if="formatDateTime(intakeScan?.created_at)">
                  • {{ formatDateTime(intakeScan?.created_at) }}
                </span>
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2 pt-1">
              <button
                v-if="intakeScan?.image_path"
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 active:scale-95"
                @click="emit('inspect', 'intake')"
              >
                <Icon
                  name="lucide:scan-eye"
                  class="text-sm"
                />
                <span>Inspect Full Image</span>
              </button>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200/90 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-2xs transition hover:bg-emerald-50 active:scale-95"
                @click="emit('capture')"
              >
                <Icon
                  name="lucide:camera"
                  class="text-sm text-emerald-600"
                />
                <span>{{ role === 'secretary' ? 'Retake Scan' : 'Add / Retake' }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Card 2: Patient Pre-Consultation Home Scan (Preserved Separately) -->
      <div
        v-if="hasHome"
        class="relative overflow-hidden rounded-3xl border border-indigo-200/80 bg-linear-to-br from-indigo-50/75 via-white to-blue-50/35 p-5 shadow-xs transition-all sm:p-6"
      >
        <div class="flex items-start gap-4">
          <button
            v-if="homeScan?.image_path"
            type="button"
            class="group relative h-24 w-24 shrink-0 cursor-pointer overflow-hidden rounded-2xl border-2 border-indigo-200 bg-slate-900 shadow-xs transition-all hover:border-indigo-400 hover:shadow-md sm:h-28 sm:w-28"
            title="Click to inspect patient home photo"
            @click="emit('inspect', 'home')"
          >
            <img
              :src="getStorageUrl(homeScan.image_path)"
              alt="Patient pre-consultation home scan"
              class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            <span
              class="absolute inset-0 flex items-center justify-center bg-slate-950/0 transition-colors group-hover:bg-slate-950/35"
            >
              <span
                class="flex h-8 w-8 scale-90 items-center justify-center rounded-full bg-white/90 text-slate-900 opacity-0 shadow-sm transition-all group-hover:scale-100 group-hover:opacity-100"
              >
                <Icon
                  name="lucide:zoom-in"
                  class="text-base"
                />
              </span>
            </span>
          </button>
          <div
            v-else
            class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-indigo-200 bg-indigo-100/80 text-indigo-700"
          >
            <Icon
              name="lucide:smartphone"
              class="text-2xl"
            />
          </div>

          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-indigo-700 uppercase"
              >
                <Icon
                  name="lucide:smartphone"
                  class="text-xs"
                />
                Patient Home Scan
              </span>
              <span
                v-if="formatConfidence(homeScan?.confidence) !== null"
                class="rounded-full bg-indigo-100/90 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-800"
              >
                {{ formatConfidence(homeScan?.confidence) }}% AI
              </span>
            </div>

            <div>
              <h3 class="text-sm font-bold tracking-tight text-gray-900 sm:text-base">
                {{ homeScan?.label || fallbackLabel || 'Patient Self-Scan' }}
              </h3>
              <p class="mt-0.5 text-xs text-gray-500">
                Sent by patient prior to visit
                <span v-if="formatDateTime(homeScan?.created_at)">
                  • {{ formatDateTime(homeScan?.created_at) }}
                </span>
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2 pt-1">
              <button
                v-if="homeScan?.image_path"
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-1.5 text-xs font-bold text-indigo-700 shadow-2xs transition hover:bg-indigo-50 active:scale-95"
                @click="emit('inspect', 'home')"
              >
                <Icon
                  name="lucide:scan-eye"
                  class="text-sm"
                />
                <span>Inspect Home Photo</span>
              </button>
              <button
                v-if="!hasIntake"
                type="button"
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-indigo-700 active:scale-95"
                @click="emit('capture')"
              >
                <Icon
                  name="lucide:camera"
                  class="text-sm"
                />
                <span>{{
                  role === 'secretary' ? 'Capture Intake Scan' : 'Capture In-Clinic Scan'
                }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Case C: Clinical Exception Documented (No Scan) -->
    <div
      v-else-if="hasScanException"
      class="relative overflow-hidden rounded-3xl border border-amber-200/80 bg-linear-to-br from-amber-50/70 via-white to-orange-50/30 p-5 shadow-xs sm:p-6"
    >
      <div class="flex items-start gap-4">
        <div
          class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-200/80 bg-amber-100/80 text-amber-700"
        >
          <Icon
            name="lucide:shield-alert"
            class="text-2xl"
          />
        </div>
        <div class="min-w-0 flex-1 space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-bold tracking-tight text-gray-900 sm:text-base">
              Clinical Imaging Exception Documented
            </h3>
            <span
              class="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-800 uppercase"
            >
              No Scan Needed
            </span>
          </div>
          <p class="text-xs leading-relaxed text-gray-600">
            {{ scanExceptionReason || 'Clinical imaging was waived for this consultation.' }}
          </p>
          <div class="pt-1">
            <button
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-200 bg-white px-3.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-50 active:scale-95"
              @click="emit('capture')"
            >
              <Icon
                name="lucide:camera"
                class="text-sm"
              />
              <span>Capture Scan Anyway</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Case D: No Scan Attached Yet (Optional) -->
    <div
      v-else
      class="relative overflow-hidden rounded-3xl border border-gray-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3.5">
          <div
            class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-indigo-100 bg-indigo-50 text-indigo-600"
          >
            <Icon
              name="lucide:camera"
              class="text-2xl"
            />
          </div>
          <div class="space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-bold text-gray-900 sm:text-base">
                {{
                  role === 'secretary'
                    ? 'No Intake Scan Captured Yet'
                    : 'Optional In-Clinic Lesion Scan'
                }}
              </h3>
              <span
                class="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-gray-600 uppercase"
              >
                Optional
              </span>
            </div>
            <p class="text-xs leading-relaxed text-gray-500">
              {{
                role === 'secretary'
                  ? 'Capture a pre-consultation lesion photo so the doctor can inspect it alongside clinical notes.'
                  : 'Proceed directly to clinical notes, or capture an in-clinic AI-assisted lesion photo anytime.'
              }}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 active:scale-95"
            @click="emit('capture')"
          >
            <Icon
              name="lucide:camera"
              class="text-sm"
            />
            <span>{{
              role === 'secretary' ? 'Capture Intake Scan' : 'Capture In-Clinic Scan'
            }}</span>
          </button>
          <button
            v-if="role === 'doctor'"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 transition hover:bg-gray-50 active:scale-95"
            @click="emit('openException')"
          >
            <Icon
              name="lucide:file-warning"
              class="text-sm text-gray-500"
            />
            <span>Document Exception</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Sticky Quick-View Dock (Appears when Doctor scrolls down into Clinical Note Form) -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="translate-y-4 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="translate-y-0 opacity-100"
        leave-to-class="translate-y-4 opacity-0"
      >
        <div
          v-if="showStickyDock"
          class="fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 p-2 pr-3.5 shadow-xl ring-1 ring-black/5 backdrop-blur-md"
        >
          <button
            v-if="intakeScan?.image_path"
            type="button"
            class="group flex cursor-pointer items-center gap-2.5 rounded-xl p-1 pr-2.5 transition hover:bg-emerald-50"
            title="Inspect In-Clinic Intake Scan"
            @click="emit('inspect', 'intake')"
          >
            <div
              class="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border-2 border-emerald-300"
            >
              <img
                :src="getStorageUrl(intakeScan.image_path)"
                alt="Intake scan quick view"
                class="h-full w-full object-cover"
              />
            </div>
            <div class="text-left">
              <p class="text-[10px] font-bold tracking-wide text-emerald-700 uppercase">
                Intake Scan
              </p>
              <p class="max-w-[130px] truncate text-xs font-bold text-gray-900">
                {{ intakeScan.label || 'View Photo' }}
              </p>
            </div>
          </button>

          <div
            v-if="hasBoth"
            class="h-8 w-px bg-gray-200"
          ></div>

          <button
            v-if="homeScan?.image_path"
            type="button"
            class="group flex cursor-pointer items-center gap-2 rounded-xl p-1 pr-2 transition hover:bg-indigo-50"
            title="Inspect Patient Home Scan"
            @click="emit('inspect', 'home')"
          >
            <div
              class="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border-2 border-indigo-300"
            >
              <img
                :src="getStorageUrl(homeScan.image_path)"
                alt="Patient home scan quick view"
                class="h-full w-full object-cover"
              />
            </div>
            <div class="text-left">
              <p class="text-[10px] font-bold tracking-wide text-indigo-700 uppercase">Home Scan</p>
              <p class="max-w-[110px] truncate text-xs font-bold text-gray-900">
                {{ homeScan.label || 'View Photo' }}
              </p>
            </div>
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
