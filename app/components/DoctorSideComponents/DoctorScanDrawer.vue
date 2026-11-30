<script setup lang="ts">
  import { ref, computed, watch, onUnmounted } from 'vue'
  import { diagnosisService } from '~/api/diagnosis/DiagnosisService'
  import { toast } from 'vue-sonner'
  import {
    acquireOptimizedMediaStream,
    captureHighQualityPhoto,
    compressImage
  } from '~/composables/useCameraQuality'

  const props = defineProps<{
    modelValue: boolean
    appointmentUuid: string
    patientUuid?: string | null
    patientName?: string
  }>()

  const emit = defineEmits<{
    (e: 'update:modelValue', val: boolean): void
    (e: 'scan-completed', diagnosis: any): void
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
  const activeMode = ref<'camera' | 'upload'>('camera')
  const availableDevices = ref<MediaDeviceInfo[]>([])
  const selectedDeviceId = ref<string>('')

  const stopCamera = () => {
    if (activeStream) {
      activeStream.getTracks().forEach(track => track.stop())
      activeStream = null
    }
    isCameraActive.value = false
  }

  const startCamera = async () => {
    stopCamera()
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
      console.warn('Doctor scanner camera stream error:', err)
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

  const submitScan = async () => {
    if (!capturedFile.value || !props.appointmentUuid) {
      toast.error('Please capture or select an image first.')
      return
    }

    isAnalyzing.value = true
    try {
      const formData = new FormData()
      formData.append('image', capturedFile.value)
      formData.append('appointment_uuid', props.appointmentUuid)
      if (props.patientUuid) {
        formData.append('patient_uuid', props.patientUuid)
      }
      formData.append('scan_type', 'in_clinic')

      const response: any = await diagnosisService.create(formData)
      diagnosisResult.value = response

      toast.success('In-clinic scan attached to consultation!')
      emit('scan-completed', response)
      handleClose()
    } catch (err: any) {
      toast.error(err?.data?.message || err?.message || 'Failed to process AI scan.')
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
  <Teleport to="body">
    <Transition name="drawer">
      <div
        v-if="modelValue"
        class="fixed inset-0 z-[130] flex justify-end bg-black/60 backdrop-blur-xs"
        @click.self="handleClose"
      >
        <div
          class="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl transition-all sm:rounded-l-3xl"
        >
          <!-- Drawer Header -->
          <div class="flex items-center justify-between border-b border-gray-100 p-5">
            <div class="flex items-center gap-3">
              <div
                class="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"
              >
                <Icon
                  name="lucide:camera"
                  class="text-2xl"
                />
              </div>
              <div>
                <h3 class="text-base font-bold text-gray-900 sm:text-lg">In-Clinic Lesion Scan</h3>
                <p class="text-xs text-gray-500">
                  Capturing diagnostic photo for
                  <strong class="text-gray-800">{{ patientName || 'Patient' }}</strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              @click="handleClose"
              class="rounded-xl p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <Icon
                name="lucide:x"
                class="text-xl"
              />
            </button>
          </div>

          <!-- Drawer Body -->
          <div class="flex-1 space-y-4 overflow-y-auto p-5">
            <!-- Mode Switcher -->
            <div
              v-if="!isCaptured"
              class="flex items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-gray-50/80 p-1.5"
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
                <span>Camera Stream</span>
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
                <span>File Upload</span>
              </button>
            </div>

            <!-- Viewport -->
            <div
              class="relative overflow-hidden rounded-3xl border border-gray-200 bg-gray-950 shadow-inner"
            >
              <!-- Live Video -->
              <div
                v-if="!isCaptured && activeMode === 'camera'"
                class="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden bg-black"
              >
                <video
                  ref="videoRef"
                  autoplay
                  playsinline
                  muted
                  class="h-full w-full object-cover"
                ></video>

                <!-- Framing Reticle -->
                <div class="pointer-events-none absolute inset-6 flex items-center justify-center">
                  <div
                    class="backdrop-blur-2xs relative aspect-square w-52 rounded-2xl border-2 border-dashed border-white/60 bg-white/5"
                  ></div>
                </div>

                <!-- Bottom Camera Bar -->
                <div
                  class="absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/80 to-transparent p-4"
                >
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

                  <!-- Shutter -->
                  <button
                    type="button"
                    @click="capturePhoto"
                    class="group relative flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-white shadow-xl transition-all hover:scale-105 active:scale-95"
                  >
                    <div
                      class="h-11 w-11 rounded-full border-2 border-indigo-600 bg-white group-hover:scale-95"
                    ></div>
                  </button>

                  <div class="w-9"></div>
                </div>
              </div>

              <!-- Upload Dropzone -->
              <div
                v-else-if="!isCaptured && activeMode === 'upload'"
                class="flex aspect-4/3 w-full flex-col items-center justify-center p-6 text-center"
              >
                <input
                  ref="fileInputRef"
                  type="file"
                  accept="image/*"
                  class="hidden"
                  @change="handleFileUpload"
                />

                <div
                  @click="fileInputRef?.click()"
                  class="flex w-full max-w-sm cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-700 bg-gray-900/50 p-8 transition hover:border-indigo-400 hover:bg-gray-900/80"
                >
                  <Icon
                    name="lucide:image-plus"
                    class="mb-2 text-3xl text-indigo-400"
                  />
                  <h4 class="text-sm font-bold text-white">Choose Dermatoscope / Lesion Photo</h4>
                  <p class="mt-1 text-xs text-gray-400">Select file or drag image here</p>
                </div>
              </div>

              <!-- Captured Image Preview -->
              <div
                v-else-if="isCaptured"
                class="relative flex aspect-4/3 w-full items-center justify-center overflow-hidden bg-black"
              >
                <img
                  v-if="capturedImagePreview"
                  :src="capturedImagePreview"
                  class="h-full w-full object-contain"
                />

                <!-- Analyzing Indicator -->
                <div
                  v-if="isAnalyzing"
                  class="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-6 text-center backdrop-blur-xs"
                >
                  <Icon
                    name="svg-spinners:ring-resize"
                    class="text-4xl text-indigo-400"
                  />
                  <h4 class="mt-4 text-base font-bold text-white">Classifying Lesion...</h4>
                  <p class="mt-1 text-xs text-gray-300">
                    Extracting deep neural network diagnosis predictions
                  </p>
                </div>
              </div>
            </div>
          </div>

          <!-- Drawer Footer -->
          <div class="flex items-center justify-between border-t border-gray-100 p-5">
            <button
              v-if="isCaptured && !isAnalyzing"
              type="button"
              @click="resetCapture"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-gray-700 shadow-2xs hover:bg-gray-50 active:scale-95"
            >
              <Icon
                name="lucide:rotate-ccw"
                class="text-sm text-gray-500"
              />
              <span>Retake</span>
            </button>
            <div v-else></div>

            <div class="flex items-center gap-2">
              <AppButton
                variant="ghost"
                size="sm"
                :disabled="isAnalyzing"
                @click="handleClose"
                class="rounded-xl px-4 text-xs font-bold text-gray-600 hover:bg-gray-100"
              >
                Cancel
              </AppButton>

              <AppButton
                v-if="isCaptured"
                variant="solid"
                size="sm"
                :disabled="isAnalyzing"
                @click="submitScan"
                class="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 active:scale-95"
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
                <span>{{ isAnalyzing ? 'Processing...' : 'Attach to Consultation' }}</span>
              </AppButton>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
  .drawer-enter-active,
  .drawer-leave-active {
    transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
  }
  .drawer-enter-from,
  .drawer-leave-to {
    opacity: 0;
    transform: translateX(100%);
  }
</style>
