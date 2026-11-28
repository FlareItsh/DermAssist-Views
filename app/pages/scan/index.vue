<script setup lang="ts">
  import { ref, computed, onMounted, onUnmounted } from 'vue'
  import { toast } from 'vue-sonner'
  import { getDeviceFingerprint } from '~/utils/deviceFingerprint'
  import { scanQuotaService } from '~/api/scanQuota/ScanQuotaService'
  import type { ScanQuota } from '~/api/scanQuota/ScanQuotaService'
  import {
    acquireOptimizedMediaStream,
    captureHighQualityPhoto,
    compressImage,
    validateImageQuality
  } from '~/composables/useCameraQuality'

  definePageMeta({
    ssr: false,
    layout: 'landing-page'
  })

  // Auth Redirect: authenticated users should use their dashboard scanner
  const authToken = useCookie<string | null>('auth_token')
  const userRole = useCookie<string | null>('user_role')

  if (authToken.value) {
    const role = (userRole.value || '').toLowerCase()
    if (role === 'doctor') {
      navigateTo('/Doctor/Scan')
    } else {
      navigateTo('/Patient/Scan')
    }
  }

  // Device & Quota State
  const fingerprint = ref<string>('')
  const isLoadingQuota = ref(true)
  const quota = ref<ScanQuota | null>(null)
  const isScanning = ref(false)
  const scanSecondsElapsed = ref(0)
  let scanTimer: ReturnType<typeof setInterval> | null = null
  const errorMessage = ref('')

  // Result State
  interface GuestScanResult {
    uuid: string
    guest_token: string
    confidence: number
    label: string
    is_teaser: boolean
    clinical_feedback?: string | null
    scan_quota?: ScanQuota
  }
  const scanResult = ref<GuestScanResult | null>(null)
  const guestCookie = useCookie<string | null>('da_guest_token', {
    maxAge: 60 * 60 * 24 * 7,
    sameSite: 'lax'
  })

  // Countdown timer calculation
  const countdownDisplay = computed(() => {
    if (!quota.value?.countdown_seconds || quota.value.countdown_seconds <= 0) return null
    const secs = quota.value.countdown_seconds
    const hours = Math.floor(secs / 3600)
    const mins = Math.floor((secs % 3600) / 60)
    return `${hours}h ${mins}m`
  })

  const loadQuota = async () => {
    isLoadingQuota.value = true
    try {
      if (!fingerprint.value) {
        fingerprint.value = await getDeviceFingerprint()
      }
      const res = await scanQuotaService.getGuestQuota(fingerprint.value)
      if (res?.data) {
        quota.value = res.data
        if (res.data.latest_guest_token && !guestCookie.value) {
          guestCookie.value = res.data.latest_guest_token
        }
      }
    } catch (e: any) {
      console.error('Failed to fetch guest quota:', e)
    } finally {
      isLoadingQuota.value = false
    }
  }

  const restorePreviousScan = async () => {
    if (import.meta.server) return

    // 1. Try local storage first
    try {
      const stored = localStorage.getItem('da_guest_scan_result')
      if (stored) {
        const parsed = JSON.parse(stored)
        if (parsed?.guest_token && parsed?.label) {
          scanResult.value = parsed
          return
        }
      }
    } catch (_) {}

    // 2. Fetch from backend if cookie or quota has token
    const tokenToFetch = guestCookie.value || quota.value?.latest_guest_token
    if (tokenToFetch) {
      try {
        const config = useRuntimeConfig()
        const apiBase = config.public?.apiBase || '/api'
        const res: any = await $fetch(`${apiBase}/guest/diagnosis/${tokenToFetch}`)
        if (res?.data) {
          scanResult.value = res.data
          guestCookie.value = res.data.guest_token
          if (res.data.scan_quota) {
            quota.value = res.data.scan_quota
          }
          try {
            localStorage.setItem('da_guest_scan_result', JSON.stringify(res.data))
          } catch (_) {}
        }
      } catch (_) {}
    }
  }

  const hasSavedResult = computed(() => {
    if (scanResult.value) return false
    return Boolean(guestCookie.value || quota.value?.latest_guest_token)
  })

  const viewSavedResult = async () => {
    await restorePreviousScan()
    if (!scanResult.value) {
      toast.info('No previous scan result found.')
    }
  }

  // Camera & Image State
  const videoRef = ref<HTMLVideoElement | null>(null)
  const canvasRef = ref<HTMLCanvasElement | null>(null)
  const fileInput = ref<HTMLInputElement | null>(null)
  const isCameraOn = ref(false)
  const stream = ref<MediaStream | null>(null)
  const previewImage = ref<string | null>(null)
  const selectedFile = ref<File | null>(null)
  const qualityError = ref<string | null>(null)
  const uploadQualityWarning = ref<string | null>(null)
  let qualityCheckInterval: ReturnType<typeof setInterval> | null = null

  // Drag & Drop State
  const isDraggingOver = ref(false)
  const handleDragEnter = (e: DragEvent) => {
    e.preventDefault()
    isDraggingOver.value = true
  }
  const handleDragOver = (e: DragEvent) => {
    e.preventDefault()
    isDraggingOver.value = true
  }
  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault()
    isDraggingOver.value = false
  }
  const handleDrop = (e: DragEvent) => {
    e.preventDefault()
    isDraggingOver.value = false
    if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
      processImageFile(e.dataTransfer.files[0])
    }
  }

  // Camera Features State: Flip, Torch, Mirror, Multi-Device
  const videoDevices = ref<MediaDeviceInfo[]>([])
  const currentDeviceIndex = ref(0)
  const selectedDeviceId = ref<string>('')
  const currentFacingMode = ref<'environment' | 'user'>('environment')
  const isMirrored = ref(false)
  const isTorchSupported = ref(false)
  const isTorchOn = ref(false)

  const toggleMirror = () => {
    isMirrored.value = !isMirrored.value
  }

  const checkTorchCapability = () => {
    if (!stream.value) {
      isTorchSupported.value = false
      isTorchOn.value = false
      return
    }
    const track = stream.value.getVideoTracks()[0]
    if (!track) {
      isTorchSupported.value = false
      isTorchOn.value = false
      return
    }
    const capabilities = (track as any)?.getCapabilities?.() || {}
    isTorchSupported.value = Boolean(capabilities.torch)
    if (!isTorchSupported.value) {
      isTorchOn.value = false
    }
  }

  const toggleTorch = async () => {
    if (!stream.value || !isTorchSupported.value) return
    const track = stream.value.getVideoTracks()[0]
    if (!track) return
    try {
      const nextState = !isTorchOn.value
      await (track as any).applyConstraints({
        advanced: [{ torch: nextState }]
      })
      isTorchOn.value = nextState
    } catch (e) {
      console.warn('Torch toggle failed:', e)
      isTorchSupported.value = false
      isTorchOn.value = false
    }
  }

  const updateDeviceList = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      videoDevices.value = devices.filter(d => d.kind === 'videoinput')
      if (stream.value) {
        const activeTrack = stream.value.getVideoTracks()[0]
        const settings = activeTrack?.getSettings?.()
        if (settings?.deviceId) {
          const idx = videoDevices.value.findIndex(d => d.deviceId === settings.deviceId)
          if (idx !== -1) {
            currentDeviceIndex.value = idx
            selectedDeviceId.value = settings.deviceId
          }
        }
      }
    } catch (e) {
      console.warn('enumerateDevices error:', e)
    }
  }

  const canFlipCamera = computed(() => {
    if (videoDevices.value.length > 1) return true
    if (import.meta.client) {
      return /mobi|android|iphone|ipad|tablet/i.test(navigator.userAgent)
    }
    return false
  })

  const cycleCamera = async () => {
    if (!isCameraOn.value) return
    if (videoDevices.value.length > 1) {
      currentDeviceIndex.value = (currentDeviceIndex.value + 1) % videoDevices.value.length
      const nextDevice = videoDevices.value[currentDeviceIndex.value]
      selectedDeviceId.value = nextDevice.deviceId
      const label = (nextDevice.label || '').toLowerCase()
      if (/front|user|selfie/i.test(label)) {
        currentFacingMode.value = 'user'
        isMirrored.value = true
      } else if (/back|rear|environment/i.test(label)) {
        currentFacingMode.value = 'environment'
        isMirrored.value = false
      }
    } else {
      currentFacingMode.value = currentFacingMode.value === 'user' ? 'environment' : 'user'
      isMirrored.value = currentFacingMode.value === 'user'
      selectedDeviceId.value = ''
    }
    await startCamera()
  }

  const isMicroscopeActive = computed(() => {
    if (!isCameraOn.value || !stream.value) return false
    const track = stream.value.getVideoTracks()[0]
    const label = (track?.label || '').toLowerCase()
    return /microscope|dermatoscope|endoscope|usb camera/i.test(label)
  })

  const startQualityCheck = () => {
    if (qualityCheckInterval) clearInterval(qualityCheckInterval)
    const v = videoRef.value
    const c = canvasRef.value
    if (!v || !c) return

    qualityCheckInterval = setInterval(() => {
      if (!v || v.readyState < 2 || !isCameraOn.value) return
      const ctx = c.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      c.width = 160
      c.height = 120
      ctx.drawImage(v, 0, 0, c.width, c.height)
      qualityError.value = validateImageQuality(ctx, c.width, c.height)
    }, 400)
  }

  const analyzeUploadedImageQuality = (dataUrl: string): void => {
    const img = new Image()
    img.onload = () => {
      const offscreen = document.createElement('canvas')
      offscreen.width = 160
      offscreen.height = 120
      const ctx = offscreen.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(img, 0, 0, offscreen.width, offscreen.height)
      const warning = validateImageQuality(ctx, offscreen.width, offscreen.height)
      uploadQualityWarning.value = warning
      if (warning) {
        toast.warning(`Quality Warning: ${warning}`)
      }
    }
    img.src = dataUrl
  }

  // Camera handlers
  const startCamera = async () => {
    errorMessage.value = ''
    try {
      if (stream.value) {
        stream.value.getTracks().forEach(track => track.stop())
        stream.value = null
      }
      const media = await acquireOptimizedMediaStream({
        deviceId: selectedDeviceId.value || undefined,
        facingMode: selectedDeviceId.value ? undefined : currentFacingMode.value
      })
      stream.value = media
      isCameraOn.value = true
      if (videoRef.value) {
        videoRef.value.srcObject = media
        await videoRef.value.play()
      }
      await updateDeviceList()
      checkTorchCapability()
      startQualityCheck()
    } catch (err: any) {
      isCameraOn.value = false
      toast.error('Unable to access camera. You can upload a photo instead.')
    }
  }

  const stopCamera = () => {
    if (qualityCheckInterval) {
      clearInterval(qualityCheckInterval)
      qualityCheckInterval = null
    }
    qualityError.value = null

    if (isTorchOn.value && stream.value) {
      const track = stream.value.getVideoTracks()[0]
      try {
        ;(track as any)?.applyConstraints?.({ advanced: [{ torch: false }] })
      } catch (_) {}
      isTorchOn.value = false
    }
    isTorchSupported.value = false

    if (stream.value) {
      stream.value.getTracks().forEach(track => track.stop())
      stream.value = null
    }
    if (videoRef.value) {
      videoRef.value.srcObject = null
    }
    isCameraOn.value = false
  }

  const capturePhoto = async () => {
    if (qualityError.value) {
      toast.warning(`Cannot capture photo: ${qualityError.value}`)
      return
    }
    if (!videoRef.value) return
    try {
      if (stream.value) {
        const result = await captureHighQualityPhoto(stream.value, videoRef.value, {
          mirror: isMirrored.value,
          maxSide: 2048,
          quality: 0.92
        })
        stopCamera()
        await processImageFile(result.file)
        return
      }

      // Fallback direct canvas capture if stream instance missing
      const canvas = document.createElement('canvas')
      canvas.width = videoRef.value.videoWidth || 1280
      canvas.height = videoRef.value.videoHeight || 720
      const ctx = canvas.getContext('2d')
      if (ctx) {
        if (isMirrored.value) {
          ctx.translate(canvas.width, 0)
          ctx.scale(-1, 1)
        }
        ctx.drawImage(videoRef.value, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          blob => {
            if (blob) {
              const file = new File([blob], 'skin-capture.jpg', { type: 'image/jpeg' })
              stopCamera()
              processImageFile(file)
            }
          },
          'image/jpeg',
          0.92
        )
      }
    } catch (err: any) {
      console.warn('High quality capture fallback to direct frame:', err)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = videoRef.value.videoWidth || 1280
        canvas.height = videoRef.value.videoHeight || 720
        const ctx = canvas.getContext('2d')
        if (ctx) {
          if (isMirrored.value) {
            ctx.translate(canvas.width, 0)
            ctx.scale(-1, 1)
          }
          ctx.drawImage(videoRef.value, 0, 0, canvas.width, canvas.height)
          canvas.toBlob(
            blob => {
              if (blob) {
                const file = new File([blob], 'skin-capture.jpg', { type: 'image/jpeg' })
                stopCamera()
                processImageFile(file)
              }
            },
            'image/jpeg',
            0.92
          )
          return
        }
      } catch (fallbackErr) {
        console.error('Direct canvas capture error:', fallbackErr)
      }
      toast.error('Failed to capture photo. You can upload an image instead.')
    }
  }

  const onFileSelected = (e: Event) => {
    const target = e.target as HTMLInputElement
    if (target.files && target.files[0]) {
      processImageFile(target.files[0])
    }
  }

  const processImageFile = async (file: File) => {
    errorMessage.value = ''
    uploadQualityWarning.value = null
    try {
      const compressed = await compressImage(file, {
        maxWidth: 1024,
        maxHeight: 1024,
        quality: 0.85
      })

      selectedFile.value = compressed
      const dataUrl = URL.createObjectURL(compressed)
      previewImage.value = dataUrl
      analyzeUploadedImageQuality(dataUrl)
    } catch (err) {
      selectedFile.value = file
      const dataUrl = URL.createObjectURL(file)
      previewImage.value = dataUrl
      analyzeUploadedImageQuality(dataUrl)
    }
  }

  const resetScanner = () => {
    stopCamera()
    previewImage.value = null
    selectedFile.value = null
    scanResult.value = null
    errorMessage.value = ''
    uploadQualityWarning.value = null
  }

  const submitGuestScan = async () => {
    if (!selectedFile.value) {
      toast.error('Please capture or upload a skin photo first.')
      return
    }

    if (quota.value && !quota.value.can_scan) {
      if (hasSavedResult.value) {
        await restorePreviousScan()
        if (scanResult.value) {
          toast.info('Viewing your latest scan result.')
          return
        }
      }
      toast.error('Daily guest scan limit reached. Please create a free account to continue.')
      return
    }

    isScanning.value = true
    scanSecondsElapsed.value = 0
    if (scanTimer) clearInterval(scanTimer)
    scanTimer = setInterval(() => {
      scanSecondsElapsed.value += 1
    }, 1000)
    errorMessage.value = ''

    try {
      if (!fingerprint.value) {
        fingerprint.value = await getDeviceFingerprint()
      }

      const formData = new FormData()
      formData.append('image', selectedFile.value)
      formData.append('device_fingerprint', fingerprint.value)

      const config = useRuntimeConfig()
      const apiBase = config.public?.apiBase || '/api'

      const response: any = await $fetch(`${apiBase}/guest/diagnose`, {
        method: 'POST',
        body: formData,
        headers: {
          'X-Device-Fingerprint': fingerprint.value
        }
      })

      if (response?.data) {
        scanResult.value = response.data
        if (response.data.guest_token) {
          guestCookie.value = response.data.guest_token
        }
        if (response.data.scan_quota) {
          quota.value = response.data.scan_quota
        }
        try {
          localStorage.setItem('da_guest_scan_result', JSON.stringify(response.data))
        } catch (_) {}
        toast.success(response.message || 'Skin analysis preview generated successfully!')
      }
    } catch (err: any) {
      const data = err.data || {}
      if (err.status === 429 || data.code === 'GUEST_SCAN_LIMIT_REACHED') {
        if (data.scan_quota) {
          quota.value = data.scan_quota
        }

        // Auto-recovery: If scan already finished on backend, fetch and display result immediately!
        const tokenToRecover =
          data.scan_quota?.latest_guest_token ||
          quota.value?.latest_guest_token ||
          guestCookie.value
        if (tokenToRecover) {
          try {
            const config = useRuntimeConfig()
            const apiBase = config.public?.apiBase || '/api'
            const res: any = await $fetch(`${apiBase}/guest/diagnosis/${tokenToRecover}`)
            if (res?.data) {
              scanResult.value = res.data
              guestCookie.value = res.data.guest_token
              if (res.data.scan_quota) {
                quota.value = res.data.scan_quota
              }
              try {
                localStorage.setItem('da_guest_scan_result', JSON.stringify(res.data))
              } catch (_) {}
              toast.success('Retrieved your completed skin diagnosis result!')
              return
            }
          } catch (_) {}
        }

        errorMessage.value = 'Daily guest scan limit reached. Sign up for free to continue.'
        toast.error('Daily scan limit reached.')
      } else {
        errorMessage.value =
          data.message ||
          data.error ||
          'Failed to analyze skin photo. Please ensure clear lighting.'
        toast.error(errorMessage.value)
      }
    } finally {
      if (scanTimer) {
        clearInterval(scanTimer)
        scanTimer = null
      }
      isScanning.value = false
      scanSecondsElapsed.value = 0
    }
  }

  const checkCameraPermissionAndInit = async () => {
    if (import.meta.client && navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
        if (status.state === 'granted') {
          await startCamera()
        }
      } catch (_) {}
    }
  }

  onMounted(async () => {
    await loadQuota()
    await restorePreviousScan()
    if (!scanResult.value && !previewImage.value) {
      await checkCameraPermissionAndInit()
    }
  })

  onUnmounted(() => {
    if (qualityCheckInterval) {
      clearInterval(qualityCheckInterval)
      qualityCheckInterval = null
    }
    if (scanTimer) {
      clearInterval(scanTimer)
      scanTimer = null
    }
    stopCamera()
  })
</script>

<template>
  <div class="bg-background text-foreground relative min-h-screen pt-28 pb-12 sm:pt-32 sm:pb-20">
    <!-- Ambient soft blue brand glows -->
    <div class="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        class="bg-primary/8 absolute -top-32 left-1/2 h-[450px] w-[500px] -translate-x-1/2 rounded-full blur-[120px]"
      />
      <div
        class="bg-secondary/6 absolute top-1/2 -right-24 h-[350px] w-[350px] rounded-full blur-[100px]"
      />
      <div
        class="absolute bottom-10 -left-20 h-[300px] w-[300px] rounded-full bg-blue-400/6 blur-[90px]"
      />
    </div>

    <div class="relative z-10 mx-auto max-w-5xl px-3 sm:px-6 lg:px-8">
      <!-- Header -->
      <div class="text-center">
        <div
          class="border-primary/20 bg-primary/10 text-primary inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-semibold shadow-xs"
        >
          <Icon
            name="lucide:sparkles"
            class="text-primary h-3.5 w-3.5"
          />
          <span>Free AI Skin Scan Preview</span>
        </div>

        <h1
          class="text-foreground mt-3 text-2xl font-black tracking-tight sm:mt-4 sm:text-4xl md:text-5xl"
        >
          Check Your Skin in Seconds
        </h1>
        <p class="text-muted-foreground mx-auto mt-2 max-w-xl text-xs leading-relaxed sm:text-sm">
          Our advanced AI analyzes your skin photo against dermatological models. Try a free scan
          with zero login required.
        </p>

        <!-- Quota Status Banner -->
        <div class="mt-3 flex justify-center sm:mt-4">
          <div
            v-if="!isLoadingQuota && quota"
            class="inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium shadow-xs transition-all"
            :class="
              quota.can_scan
                ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800'
                : 'border-amber-500/30 bg-amber-50 text-amber-800'
            "
          >
            <Icon
              :name="quota.can_scan ? 'lucide:check-circle-2' : 'lucide:clock'"
              class="h-3.5 w-3.5 shrink-0"
            />
            <span v-if="quota.can_scan">
              Guest Preview: <strong>{{ quota.remaining }} of {{ quota.limit }}</strong> free scan
              remaining today
            </span>
            <span v-else>
              Guest limit reached (0 remaining).
              <template v-if="countdownDisplay"> Resets in {{ countdownDisplay }} or </template>
              <NuxtLink
                to="/auth/register"
                class="text-primary hover:text-primary-dark font-bold underline"
                >create an account</NuxtLink
              >
              for unlimited scans.
            </span>
          </div>
        </div>
      </div>

      <!-- Main Scanning Area -->
      <div class="mt-6 w-full sm:mt-8">
        <!-- Error Banner -->
        <div
          v-if="errorMessage"
          class="border-destructive/20 bg-destructive/10 text-destructive mb-4 flex items-start gap-3 rounded-2xl border p-4 text-sm"
        >
          <Icon
            name="lucide:alert-circle"
            class="text-destructive mt-0.5 h-5 w-5 shrink-0"
          />
          <div class="flex-1">
            <p class="font-semibold">{{ errorMessage }}</p>
            <p
              v-if="quota && !quota.can_scan"
              class="text-destructive/80 mt-1 text-xs"
            >
              Unregistered devices are limited to {{ quota.limit }} scan per 24 hours. Sign up for a
              free patient account to keep scanning.
            </p>
          </div>
        </div>

        <!-- 1. Result View (Teaser State) -->
        <div
          v-if="scanResult"
          class="border-border/80 bg-card space-y-6 rounded-3xl border p-5 shadow-xl sm:p-8"
        >
          <!-- Teaser Header Card -->
          <div
            class="overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-white p-6 shadow-xs"
          >
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="flex items-center gap-2">
                  <span class="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" />
                  <span class="text-xs font-bold tracking-wider text-emerald-700 uppercase"
                    >Analysis Complete</span
                  >
                </div>
                <h2 class="mt-1 text-2xl font-black text-gray-900">Skin Condition Detected</h2>
                <p class="mt-1 text-sm text-gray-600">
                  AI detected high visual similarity to:
                  <span
                    class="border-primary/20 bg-primary/10 text-primary rounded-lg border px-2.5 py-0.5 font-bold"
                    >{{ scanResult.label }}</span
                  >
                </p>
              </div>

              <!-- Confidence pill -->
              <div
                class="flex items-center gap-3 rounded-2xl border border-emerald-200/80 bg-white px-5 py-3 shadow-xs sm:flex-col sm:items-end"
              >
                <span class="text-xs font-semibold text-gray-500">Confidence Score</span>
                <span class="text-2xl font-black text-emerald-600">
                  {{ Math.round((scanResult.confidence || 0.9) * 100) }}%
                </span>
              </div>
            </div>
          </div>

          <!-- Locked Clinical Details with Blurred Glass Overlay -->
          <div class="border-border relative overflow-hidden rounded-2xl border bg-slate-50/70 p-6">
            <!-- Mock Content under the blur -->
            <div class="opacity-40 blur-md filter transition-all select-none">
              <h3 class="text-lg font-bold text-gray-900">
                Clinical Assessment & Differential Diagnosis
              </h3>
              <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div class="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
                  <span class="text-xs font-medium text-gray-500">Primary Match</span>
                  <p class="text-lg font-bold text-gray-900">
                    {{ scanResult.label }} ({{ Math.round((scanResult.confidence || 0.9) * 100) }}%)
                  </p>
                </div>
                <div class="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
                  <span class="text-xs font-medium text-gray-500">Secondary Differential</span>
                  <p class="text-lg font-bold text-gray-900">Contact Dermatitis (5%)</p>
                </div>
                <div class="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
                  <span class="text-xs font-medium text-gray-500">Normal Skin Probability</span>
                  <p class="text-lg font-bold text-gray-900">Healthy Tissue (3%)</p>
                </div>
              </div>

              <div class="mt-6 space-y-3">
                <h4 class="text-sm font-bold text-gray-900">Prescription & Care Recommendations</h4>
                <p class="text-xs leading-relaxed text-gray-600">
                  Topical treatments, daily gentle cleansers, and avoidance of comedogenic
                  formulations are strongly recommended. A certified doctor review is needed to
                  authorize clinical prescriptions.
                </p>
              </div>
            </div>

            <!-- Lock CTA Overlay -->
            <div
              class="absolute inset-0 flex flex-col items-center justify-center bg-white/85 p-6 text-center backdrop-blur-md"
            >
              <div
                class="border-primary/20 bg-primary/10 text-primary shadow-primary/10 flex h-14 w-14 items-center justify-center rounded-2xl border shadow-lg"
              >
                <Icon
                  name="lucide:lock"
                  class="h-7 w-7"
                />
              </div>

              <h3 class="mt-4 text-2xl font-black text-gray-900">
                Unlock Complete Medical Diagnosis
              </h3>
              <p class="mx-auto mt-2 max-w-md text-xs leading-relaxed text-gray-600 sm:text-sm">
                Create a free DermAssist account to see the full breakdown, differential
                probabilities, treatment guidelines, and connect directly with licensed
                dermatologists.
              </p>

              <!-- Call to Action Buttons -->
              <div class="mt-6 flex flex-col gap-3 sm:flex-row">
                <NuxtLink
                  :to="`/auth/register?claim_scan=${scanResult.guest_token}`"
                  class="bg-secondary hover:bg-primary shadow-primary/20 inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full px-7 py-2.5 text-sm font-semibold text-white shadow-md transition-all hover:shadow-lg active:scale-95"
                >
                  <Icon
                    name="lucide:user-plus"
                    class="h-4 w-4"
                  />
                  <span>Create Free Account to Unlock</span>
                </NuxtLink>

                <NuxtLink
                  :to="`/auth/login?claim_scan=${scanResult.guest_token}`"
                  class="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-7 py-2.5 text-sm font-semibold text-gray-700 shadow-xs transition hover:bg-gray-50 active:scale-95"
                >
                  <Icon
                    name="lucide:log-in"
                    class="h-4 w-4"
                  />
                  <span>Log In to Claim Scan</span>
                </NuxtLink>
              </div>

              <button
                type="button"
                @click="resetScanner"
                class="hover:text-primary mt-4 cursor-pointer text-xs font-semibold text-gray-500 transition"
              >
                Scan another photo
              </button>
            </div>
          </div>
        </div>

        <!-- 2. Capture / Preview State -->
        <div
          v-else
          class="space-y-4"
        >
          <!-- Hidden Native Elements -->
          <input
            ref="fileInput"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="hidden"
            @change="onFileSelected"
          />
          <canvas
            ref="canvasRef"
            class="hidden"
          />

          <!-- Viewfinder Frame -->
          <div
            class="relative flex h-[68vh] max-h-[720px] min-h-[460px] w-full flex-col items-center justify-center overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 shadow-2xl transition-all sm:h-[580px] sm:min-h-[580px]"
            :class="{ 'ring-primary ring-4 ring-inset': isDraggingOver }"
            @dragenter="handleDragEnter"
            @dragover="handleDragOver"
            @dragleave="handleDragLeave"
            @drop="handleDrop"
          >
            <!-- Drag & Drop Hover Overlay -->
            <div
              v-if="isDraggingOver && !isScanning"
              class="animate-in fade-in zoom-in-95 border-primary pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center rounded-3xl border-4 border-dashed bg-black/85 p-6 text-center transition-all duration-150"
            >
              <div
                class="bg-primary/20 text-primary ring-primary/10 mb-4 flex h-20 w-20 animate-bounce items-center justify-center rounded-full ring-8"
              >
                <Icon
                  name="material-symbols:add-photo-alternate-rounded"
                  class="text-4xl"
                />
              </div>
              <h3 class="mb-1 text-xl font-black tracking-tight text-white">Drop Image Here</h3>
              <p class="mb-3 text-sm leading-relaxed text-gray-300">
                Release your skin photo to analyze instantly
              </p>
              <span
                class="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-bold tracking-wider text-white/90 uppercase"
              >
                JPG, PNG, WEBP
              </span>
            </div>

            <!-- Live Camera -->
            <div
              v-show="isCameraOn"
              class="relative flex h-full w-full items-center justify-center overflow-hidden"
            >
              <video
                ref="videoRef"
                autoplay
                playsinline
                muted
                class="absolute inset-0 h-full w-full object-cover transition-transform duration-300"
                :class="{ '-scale-x-100': isMirrored }"
              />

              <!-- Top Floating Controls Bar -->
              <div
                class="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between sm:inset-x-5 sm:top-5"
              >
                <!-- Left: Status Pill & Close/Standby Button -->
                <div class="pointer-events-auto flex items-center gap-2">
                  <div
                    class="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-3 py-1 text-[11px] font-bold text-white shadow backdrop-blur-md"
                  >
                    <span class="inline-flex h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                    <span>Live Camera</span>
                  </div>

                  <button
                    type="button"
                    @click="stopCamera"
                    class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white/90 shadow backdrop-blur-md transition hover:bg-black/80 hover:text-white active:scale-95"
                    title="Close camera"
                    aria-label="Close camera"
                  >
                    <Icon
                      name="lucide:x"
                      class="h-4 w-4"
                    />
                  </button>
                </div>

                <!-- Right: Torch & Mirror Tools -->
                <div class="pointer-events-auto flex items-center gap-2">
                  <!-- Torch Toggle -->
                  <button
                    v-if="isTorchSupported"
                    type="button"
                    @click="toggleTorch"
                    class="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border shadow-md backdrop-blur-md transition-all active:scale-90"
                    :class="
                      isTorchOn
                        ? 'border-amber-400/90 bg-amber-500 text-white shadow-amber-500/30'
                        : 'border-white/20 bg-black/60 text-white hover:bg-black/80'
                    "
                    :title="isTorchOn ? 'Turn off flash' : 'Turn on flash'"
                  >
                    <Icon
                      :name="
                        isTorchOn
                          ? 'material-symbols:flashlight-on-rounded'
                          : 'material-symbols:flashlight-off-rounded'
                      "
                      class="h-5 w-5"
                    />
                  </button>

                  <!-- Mirror Toggle -->
                  <button
                    type="button"
                    @click="toggleMirror"
                    class="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border shadow-md backdrop-blur-md transition-all active:scale-90"
                    :class="
                      isMirrored
                        ? 'border-primary/80 bg-primary/80 text-white'
                        : 'border-white/20 bg-black/60 text-white hover:bg-black/80'
                    "
                    :title="
                      isMirrored ? 'Switch to unmirrored natural view' : 'Switch to mirror view'
                    "
                  >
                    <Icon
                      :name="isMirrored ? 'lucide:flip-horizontal-2' : 'lucide:flip-horizontal'"
                      class="h-5 w-5"
                    />
                  </button>
                </div>
              </div>

              <!-- Live Quality Alert Overlay -->
              <div
                v-if="qualityError && isCameraOn && !previewImage && !isScanning"
                class="animate-in fade-in zoom-in-95 pointer-events-none absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-red-500/40 bg-red-950/85 px-4 py-1.5 text-xs font-semibold text-red-200 shadow-xl backdrop-blur-md duration-200"
              >
                <Icon
                  name="material-symbols:warning-outline-rounded"
                  class="h-4 w-4 shrink-0 text-red-400"
                />
                <span>Camera Alert: {{ qualityError }}</span>
              </div>

              <!-- USB Microscope Active Badge -->
              <div
                v-else-if="isCameraOn && isMicroscopeActive && !previewImage"
                class="animate-in fade-in zoom-in-95 pointer-events-none absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-950/85 px-4 py-1.5 text-xs font-bold text-emerald-200 shadow-xl backdrop-blur-md"
              >
                <Icon
                  name="lucide:microscope"
                  class="h-4 w-4 shrink-0 text-emerald-400"
                />
                <span class="tracking-wider uppercase">USB Microscope Active</span>
              </div>

              <!-- Center Focus Reticle with Dynamic Lighting State -->
              <div
                class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4"
              >
                <div
                  class="h-56 w-56 rounded-3xl border-2 transition-all duration-300 sm:h-64 sm:w-64"
                  :class="
                    qualityError
                      ? 'border-red-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]'
                      : 'border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]'
                  "
                />
                <span
                  class="mt-3 inline-block rounded-full px-3.5 py-1 text-[11px] font-semibold text-white/95 shadow backdrop-blur-xs transition-colors"
                  :class="
                    qualityError
                      ? 'border border-red-500/40 bg-red-950/85 text-red-200'
                      : 'bg-black/55 text-white/90'
                  "
                >
                  {{ qualityError ? qualityError : 'Center skin lesion inside the box' }}
                </span>
              </div>

              <!-- Bottom Floating Shutter Controls -->
              <div
                class="pointer-events-none absolute inset-x-4 bottom-4 z-30 flex items-center justify-between sm:inset-x-8 sm:bottom-6"
              >
                <!-- Left: Upload/Gallery button -->
                <div class="flex w-16 justify-start">
                  <button
                    type="button"
                    @click="fileInput?.click()"
                    class="pointer-events-auto flex h-13 w-13 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-xl backdrop-blur-md transition hover:scale-105 hover:bg-black/80 active:scale-95"
                    title="Upload photo from gallery or files"
                    aria-label="Upload photo"
                  >
                    <Icon
                      name="famicons:folder-outline"
                      class="h-6 w-6"
                    />
                  </button>
                </div>

                <!-- Center: Dual Ring Shutter Button with Quality Guard -->
                <button
                  type="button"
                  @click="capturePhoto"
                  :disabled="!!qualityError"
                  class="pointer-events-auto flex h-18 w-18 cursor-pointer items-center justify-center rounded-full border-4 shadow-2xl backdrop-blur-xs transition-all hover:scale-105 active:scale-90 disabled:cursor-not-allowed disabled:opacity-60"
                  :class="
                    qualityError ? 'border-red-400/80 bg-red-500/20' : 'border-white/90 bg-white/25'
                  "
                  :title="qualityError ? `Cannot capture: ${qualityError}` : 'Capture photo'"
                >
                  <div
                    class="flex h-13 w-13 items-center justify-center rounded-full text-white shadow-lg transition-colors"
                    :class="qualityError ? 'bg-red-500/80' : 'bg-emerald-500'"
                  >
                    <Icon
                      name="lucide:camera"
                      class="h-6 w-6"
                    />
                  </div>
                </button>

                <!-- Right: Single Flip Camera (thumb friendly) -->
                <div class="flex w-16 justify-end">
                  <button
                    v-if="canFlipCamera"
                    type="button"
                    @click="cycleCamera"
                    class="pointer-events-auto flex h-13 w-13 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/60 text-white shadow-xl backdrop-blur-md transition hover:scale-105 hover:bg-black/80 active:scale-95"
                    title="Flip camera"
                    aria-label="Flip camera"
                  >
                    <Icon
                      name="material-symbols:flip-camera-android-rounded"
                      class="h-6 w-6"
                    />
                  </button>
                  <div
                    v-else
                    class="h-13 w-13"
                  />
                </div>
              </div>
            </div>

            <!-- Captured / Selected Preview -->
            <div
              v-if="!isCameraOn && previewImage"
              class="relative flex h-full w-full items-center justify-center overflow-hidden"
            >
              <!-- Quality Notice Overlay for Uploaded Images -->
              <div
                v-if="uploadQualityWarning && !isScanning"
                class="animate-in fade-in zoom-in-95 pointer-events-none absolute top-4 left-1/2 z-30 w-[92%] -translate-x-1/2 rounded-2xl border border-amber-500/40 bg-amber-950/85 p-3 text-white shadow-2xl backdrop-blur-md sm:w-auto sm:px-6"
              >
                <div class="flex items-center gap-2.5">
                  <Icon
                    name="material-symbols:warning-outline-rounded"
                    class="h-5 w-5 shrink-0 text-amber-400"
                  />
                  <p class="text-xs font-medium text-amber-200">
                    Quality Notice: {{ uploadQualityWarning }}
                  </p>
                </div>
              </div>

              <img
                :src="previewImage"
                alt="Selected skin"
                class="absolute inset-0 h-full w-full object-contain p-2"
              />
              <button
                type="button"
                @click="resetScanner"
                class="absolute top-3 right-3 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white shadow-lg backdrop-blur transition hover:bg-black active:scale-90"
                title="Remove photo"
              >
                <Icon
                  name="lucide:x"
                  class="h-4 w-4"
                />
              </button>
            </div>

            <!-- Standby Empty State -->
            <div
              v-if="!isCameraOn && !previewImage"
              class="flex flex-col items-center justify-center px-4 py-8 text-center"
            >
              <div
                class="flex h-18 w-18 items-center justify-center rounded-3xl bg-white/10 text-white shadow-inner ring-1 ring-white/15"
              >
                <Icon
                  name="lucide:camera"
                  class="h-9 w-9 text-white"
                />
              </div>
              <h3 class="mt-4 text-lg font-bold text-white sm:text-xl">AI Skin Scanner Ready</h3>
              <p class="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-300 sm:text-sm">
                Position camera 4–6 inches from skin in good lighting, or choose an existing photo.
              </p>

              <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  @click="startCamera"
                  class="bg-secondary hover:bg-primary shadow-primary/20 inline-flex cursor-pointer items-center gap-2 rounded-full px-7 py-3 text-xs font-semibold text-white shadow-lg transition hover:scale-105 active:scale-95 sm:text-sm"
                >
                  <Icon
                    name="lucide:camera"
                    class="h-4 w-4"
                  />
                  <span>Open Camera</span>
                </button>

                <button
                  type="button"
                  @click="fileInput?.click()"
                  class="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-white/10 px-7 py-3 text-xs font-semibold text-white shadow-xs transition hover:scale-105 hover:bg-white/20 active:scale-95 sm:text-sm"
                >
                  <Icon
                    name="famicons:folder-outline"
                    class="h-4 w-4"
                  />
                  <span>Upload Photo</span>
                </button>

                <button
                  v-if="hasSavedResult"
                  type="button"
                  @click="viewSavedResult"
                  class="inline-flex cursor-pointer items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-6 py-3 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500/30 active:scale-95 sm:text-sm"
                >
                  <Icon
                    name="lucide:eye"
                    class="h-4 w-4 text-emerald-300"
                  />
                  <span>View Previous Result</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Submit Scan Button when Photo is Selected -->
          <div
            v-if="!isCameraOn && previewImage"
            class="flex flex-col items-center gap-3"
          >
            <button
              type="button"
              :disabled="isScanning || (quota !== null && !quota.can_scan)"
              @click="submitGuestScan"
              class="inline-flex min-h-[48px] w-full max-w-sm cursor-pointer items-center justify-center gap-2 rounded-full px-8 py-3 text-sm font-semibold transition-all"
              :class="
                quota && !quota.can_scan
                  ? 'cursor-not-allowed border border-gray-200 bg-gray-100 text-gray-400 shadow-none'
                  : 'bg-secondary hover:bg-primary shadow-primary/25 text-white shadow-lg hover:scale-[1.01] active:scale-[0.98]'
              "
            >
              <Icon
                v-if="isScanning"
                name="svg-spinners:ring-resize"
                class="h-5 w-5"
              />
              <Icon
                v-else-if="quota && !quota.can_scan"
                name="lucide:lock"
                class="h-5 w-5 text-gray-400"
              />
              <Icon
                v-else
                name="lucide:sparkles"
                class="h-5 w-5"
              />
              <span v-if="quota && !quota.can_scan">Daily Free Scan Limit Reached</span>
              <span v-else-if="isScanning && scanSecondsElapsed >= 6"
                >AI Model Warming Up ({{ scanSecondsElapsed }}s)...</span
              >
              <span v-else>{{
                isScanning ? 'Analyzing Skin with AI...' : 'Analyze Skin Now'
              }}</span>
            </button>

            <!-- Cold start informational banner -->
            <p
              v-if="isScanning && scanSecondsElapsed >= 6"
              class="max-w-sm animate-pulse px-2 text-center text-xs text-amber-600 dark:text-amber-400"
            >
              Serverless AI engine is booting from cold start. Please keep this screen open (may
              take 20–30s)...
            </p>

            <!-- Prompt when photo captured but quota reached -->
            <div
              v-if="quota && !quota.can_scan"
              class="flex w-full max-w-sm flex-col items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 text-center shadow-xs"
            >
              <div class="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                <Icon
                  name="lucide:lock"
                  class="h-4 w-4 shrink-0 text-amber-600"
                />
                <span>Photo captured! Free scan limit reached.</span>
              </div>
              <p class="text-xs leading-relaxed text-amber-700">
                You've used today's 1 free preview. Create a free account to run AI analysis on this
                photo.
              </p>
              <div class="mt-1 flex w-full flex-col gap-2">
                <NuxtLink
                  to="/auth/register"
                  class="bg-secondary hover:bg-primary inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:shadow active:scale-95"
                >
                  <Icon
                    name="lucide:user-plus"
                    class="h-3.5 w-3.5"
                  />
                  <span>Sign Up to Analyze Photo</span>
                </NuxtLink>

                <button
                  v-if="hasSavedResult"
                  type="button"
                  @click="viewSavedResult"
                  class="border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 inline-flex items-center justify-center gap-1.5 rounded-full border px-5 py-2 text-xs font-semibold transition active:scale-95"
                >
                  <Icon
                    name="lucide:eye"
                    class="h-3.5 w-3.5"
                  />
                  <span>View Diagnosis Preview</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              :disabled="isScanning"
              @click="resetScanner"
              class="text-muted-foreground hover:text-foreground cursor-pointer text-xs font-medium transition"
            >
              Retake or pick different image
            </button>
          </div>
        </div>
      </div>

      <!-- Verified Specialists Section -->
      <div class="mt-14 sm:mt-18">
        <LandingPageDoctorShowcase variant="minimal" />
      </div>

      <!-- Trust Footer features -->
      <div class="mt-16 grid grid-cols-1 gap-6 sm:grid-cols-3">
        <div
          class="border-border/80 bg-card flex items-start gap-3.5 rounded-2xl border p-5 shadow-xs transition-all hover:shadow-sm"
        >
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-600"
          >
            <Icon
              name="lucide:shield-check"
              class="h-5 w-5"
            />
          </div>
          <div>
            <h4 class="text-foreground text-sm font-bold">Private & Confidential</h4>
            <p class="text-muted-foreground mt-1 text-xs leading-relaxed">
              Photos analyzed in encrypted sandboxes with zero tracking or advertising.
            </p>
          </div>
        </div>

        <div
          class="border-border/80 bg-card flex items-start gap-3.5 rounded-2xl border p-5 shadow-xs transition-all hover:shadow-sm"
        >
          <div
            class="border-primary/20 bg-primary/10 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
          >
            <Icon
              name="lucide:brain"
              class="h-5 w-5"
            />
          </div>
          <div>
            <h4 class="text-foreground text-sm font-bold">Clinical AI Models</h4>
            <p class="text-muted-foreground mt-1 text-xs leading-relaxed">
              Trained on thousands of certified dermatological cases for top accuracy.
            </p>
          </div>
        </div>

        <div
          class="border-border/80 bg-card flex items-start gap-3.5 rounded-2xl border p-5 shadow-xs transition-all hover:shadow-sm"
        >
          <div
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-purple-100 bg-purple-50 text-purple-600"
          >
            <Icon
              name="lucide:user-check"
              class="h-5 w-5"
            />
          </div>
          <div>
            <h4 class="text-foreground text-sm font-bold">Direct Doctor Access</h4>
            <p class="text-muted-foreground mt-1 text-xs leading-relaxed">
              Easily connect with licensed specialists for confirmed treatments.
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
