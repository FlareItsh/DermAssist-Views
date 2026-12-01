<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useStorage } from '~/composables/useStorage'

  interface Props {
    isOpen: boolean
    intakeScan?: any | null
    homeScan?: any | null
    initialTab?: 'intake' | 'home'
    patientName?: string
    canRetake?: boolean
  }

  const props = withDefaults(defineProps<Props>(), {
    intakeScan: null,
    homeScan: null,
    initialTab: 'intake',
    patientName: '',
    canRetake: true
  })

  const emit = defineEmits<{
    (e: 'close'): void
    (e: 'retake'): void
  }>()

  const { getStorageUrl } = useStorage()

  const activeTab = ref<'intake' | 'home'>('intake')
  const zoom = ref(1)
  const pan = ref({ x: 0, y: 0 })
  const isDragging = ref(false)
  const dragStart = ref({ x: 0, y: 0 })

  const hasIntake = computed(() => !!props.intakeScan?.image_path)
  const hasHome = computed(() => !!props.homeScan?.image_path)
  const hasBoth = computed(() => hasIntake.value && hasHome.value)

  const activeScan = computed(() => {
    if (activeTab.value === 'intake' && hasIntake.value) return props.intakeScan
    if (activeTab.value === 'home' && hasHome.value) return props.homeScan
    return props.intakeScan || props.homeScan || null
  })

  const activeImageUrl = computed(() => {
    if (!activeScan.value?.image_path) return ''
    return getStorageUrl(activeScan.value.image_path)
  })

  const provenance = computed(() => {
    const scan = activeScan.value
    if (!scan) {
      return {
        badge: 'Clinical Scan',
        tone: 'slate',
        capturer: ''
      }
    }

    const user = scan.user
    const fullName = user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : ''
    const roleSlug = user?.role?.slug || ''

    if (activeTab.value === 'home' || scan.scan_type === 'home') {
      return {
        badge: 'Patient Home Scan',
        tone: 'indigo',
        capturer: fullName ? `Sent by ${fullName}` : 'Patient pre-consultation photo'
      }
    }

    if (roleSlug === 'secretary') {
      return {
        badge: 'Secretary Intake Scan',
        tone: 'emerald',
        capturer: fullName ? `Captured by ${fullName} (Secretary)` : 'Captured at reception intake'
      }
    }

    return {
      badge: 'In-Clinic Scan',
      tone: 'teal',
      capturer: fullName
        ? `Captured by Dr. ${fullName.replace(/^Dr\.\s+/i, '')}`
        : 'Captured in clinic'
    }
  })

  const formattedTimestamp = computed(() => {
    const raw = activeScan.value?.created_at
    if (!raw) return ''
    const d = new Date(raw)
    if (isNaN(d.getTime())) return ''
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  })

  const confidencePercent = computed(() => {
    const raw = activeScan.value?.confidence
    if (raw === null || raw === undefined || raw === '') return null
    const num = Number(raw)
    if (isNaN(num)) return null
    return Math.round(num <= 1 ? num * 100 : num)
  })

  const resetView = () => {
    zoom.value = 1
    pan.value = { x: 0, y: 0 }
  }

  const syncInitialTab = () => {
    if (props.initialTab === 'home' && hasHome.value) {
      activeTab.value = 'home'
    } else if (hasIntake.value) {
      activeTab.value = 'intake'
    } else if (hasHome.value) {
      activeTab.value = 'home'
    }
    resetView()
  }

  watch(
    () => [props.isOpen, props.initialTab, props.intakeScan, props.homeScan],
    ([open]) => {
      if (open) syncInitialTab()
    },
    { immediate: true }
  )

  watch(activeTab, () => {
    resetView()
  })

  const zoomSteps = [1, 1.5, 2, 3]

  const zoomIn = () => {
    const next = zoomSteps.find(s => s > zoom.value)
    if (next) zoom.value = next
  }

  const zoomOut = () => {
    const prev = [...zoomSteps].reverse().find(s => s < zoom.value)
    if (prev) {
      zoom.value = prev
      if (prev === 1) pan.value = { x: 0, y: 0 }
    }
  }

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.deltaY < 0) {
      zoom.value = Math.min(3, +(zoom.value + 0.25).toFixed(2))
    } else {
      zoom.value = Math.max(1, +(zoom.value - 0.25).toFixed(2))
      if (zoom.value === 1) pan.value = { x: 0, y: 0 }
    }
  }

  const handlePointerDown = (e: PointerEvent) => {
    if (zoom.value <= 1) return
    isDragging.value = true
    dragStart.value = { x: e.clientX - pan.value.x, y: e.clientY - pan.value.y }
    ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent) => {
    if (!isDragging.value) return
    pan.value = {
      x: e.clientX - dragStart.value.x,
      y: e.clientY - dragStart.value.y
    }
  }

  const handlePointerUp = () => {
    isDragging.value = false
  }

  const toggleDoubleClickZoom = () => {
    zoom.value = zoom.value > 1 ? 1 : 2
    if (zoom.value === 1) pan.value = { x: 0, y: 0 }
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!props.isOpen) return
    if (e.key === 'Escape') emit('close')
    if (e.key === '+' || e.key === '=') zoomIn()
    if (e.key === '-') zoomOut()
    if (e.key === '0') resetView()
  }

  onMounted(() => {
    window.addEventListener('keydown', handleKeyDown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeyDown)
  })
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="isOpen && activeScan"
        class="fixed inset-0 z-[160] flex flex-col bg-slate-950/92 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-label="Clinical Scan Viewer"
        @click.self="emit('close')"
      >
        <!-- Top Header Bar -->
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-slate-950/70 px-4 py-3 sm:px-6"
        >
          <div class="flex min-w-0 items-center gap-3">
            <div
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white"
            >
              <Icon
                name="lucide:scan-eye"
                class="text-lg"
              />
            </div>
            <div class="min-w-0">
              <p class="truncate text-sm font-bold text-white">
                {{ patientName || 'Clinical Lesion Inspection' }}
              </p>
              <p class="truncate text-[11px] text-slate-400">
                {{ provenance.capturer }}
                <span v-if="formattedTimestamp"> • {{ formattedTimestamp }}</span>
              </p>
            </div>
          </div>

          <!-- Dual-Scan Switcher (Only when BOTH Intake & Patient Home scans exist) -->
          <div
            v-if="hasBoth"
            class="flex items-center rounded-xl border border-white/15 bg-white/5 p-1"
          >
            <button
              type="button"
              class="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all"
              :class="
                activeTab === 'intake'
                  ? 'bg-emerald-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              "
              @click="activeTab = 'intake'"
            >
              <Icon
                name="lucide:camera"
                class="text-xs"
              />
              <span>In-Clinic Intake</span>
            </button>
            <button
              type="button"
              class="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all"
              :class="
                activeTab === 'home'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              "
              @click="activeTab = 'home'"
            >
              <Icon
                name="lucide:smartphone"
                class="text-xs"
              />
              <span>Patient Home Scan</span>
            </button>
          </div>

          <!-- Zoom Controls + Close -->
          <div class="flex items-center gap-1.5">
            <div class="flex items-center rounded-xl border border-white/15 bg-white/5 p-1">
              <button
                type="button"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                :disabled="zoom <= 1"
                title="Zoom Out (-)"
                aria-label="Zoom out"
                @click="zoomOut"
              >
                <Icon
                  name="lucide:zoom-out"
                  class="text-sm"
                />
              </button>
              <span class="w-11 text-center font-mono text-xs font-bold text-white">
                {{ Math.round(zoom * 100) }}%
              </span>
              <button
                type="button"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                :disabled="zoom >= 3"
                title="Zoom In (+)"
                aria-label="Zoom in"
                @click="zoomIn"
              >
                <Icon
                  name="lucide:zoom-in"
                  class="text-sm"
                />
              </button>
              <button
                v-if="zoom > 1"
                type="button"
                class="ml-0.5 flex h-7 cursor-pointer items-center justify-center rounded-lg px-2 text-[11px] font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
                title="Reset zoom (0)"
                @click="resetView"
              >
                Reset
              </button>
            </div>

            <button
              type="button"
              class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
              title="Close (Esc)"
              aria-label="Close scan viewer"
              @click="emit('close')"
            >
              <Icon
                name="lucide:x"
                class="text-lg"
              />
            </button>
          </div>
        </div>

        <!-- Interactive Image Stage -->
        <div
          class="relative flex flex-1 items-center justify-center overflow-hidden p-4 select-none sm:p-8"
          :class="zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'"
          @wheel="handleWheel"
          @pointerdown="handlePointerDown"
          @pointermove="handlePointerMove"
          @pointerup="handlePointerUp"
          @pointercancel="handlePointerUp"
          @dblclick="toggleDoubleClickZoom"
        >
          <img
            v-if="activeImageUrl"
            :src="activeImageUrl"
            :alt="`${provenance.badge} - ${activeScan.label || 'Lesion Photo'}`"
            draggable="false"
            class="max-h-full max-w-full rounded-2xl object-contain shadow-2xl transition-transform duration-150 ease-out"
            :style="{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`
            }"
          />
          <div
            v-else
            class="flex flex-col items-center gap-2 text-slate-400"
          >
            <Icon
              name="lucide:image-off"
              class="text-4xl"
            />
            <span class="text-sm font-medium">No image available for this scan</span>
          </div>

          <div
            v-if="zoom === 1"
            class="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium text-slate-300 backdrop-blur-xs"
          >
            Scroll or double-click to zoom • Drag to pan when zoomed
          </div>
        </div>

        <!-- Bottom Clinical Metadata Strip -->
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-slate-950/85 px-4 py-3.5 sm:px-6"
        >
          <div class="flex flex-wrap items-center gap-2.5">
            <!-- Provenance Badge -->
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase"
              :class="{
                'border-emerald-400/30 bg-emerald-500/15 text-emerald-300':
                  provenance.tone === 'emerald',
                'border-teal-400/30 bg-teal-500/15 text-teal-300': provenance.tone === 'teal',
                'border-indigo-400/30 bg-indigo-500/15 text-indigo-300':
                  provenance.tone === 'indigo',
                'border-white/20 bg-white/10 text-slate-200': provenance.tone === 'slate'
              }"
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                :class="{
                  'bg-emerald-400': provenance.tone === 'emerald',
                  'bg-teal-400': provenance.tone === 'teal',
                  'bg-indigo-400': provenance.tone === 'indigo',
                  'bg-slate-400': provenance.tone === 'slate'
                }"
              ></span>
              {{ provenance.badge }}
            </span>

            <!-- AI Finding -->
            <div class="flex items-center gap-2 text-sm text-white">
              <span class="text-slate-400">AI Finding:</span>
              <strong class="font-bold">
                {{
                  activeScan.is_technical_failure
                    ? 'Technical Failure'
                    : activeScan.is_out_of_scope
                      ? `Out of Scope${activeScan.out_of_scope_category ? ` (${activeScan.out_of_scope_category})` : ''}`
                      : activeScan.label || 'Pending Analysis'
                }}
              </strong>
              <span
                v-if="confidencePercent !== null && !activeScan.is_technical_failure"
                class="rounded-full bg-white/12 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300"
              >
                {{ confidencePercent }}% AI
              </span>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              v-if="canRetake"
              type="button"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/20 active:scale-95"
              @click="emit('retake')"
            >
              <Icon
                name="lucide:camera"
                class="text-sm"
              />
              <span>{{ hasIntake ? 'Retake Intake Scan' : 'Capture Intake Scan' }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
