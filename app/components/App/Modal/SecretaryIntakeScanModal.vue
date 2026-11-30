<script setup lang="ts">
  import { ref, computed, watch, onUnmounted } from 'vue'
  import { diagnosisService } from '~/api/diagnosis/DiagnosisService'
  import { toast } from 'vue-sonner'
  import {
    acquireOptimizedMediaStream,
    captureHighQualityPhoto,
    compressImage
  } from '~/composables/useCameraQuality'

  interface AppointmentTarget {
    id?: string | number
    uuid?: string
    patient_uuid?: string
    patient_name?: string
    doctor_name?: string
    date?: string
    time?: string
    info?: string
    patient?: {
      uuid?: string
      first_name?: string
      last_name?: string
    }
  }

  const props = defineProps<{
    modelValue: boolean
    appointment: AppointmentTarget | null
  }>()

  const emit = defineEmits<{
    (e: 'update:modelValue', val: boolean): void
    (e: 'scan-attached', diagnosis: any): void
  }>()

  const videoRef = ref<HTMLVideoElement | null>(null)
  const fileInputRef = ref<HTMLInputElement | null>(null)
  let activeStream: MediaStream | null = null

  const isCameraActive = ref(false)
  const isAnalyzing = ref(false)
  const isCaptured = ref(false)
  const capturedImagePreview = ref<string | null>(null)
  const capturedFile = ref<File | null>(null)
  const diagnosisResult = ref<any | null>(null)
  const cameraError = ref<string | null>(null)
  const activeMode = ref<'camera' | 'upload'>('camera')
  const availableDevices = ref<MediaDeviceInfo[]>([])
  const selectedDeviceId = ref<string>('')

  const patientDisplayName = computed(() => {
    if (!props.appointment) return 'Patient'
    if (props.appointment.patient_name) return props.appointment.patient_name
    if (props.appointment.patient) {
      return (
        `${props.appointment.patient.first_name || ''} ${props.appointment.patient.last_name || ''}`.trim() ||
        'Patient'
      )
    }
    return 'Patient'
  })

  const stopCamera = () => {
    if (activeStream) {
      activeStream.getTracks().forEach(track => track.stop())
      activeStream = null
    }
    isCameraActive.value = false
  }

  const startCamera = async () => {
    stopCamera()
    cameraError.value = null
    try {
      const stream = await acquireOptimizedMediaStream({
        deviceId: selectedDeviceId.value || undefined,
        facingMode: 'environment',
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      })
      activeStream = stream
      isCameraActive.value = true

      if (videoRef.value) {
        videoRef.value.srcObject = stream
        await videoRef.value.play().catch(() => {})
      }

      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices()
        availableDevices.value = devices.filter(d => d.kind === 'videoinput')
      }
    } catch (err: any) {
      console.warn('Camera stream error:', err)
      cameraError.value = 'Camera access blocked or unavailable. You can upload an image directly.'
      activeMode.value = 'upload'
    }
  }

  const handleDeviceChange = async (event: Event) => {
    const target = event.target as HTMLSelectElement
    selectedDeviceId.value = target.value
    await startCamera()
  }

  const capturePhoto = async () => {
    if (!videoRef.value || !activeStream) return

    try {
      const result = await captureHighQualityPhoto(videoRef.value, activeStream, {
        maxSide: 1600,
        quality: 0.92
      })

      capturedFile.value = result.file
      capturedImagePreview.value = result.dataUrl
      isCaptured.value = true
      stopCamera()
    } catch (err: any) {
      toast.error('Failed to capture photo from video feed.')
    }
  }

  const handleFileUpload = async (event: Event) => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) return

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (JPEG, PNG, WEBP).')
      return
    }

    try {
      const compressed = await compressImage(file, 1600, 0.92)
      capturedFile.value = compressed
      capturedImagePreview.value = URL.createObjectURL(compressed)
      isCaptured.value = true
      stopCamera()
    } catch (err: any) {
      capturedFile.value = file
      capturedImagePreview.value = URL.createObjectURL(file)
      isCaptured.value = true
      stopCamera()
    }
  }

  const resetCapture = () => {
    isCaptured.value = false
    capturedImagePreview.value = null
    capturedFile.value = null
    diagnosisResult.value = null
    if (activeMode.value === 'camera') {
      startCamera()
    }
  }

  const submitIntakeScan = async () => {
    if (!capturedFile.value || !props.appointment) {
      toast.error('Please capture or select an image first.')
      return
    }

    const apptUuid = props.appointment.uuid
    const patientUuid = props.appointment.patient_uuid || props.appointment.patient?.uuid

    if (!apptUuid) {
      toast.error('Missing appointment reference.')
      return
    }

    isAnalyzing.value = true
    try {
      const formData = new FormData()
      formData.append('image', capturedFile.value)
      formData.append('appointment_uuid', apptUuid)
      if (patientUuid) {
        formData.append('patient_uuid', patientUuid)
      }
      formData.append('scan_type', 'in_clinic')

      const response: any = await diagnosisService.create(formData)
      diagnosisResult.value = response

      toast.success('Intake scan attached successfully! Ready for consultation.')
      emit('scan-attached', response)
    } catch (err: any) {
      toast.error(err?.data?.message || err?.message || 'Failed to process AI intake scan.')
    } finally {
      isAnalyzing.value = false
    }
  }

  const handleClose = () => {
    stopCamera()
    resetCapture()
    emit('update:modelValue', false)
  }

  watch(
    () => props.modelValue,
    newVal => {
      if (newVal) {
        resetCapture()
        activeMode.value = 'camera'
        startCamera()
      } else {
        stopCamera()
      }
    }
  )

  watch(activeMode, newMode => {
    if (newMode === 'camera' && !isCaptured.value && props.modelValue) {
      startCamera()
    } else {
      stopCamera()
    }
  })

  onUnmounted(() => {
    stopCamera()
  })
</script>

<template>
  <AppModal
    :model-value="modelValue"
    size="2xl"
    :hide-close-button="isAnalyzing"
    @update:model-value="emit('update:modelValue', $event)"
    @close="handleClose"
  >
    <div class="space-y-5 p-2 sm:p-4">
      <!-- Modal Header -->
      <div class="flex items-start justify-between border-b border-gray-100 pb-4">
        <div class="flex items-center gap-3">
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-2xs"
          >
            <Icon
              name="lucide:camera"
              class="text-2xl"
            />
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h2 class="text-lg font-bold text-gray-900 sm:text-xl">Clinical Intake Scan</h2>
              <span
                class="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700 uppercase"
              >
                Reception Triage
              </span>
            </div>
            <p class="text-xs text-gray-500">
              Capturing lesion image for
              <strong class="font-bold text-gray-900">{{ patientDisplayName }}</strong>
              <span v-if="appointment?.time"> • {{ appointment.time }}</span>
            </p>
          </div>
        </div>
      </div>

      <!-- Mode Selector (Camera vs File Upload) when not captured -->
      <div
        v-if="!isCaptured && !diagnosisResult"
        class="flex items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-gray-50/70 p-1.5"
      >
        <button
          type="button"
          :class="[
            'flex flex-1 items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-all',
            activeMode === 'camera'
              ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-gray-200'
              : 'text-gray-500 hover:text-gray-900'
          ]"
          @click="activeMode = 'camera'"
        >
          <Icon
            name="lucide:video"
            class="text-sm"
          />
          <span>Live Camera</span>
        </button>

        <button
          type="button"
          :class="[
            'flex flex-1 items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition-all',
            activeMode === 'upload'
              ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-gray-200'
              : 'text-gray-500 hover:text-gray-900'
          ]"
          @click="activeMode = 'upload'"
        >
          <Icon
            name="lucide:upload-cloud"
            class="text-sm"
          />
          <span>Upload Image</span>
        </button>
      </div>

      <!-- Main Scanning Viewport -->
      <div
        class="relative overflow-hidden rounded-3xl border border-gray-200 bg-gray-950 shadow-inner"
      >
        <!-- State 1: Active Live Camera -->
        <div
          v-if="!isCaptured && activeMode === 'camera'"
          class="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden bg-black sm:aspect-16/10"
        >
          <video
            ref="videoRef"
            autoplay
            playsinline
            muted
            class="h-full w-full object-cover"
          ></video>

          <!-- Framing Guide Overlay -->
          <div class="pointer-events-none absolute inset-6 flex items-center justify-center">
            <div
              class="backdrop-blur-2xs relative aspect-square w-48 rounded-3xl border-2 border-dashed border-white/60 bg-white/5 shadow-2xl sm:w-60"
            >
              <div
                class="absolute -top-1 -left-1 h-5 w-5 rounded-tl-xl border-t-4 border-l-4 border-indigo-400"
              ></div>
              <div
                class="absolute -top-1 -right-1 h-5 w-5 rounded-tr-xl border-t-4 border-r-4 border-indigo-400"
              ></div>
              <div
                class="absolute -bottom-1 -left-1 h-5 w-5 rounded-bl-xl border-b-4 border-l-4 border-indigo-400"
              ></div>
              <div
                class="absolute -right-1 -bottom-1 h-5 w-5 rounded-br-xl border-r-4 border-b-4 border-indigo-400"
              ></div>
            </div>
          </div>

          <!-- Bottom Camera Bar -->
          <div
            class="absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/80 via-black/40 to-transparent p-4"
          >
            <!-- Camera Device Picker (if multi-camera) -->
            <div
              v-if="availableDevices.length > 1"
              class="flex items-center"
            >
              <select
                :value="selectedDeviceId"
                @change="handleDeviceChange"
                class="rounded-xl border border-white/20 bg-black/60 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md outline-none"
              >
                <option
                  v-for="(dev, idx) in availableDevices"
                  :key="dev.deviceId || idx"
                  :value="dev.deviceId"
                >
                  {{ dev.label || `Camera ${idx + 1}` }}
                </option>
              </select>
            </div>
            <div v-else></div>

            <!-- Capture Shutter Button -->
            <button
              type="button"
              @click="capturePhoto"
              class="group relative flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-white shadow-xl transition-all hover:scale-105 active:scale-95"
            >
              <div
                class="h-11 w-11 rounded-full border-2 border-indigo-600 bg-white transition-all group-hover:scale-95"
              ></div>
            </button>

            <!-- Switch to upload quick icon -->
            <button
              type="button"
              @click="activeMode = 'upload'"
              class="flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-black/50 text-white backdrop-blur-md hover:bg-black/70"
              title="Upload file instead"
            >
              <Icon
                name="lucide:image-plus"
                class="text-base"
              />
            </button>
          </div>
        </div>

        <!-- State 2: Direct Upload Dropzone -->
        <div
          v-else-if="!isCaptured && activeMode === 'upload'"
          class="flex aspect-4/3 w-full flex-col items-center justify-center p-6 text-center sm:aspect-16/10"
        >
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            capture="environment"
            class="hidden"
            @change="handleFileUpload"
          />

          <div
            @click="fileInputRef?.click()"
            class="flex w-full max-w-sm cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed border-gray-700 bg-gray-900/50 p-8 transition hover:border-indigo-400 hover:bg-gray-900/80"
          >
            <div
              class="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-400 shadow-inner"
            >
              <Icon
                name="lucide:upload-cloud"
                class="text-3xl"
              />
            </div>
            <h4 class="text-sm font-bold text-white">Select or Take Photo</h4>
            <p class="mt-1 text-xs text-gray-400">Supports JPEG, PNG, or mobile camera capture</p>
            <span
              class="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500"
            >
              Browse Files / Snap Photo
            </span>
          </div>
        </div>

        <!-- State 3: Captured Image Preview & AI Analysis -->
        <div
          v-else-if="isCaptured"
          class="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden bg-black sm:aspect-16/10"
        >
          <img
            v-if="capturedImagePreview"
            :src="capturedImagePreview"
            class="h-full w-full object-contain"
          />

          <!-- Loading Overlay while AI predicts -->
          <div
            v-if="isAnalyzing"
            class="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-6 text-center backdrop-blur-xs"
          >
            <div class="relative flex h-16 w-16 items-center justify-center">
              <Icon
                name="svg-spinners:ring-resize"
                class="text-4xl text-indigo-400"
              />
            </div>
            <h4 class="mt-4 text-base font-bold text-white">Analyzing Lesion Features...</h4>
            <p class="mt-1 text-xs text-gray-300">
              Running deep learning diagnostic classifier and image quality validation
            </p>
          </div>

          <!-- Successful AI Result Overlay -->
          <div
            v-else-if="diagnosisResult"
            class="absolute inset-x-0 bottom-0 border-t border-white/10 bg-linear-to-t from-gray-950 via-gray-950/95 to-gray-950/80 p-5 text-white backdrop-blur-md"
          >
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-bold tracking-wide text-emerald-400 uppercase">
                    AI Top Match:
                  </span>
                  <span
                    class="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300"
                  >
                    {{ Math.round((diagnosisResult.confidence || 0) * 100) }}% Confidence
                  </span>
                </div>
                <h3 class="text-xl font-black text-white">
                  {{ diagnosisResult.label || 'Skin Condition' }}
                </h3>
              </div>

              <div class="flex items-center gap-2">
                <span
                  class="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3 py-1.5 text-xs font-bold text-emerald-300"
                >
                  <Icon
                    name="lucide:check-circle-2"
                    class="text-base text-emerald-400"
                  />
                  <span>Attached to Consultation</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Action Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div>
          <button
            v-if="isCaptured && !isAnalyzing && !diagnosisResult"
            type="button"
            @click="resetCapture"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 shadow-2xs hover:bg-gray-50 active:scale-95"
          >
            <Icon
              name="lucide:rotate-ccw"
              class="text-sm text-gray-500"
            />
            <span>Retake Photo</span>
          </button>
        </div>

        <div class="flex items-center gap-2">
          <AppButton
            variant="ghost"
            size="sm"
            :disabled="isAnalyzing"
            @click="handleClose"
            class="rounded-xl px-4 text-xs font-bold text-gray-600 hover:bg-gray-100"
          >
            {{ diagnosisResult ? 'Close' : 'Cancel' }}
          </AppButton>

          <!-- Submit Scan Button when Captured but not yet diagnosed -->
          <AppButton
            v-if="isCaptured && !diagnosisResult"
            variant="solid"
            size="sm"
            :disabled="isAnalyzing"
            @click="submitIntakeScan"
            class="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 hover:shadow-md active:scale-95"
          >
            <Icon
              v-if="isAnalyzing"
              name="svg-spinners:ring-resize"
              class="mr-1.5 text-sm"
            />
            <Icon
              v-else
              name="lucide:sparkles"
              class="mr-1.5 text-sm"
            />
            <span>{{ isAnalyzing ? 'Running AI...' : 'Analyze & Attach Scan' }}</span>
          </AppButton>

          <!-- Done Button after Diagnosis Produced -->
          <AppButton
            v-else-if="diagnosisResult"
            variant="solid"
            size="sm"
            @click="handleClose"
            class="rounded-xl bg-emerald-600 px-6 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 hover:shadow-md active:scale-95"
          >
            <Icon
              name="lucide:check"
              class="mr-1.5 text-sm"
            />
            <span>Done</span>
          </AppButton>
        </div>
      </div>
    </div>
  </AppModal>
</template>
