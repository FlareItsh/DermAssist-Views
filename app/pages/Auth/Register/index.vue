<script setup lang="ts">
  import { authService } from '~/api/auth/AuthService'
  import { userService } from '~/api/user/UserService'
  import { scanQuotaService } from '~/api/scanQuota/ScanQuotaService'
  import { conversationService } from '~/api/conversation/ConversationService'
  import { toast } from 'vue-sonner'
  import { resolveApiBase } from '~/utils/resolveApiBase'
  import { useDoctorIntent } from '~/composables/useDoctorIntent'
  definePageMeta({
    layout: 'auth-split-layout'
  })

  const { getDoctorIntent, clearDoctorIntent } = useDoctorIntent()
  const doctorIntent = computed(() => getDoctorIntent())

  // Types
  type Role = 'patient' | 'doctor'

  // State
  const currentStep = ref(1)
  const role = ref<Role>('patient')

  onMounted(() => {
    if (doctorIntent.value) {
      role.value = 'patient'
    }
  })
  const isGoogleOnboarding = ref(false)
  const verificationMode = ref<'upload' | 'camera'>('upload')
  const isCapturing = ref(false)
  const video = ref<HTMLVideoElement | null>(null)
  const canvas = ref<HTMLCanvasElement | null>(null)
  const stream = ref<MediaStream | null>(null)
  const uploadedFileName = ref<string>('')
  const uploadedFileSize = ref<string>('')
  const isDraggingOver = ref(false)

  const fileInput = ref<HTMLInputElement | null>(null)

  const form = reactive({
    firstName: '',
    middleName: '', // Added elective middle name
    lastName: '',
    email: '',
    password: '',
    password_confirmation: '',
    prcNumber: '',
    idPhoto: null as string | null // Base64 encoded captured photo
  })

  watch(
    () => form.prcNumber,
    newVal => {
      if (newVal) {
        const sanitized = newVal.replace(/\D/g, '').slice(0, 7)
        if (sanitized !== newVal) {
          form.prcNumber = sanitized
        }
      }
    }
  )

  const errors = reactive({
    firstName: '',
    middleName: '',
    lastName: '',
    email: '',
    password: '',
    password_confirmation: '',
    role: '',
    prcNumber: '',
    idPhoto: '',
    general: ''
  })

  const isLoading = ref(false)
  const agreeToTerms = ref(false)
  const consentDataset = ref(false)
  const showTermsModal = ref(false)
  const termsInitialTab = ref<'terms' | 'privacy'>('terms')
  const showDatasetInfo = ref(false)

  const toggleDatasetInfo = () => {
    showDatasetInfo.value = !showDatasetInfo.value
  }

  const openTermsModal = (tab: 'terms' | 'privacy') => {
    termsInitialTab.value = tab
    showTermsModal.value = true
  }

  const handleAcceptTerms = () => {
    agreeToTerms.value = true
    showTermsModal.value = false
  }

  const touched = reactive({
    firstName: false,
    middleName: false,
    lastName: false,
    email: false,
    password: false,
    password_confirmation: false,
    role: false,
    prcNumber: false,
    idPhoto: false
  })

  const markTouched = (field: keyof typeof touched) => {
    touched[field] = true
  }

  let debounceTimeout: any = null

  const passwordCriteria = computed(() => {
    const p = form.password || ''
    return {
      minLength: p.length >= 8,
      hasUpper: /[A-Z]/.test(p),
      hasLower: /[a-z]/.test(p),
      hasNumber: /[0-9]/.test(p),
      hasSpecial: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(p)
    }
  })

  const isPasswordStrong = computed(() => {
    const c = passwordCriteria.value
    return c.minLength && c.hasUpper && c.hasLower && c.hasNumber && c.hasSpecial
  })

  const sanitizeForm = () => {
    form.firstName = (form.firstName || '').trim().replace(/\s+/g, ' ')
    if (form.middleName) form.middleName = form.middleName.trim().replace(/\s+/g, ' ')
    form.lastName = (form.lastName || '').trim().replace(/\s+/g, ' ')
    form.email = (form.email || '').trim().toLowerCase()
  }

  const validateField = (field: string, immediate = false) => {
    if (!touched[field as keyof typeof touched]) return

    const runValidation = () => {
      switch (field) {
        case 'firstName': {
          const fn = form.firstName?.trim()
          if (!fn) errors.firstName = 'First name is required'
          else if (fn.length < 2) errors.firstName = 'First name must be at least 2 characters'
          else if (fn.length > 50) errors.firstName = 'Max 50 characters'
          else if (!/^[\p{L}\s\-'.]+$/u.test(fn))
            errors.firstName = 'Letters, spaces, hyphens, and apostrophes only'
          else errors.firstName = ''
          break
        }
        case 'lastName': {
          const ln = form.lastName?.trim()
          if (!ln) errors.lastName = 'Last name is required'
          else if (ln.length < 2) errors.lastName = 'Last name must be at least 2 characters'
          else if (ln.length > 50) errors.lastName = 'Max 50 characters'
          else if (!/^[\p{L}\s\-'.]+$/u.test(ln))
            errors.lastName = 'Letters, spaces, hyphens, and apostrophes only'
          else errors.lastName = ''
          break
        }
        case 'middleName': {
          const mn = form.middleName?.trim()
          if (mn && mn.length > 50) errors.middleName = 'Max 50 characters'
          else if (mn && !/^[\p{L}\s\-'.]+$/u.test(mn))
            errors.middleName = 'Letters, spaces, hyphens, and apostrophes only'
          else errors.middleName = ''
          break
        }
        case 'email': {
          const em = form.email?.trim()
          if (!em) errors.email = 'Email address is required'
          else if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(em))
            errors.email = 'Please enter a valid email address'
          else if (em.length > 255) errors.email = 'Max 255 characters'
          else errors.email = ''
          break
        }
        case 'password':
          if (!form.password) errors.password = 'Password is required'
          else if (form.password.length < 8) errors.password = 'Minimum 8 characters'
          else if (!isPasswordStrong.value)
            errors.password = 'Must meet all password criteria below'
          else errors.password = ''
          if (touched.password_confirmation) validateField('password_confirmation', true)
          break
        case 'password_confirmation':
          if (!form.password_confirmation)
            errors.password_confirmation = 'Please confirm your password'
          else if (form.password_confirmation !== form.password)
            errors.password_confirmation = 'Passwords do not match'
          else errors.password_confirmation = ''
          break
        case 'prcNumber':
          if (role.value === 'doctor') {
            if (!form.prcNumber) errors.prcNumber = 'PRC Number is required'
            else if (!/^\d{7}$/.test(form.prcNumber))
              errors.prcNumber = 'PRC Number must be exactly 7 digits'
            else errors.prcNumber = ''
          } else {
            errors.prcNumber = ''
          }
          break
        case 'idPhoto':
          if (role.value === 'doctor' && !form.idPhoto) errors.idPhoto = 'ID Photo is required'
          else errors.idPhoto = ''
          break
      }
    }

    if (immediate) {
      runValidation()
    } else {
      if (debounceTimeout) clearTimeout(debounceTimeout)
      debounceTimeout = setTimeout(runValidation, 500)
    }
  }

  // Watchers for Live Validation
  watch(
    () => form.firstName,
    newVal => {
      if (newVal) {
        const sanitized = newVal.replace(/[0-9]/g, '')
        if (sanitized !== newVal) form.firstName = sanitized
      }
      errors.firstName = ''
      validateField('firstName')
    }
  )
  watch(
    () => form.lastName,
    newVal => {
      if (newVal) {
        const sanitized = newVal.replace(/[0-9]/g, '')
        if (sanitized !== newVal) form.lastName = sanitized
      }
      errors.lastName = ''
      validateField('lastName')
    }
  )
  watch(
    () => form.middleName,
    newVal => {
      if (newVal) {
        const sanitized = newVal.replace(/[0-9]/g, '')
        if (sanitized !== newVal) form.middleName = sanitized
      }
      errors.middleName = ''
      validateField('middleName')
    }
  )
  watch(
    () => form.email,
    () => {
      errors.email = ''
      validateField('email')
    }
  )
  watch(
    () => form.password,
    () => {
      errors.password = ''
      validateField('password')
    }
  )
  watch(
    () => form.password_confirmation,
    () => {
      errors.password_confirmation = ''
      validateField('password_confirmation')
    }
  )
  watch(
    () => form.prcNumber,
    () => {
      errors.prcNumber = ''
      validateField('prcNumber')
    }
  )
  watch(
    () => form.idPhoto,
    () => {
      errors.idPhoto = ''
      validateField('idPhoto')
    }
  )
  watch(role, () => {
    if (role.value === 'doctor') {
      validateField('prcNumber', true)
      validateField('idPhoto', true)
    } else {
      errors.prcNumber = ''
      errors.idPhoto = ''
    }
  })

  // Validation
  const isStep1Valid = computed(() => {
    return (
      agreeToTerms.value &&
      form.firstName?.trim().length >= 2 &&
      form.lastName?.trim().length >= 2 &&
      form.email?.trim() &&
      form.password &&
      form.password === form.password_confirmation &&
      isPasswordStrong.value &&
      !errors.firstName &&
      !errors.lastName &&
      !errors.middleName &&
      !errors.email &&
      !errors.password &&
      !errors.password_confirmation
    )
  })

  const isStep2Valid = computed(() => {
    return (
      /^\d{7}$/.test(form.prcNumber) &&
      form.idPhoto !== null &&
      !errors.prcNumber &&
      !errors.idPhoto
    )
  })

  // Methods
  const nextStep = () => {
    if (currentStep.value === 1) {
      // Force immediate validation for all Step 1 fields
      Object.keys(touched).forEach(key => {
        if (
          [
            'firstName',
            'middleName',
            'lastName',
            'email',
            'password',
            'password_confirmation'
          ].includes(key)
        ) {
          touched[key as keyof typeof touched] = true
          validateField(key, true)
        }
      })

      if (!agreeToTerms.value) {
        toast.warning('Please review and agree to the Terms and Conditions to proceed.')
        return
      }

      if (!isStep1Valid.value) return

      if (role.value === 'doctor') {
        currentStep.value = 2
      } else {
        handleRegister()
      }
    }
  }

  const prevStep = () => {
    if (currentStep.value > 1) {
      currentStep.value--
      stopCamera()
    }
  }

  const showSkipConfirmModal = ref(false)

  const handleStep2Click = () => {
    if (!form.idPhoto) {
      showSkipConfirmModal.value = true
      return
    }

    if (!/^\d{7}$/.test(form.prcNumber)) {
      touched.prcNumber = true
      validateField('prcNumber', true)
      toast.error('Please enter a valid 7-digit PRC License Number.')
      return
    }

    handleRegister(false)
  }

  const confirmSkipRegistration = () => {
    showSkipConfirmModal.value = false
    handleRegister(true)
  }

  const cancelSkipModal = () => {
    showSkipConfirmModal.value = false
  }

  const handleRegister = async (allowSkip = false) => {
    if (debounceTimeout) clearTimeout(debounceTimeout)

    // Final Validation check
    Object.keys(touched).forEach(key => {
      touched[key as keyof typeof touched] = true
      validateField(key, true)
    })

    if (!agreeToTerms.value && !isGoogleOnboarding.value) {
      toast.warning('Please agree to the Terms and Conditions and Privacy Policy.')
      return
    }

    if (currentStep.value === 1 && !isStep1Valid.value) return

    if (currentStep.value === 2 && !allowSkip && !isStep2Valid.value) {
      toast.error('Please provide both your PRC Number and ID Photo, or skip for now.')
      return
    }

    // Reset errors from previous attempt
    errors.general = ''
    isLoading.value = true

    try {
      const { token: authToken, uuid: userUuid } = useAuth()

      // Case A: Doctor onboarding via Google completing or skipping Step 2
      if (
        isGoogleOnboarding.value ||
        (authToken.value && userUuid.value && currentStep.value === 2)
      ) {
        if (allowSkip) {
          toast.info(
            'PRC verification skipped for now. You can upload it anytime in your Profile Settings.'
          )
          await navigateTo('/doctor')
          return
        }

        const updatedRes = await userService.update(userUuid.value as string, {
          prcNumber: form.prcNumber,
          idPhoto: form.idPhoto
        })
        const updatedUser = updatedRes?.data || updatedRes
        if (updatedUser?.uuid) {
          useState<any>('auth_user', () => null).value = updatedUser
        }

        toast.success(
          'PRC details submitted successfully! Your account credentials will be reviewed by an administrator.'
        )
        await navigateTo('/doctor')
        return
      }

      // Case B: Standard Registration flow
      sanitizeForm()
      const { deviceId, isAccepted } = useDeviceIdentifier()

      const payload: any = {
        role: role.value,
        consent_dataset: role.value === 'patient' ? consentDataset.value : false,
        agree_to_terms: agreeToTerms.value,
        device_token: deviceId.value,
        cookies_accepted: isAccepted.value,
        ...form
      }

      if (allowSkip && role.value === 'doctor') {
        payload.prcNumber = null
        payload.idPhoto = null
      }

      const response = await authService.register(payload)

      if (response.token) {
        // Set the auth token cookie
        const tokenCookie = useCookie('auth_token', {
          maxAge: 60 * 60 * 24 * 7,
          path: '/'
        })
        tokenCookie.value = response.token

        const userData = (response.user as any)?.data || response.user
        useState<any>('auth_user', () => null).value = userData
        const rawRole = userData?.role?.slug || userData?.role || role.value || 'patient'
        const baseRole = String(rawRole).split('/')[0].toLowerCase() || 'patient'

        if (import.meta.client && userData?.uuid) {
          localStorage.setItem(`da_pending_terms_reminder_${userData.uuid}`, '1')
        }

        if (userData?.account_status === 'pending_verification') {
          toast.info(
            'Account created! Please check your email to verify your account within 48 hours.'
          )
        } else {
          toast.success('Registration successful!')
        }

        const route = useRoute()
        const guestTokenCookie = useCookie<string | null>('da_guest_token')
        let claimToken = (route.query.claim_scan as string) || guestTokenCookie.value
        if (!claimToken && import.meta.client) {
          try {
            const stored = localStorage.getItem('da_guest_scan_result')
            if (stored) {
              claimToken = JSON.parse(stored)?.guest_token || null
            }
          } catch (_) {}
        }

        let targetUrl = `/${baseRole}`

        if (claimToken && baseRole === 'patient') {
          try {
            const claimRes = await scanQuotaService.claimGuestScan(claimToken)
            guestTokenCookie.value = null
            if (import.meta.client) {
              try {
                localStorage.removeItem('da_guest_scan_result')
              } catch (_) {}
            }
            if (claimRes?.data?.uuid) {
              const claimedUuid = claimRes.data.uuid
              const intent = getDoctorIntent()

              if (intent?.doctorUuid) {
                clearDoctorIntent()
                if (intent.action === 'message') {
                  try {
                    const convRes = await conversationService.create({
                      doctor_id: intent.doctorUuid
                    })
                    const convUuid =
                      convRes?.data?.id || convRes?.id || convRes?.data?.uuid || convRes?.uuid
                    if (convUuid) {
                      await conversationService.sendMessage(
                        convUuid,
                        `[SCAN_RESULT:${claimedUuid}]`
                      )
                      toast.success(
                        `Scan unlocked & shared with Dr. ${intent.doctorName || 'Doctor'}!`
                      )
                      targetUrl = `/Patient/Messages/${convUuid}`
                    } else {
                      targetUrl = '/Patient/Messages'
                    }
                  } catch (convErr) {
                    console.error('Failed to auto-open conversation:', convErr)
                    targetUrl = `/Patient/Scan/SelectDoctor?diagnosis_uuid=${claimedUuid}`
                  }
                } else {
                  toast.success('Your guest scan has been claimed and unlocked!')
                  targetUrl = `/Patient/Appointments?doctor=${intent.doctorUuid}&book=true&diagnosis_uuid=${claimedUuid}`
                }
              } else {
                toast.success('Scan recovered and unlocked! Choose a dermatologist to consult.')
                targetUrl = `/Patient/Scan/SelectDoctor?diagnosis_uuid=${claimedUuid}`
              }
            }
          } catch (e) {
            console.error('Failed to claim guest scan:', e)
          }
        } else if (baseRole === 'patient') {
          const intent = getDoctorIntent()
          const queryDiag = (route.query.diagnosis_uuid as string) || (route.query.diagnosis as string) || ''
          const targetDiag = intent?.diagnosisUuid || queryDiag
          const diagQ = targetDiag ? `&diagnosis_uuid=${targetDiag}` : ''
          if (intent?.doctorUuid) {
            clearDoctorIntent()
            if (intent.action === 'message') {
              targetUrl = `/Patient/Appointments?doctor=${intent.doctorUuid}&chat=true${diagQ}`
            } else {
              targetUrl = `/Patient/Appointments?doctor=${intent.doctorUuid}&book=true${diagQ}`
            }
          } else if (targetDiag) {
            targetUrl = `/Patient/Scan/SelectDoctor?diagnosis_uuid=${targetDiag}`
          }
        }

        if (import.meta.client) {
          window.location.href = targetUrl
        } else {
          await navigateTo(targetUrl)
        }
      }
    } catch (err: any) {
      console.error('Registration Error:', err)

      if (err.status === 422 || err.statusCode === 422 || err.response?.status === 422) {
        const validationErrors = err.data?.errors || err.response?._data?.errors || {}
        // Map backend snake_case errors to frontend camelCase keys
        Object.keys(validationErrors).forEach(key => {
          if (key === 'first_name' || key === 'firstName')
            errors.firstName = validationErrors[key][0]
          else if (key === 'middle_name' || key === 'middleName')
            errors.middleName = validationErrors[key][0]
          else if (key === 'last_name' || key === 'lastName')
            errors.lastName = validationErrors[key][0]
          else if (key === 'password_confirmation')
            errors.password_confirmation = validationErrors[key][0]
          else if (key === 'email') errors.email = validationErrors[key][0]
          else if (key in errors) (errors as any)[key] = validationErrors[key][0]
        })
        if (err.data?.message && !Object.keys(validationErrors).length) {
          errors.general = err.data.message
        }
      } else {
        errors.general =
          err.data?.message || err.message || 'Registration failed. Please try again.'
      }
    } finally {
      isLoading.value = false
    }
  }

  const setVerificationMode = (mode: 'upload' | 'camera') => {
    verificationMode.value = mode
    if (mode === 'camera') {
      startCamera()
    } else {
      stopCamera()
    }
  }

  // Camera Methods
  const startCamera = async () => {
    isCapturing.value = true
    try {
      try {
        stream.value = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }
        })
      } catch {
        stream.value = await navigator.mediaDevices.getUserMedia({ video: true })
      }
      if (video.value) {
        video.value.srcObject = stream.value
      }
    } catch (err) {
      console.error('Error accessing camera:', err)
      toast.error('Could not access camera. Please check camera permissions in your browser.')
      isCapturing.value = false
      verificationMode.value = 'upload'
    }
  }

  const stopCamera = () => {
    if (stream.value) {
      stream.value.getTracks().forEach(track => track.stop())
      stream.value = null
    }
    if (video.value) {
      video.value.srcObject = null
    }
    isCapturing.value = false
  }

  const capturePhoto = () => {
    if (video.value && canvas.value) {
      const context = canvas.value.getContext('2d')
      if (context) {
        // Set canvas dimensions to match video
        canvas.value.width = video.value.videoWidth
        canvas.value.height = video.value.videoHeight
        context.drawImage(video.value, 0, 0, canvas.value.width, canvas.value.height)
        form.idPhoto = canvas.value.toDataURL('image/png')
        uploadedFileName.value = `camera_capture_${Date.now()}.png`
        uploadedFileSize.value = 'Captured via Camera'
        markTouched('idPhoto')
        stopCamera()
      }
    }
  }

  const processFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (PNG, JPG, WebP).')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size exceeds 10MB limit.')
      return
    }

    uploadedFileName.value = file.name
    const sizeInKb = Math.round(file.size / 1024)
    uploadedFileSize.value =
      sizeInKb > 1024 ? `${(sizeInKb / 1024).toFixed(1)} MB` : `${sizeInKb} KB`

    const reader = new FileReader()
    reader.onload = e => {
      form.idPhoto = e.target?.result as string
      markTouched('idPhoto')
    }
    reader.readAsDataURL(file)
  }

  const handleFileUpload = (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (file) {
      processFile(file)
    }
  }

  const handleFileDrop = (event: DragEvent) => {
    isDraggingOver.value = false
    const file = event.dataTransfer?.files?.[0]
    if (file) {
      processFile(file)
    }
  }

  const removePhoto = () => {
    form.idPhoto = null
    uploadedFileName.value = ''
    uploadedFileSize.value = ''
    if (fileInput.value) {
      fileInput.value.value = ''
    }
    stopCamera()
  }

  const config = useRuntimeConfig()
  const route = useRoute()

  const registerWithGoogle = () => {
    const apiBase = resolveApiBase(config.public.apiBase)
    window.location.href = `${apiBase}/auth/google/redirect?role=${role.value}`
  }

  onMounted(() => {
    const stepParam = route.query.step as string
    const roleParam = route.query.role as Role
    const sourceParam = route.query.source as string

    if (roleParam === 'doctor') {
      role.value = 'doctor'
    }
    if (stepParam === '2') {
      role.value = 'doctor'
      currentStep.value = 2
      if (sourceParam === 'google') {
        isGoogleOnboarding.value = true
        agreeToTerms.value = true
        toast.info(
          'Google account verified! Please upload your PRC credentials to finish onboarding.'
        )
      }
    }
  })

  onUnmounted(() => {
    stopCamera()
  })
</script>

<template>
  <div
    class="custom-scrollbar flex h-full flex-col overflow-y-auto px-4 pt-5 pb-6 sm:px-8 sm:pt-6 sm:pb-6"
  >
    <!-- Header/Logo Area -->
    <div class="mt-1 mb-2 flex flex-col items-center text-center sm:mt-2">
      <NuxtLink to="/">
        <NuxtImg
          src="/DA_Logo.png"
          class="h-10 object-contain sm:h-11"
        />
      </NuxtLink>
    </div>

    <!-- Progress Indicator -->
    <div
      v-if="role === 'doctor'"
      class="mx-auto mb-3 flex w-full max-w-xl items-center justify-between px-4 transition-all duration-300"
    >
      <div
        class="flex items-center gap-2"
        :class="currentStep >= 1 ? 'text-primary' : 'text-foreground/30'"
      >
        <div
          class="flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold shadow-xs transition-all"
          :class="
            currentStep >= 1
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-foreground/20 text-foreground/40'
          "
        >
          1
        </div>
        <span class="text-xs font-semibold">Account Info</span>
      </div>

      <div class="bg-foreground/10 mx-3 h-[2px] flex-1 overflow-hidden rounded-full">
        <div
          class="bg-primary h-full rounded-full transition-all duration-500"
          :style="{ width: currentStep > 1 ? '100%' : '0%' }"
        ></div>
      </div>

      <div
        class="flex items-center gap-2"
        :class="currentStep === 2 ? 'text-primary' : 'text-foreground/40'"
      >
        <div
          class="flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold shadow-xs transition-all"
          :class="
            currentStep === 2
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-foreground/20 text-foreground/40'
          "
        >
          2
        </div>
        <span class="text-xs font-semibold">Verification</span>
      </div>
    </div>

    <!-- Step Transitions -->
    <div class="relative mx-auto w-full max-w-xl">
      <transition
        mode="out-in"
        enter-active-class="transition duration-300 ease-out"
        enter-from-class="transform translate-x-8 opacity-0"
        enter-to-class="transform translate-x-0 opacity-100"
        leave-active-class="transition duration-200 ease-in"
        leave-from-class="transform translate-x-0 opacity-100"
        leave-to-class="transform -translate-x-8 opacity-0"
      >
        <!-- Step 1: Basic Information -->
        <div
          v-if="currentStep === 1"
          key="step1"
          class="flex w-full flex-col gap-2"
        >
          <div class="mb-1.5 text-center">
            <h1 class="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
              Create your account
            </h1>
            <p class="text-foreground/60 mt-0.5 text-xs">
              Choose your role and fill in your details.
            </p>
          </div>

          <!-- General Error -->
          <div
            v-if="errors.general"
            class="bg-destructive/10 text-destructive rounded-xl p-2.5 text-center text-xs font-medium"
          >
            {{ errors.general }}
          </div>

          <!-- Doctor Consultation Intent Banner -->
          <div
            v-if="doctorIntent"
            class="border-primary/20 bg-primary/5 text-foreground my-1 flex w-full items-center gap-3 rounded-xl border p-2.5 text-xs shadow-xs"
          >
            <div
              class="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg"
            >
              <Icon
                :name="
                  doctorIntent.action === 'message'
                    ? 'lucide:message-circle'
                    : 'lucide:calendar-plus'
                "
                class="size-4"
              />
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-foreground font-bold">
                {{ doctorIntent.action === 'message' ? 'Send a Message' : 'Book an Appointment' }}
              </p>
              <p class="text-muted-foreground mt-0.5 truncate text-[11px]">
                Register to continue with
                <strong class="text-foreground font-semibold">{{ doctorIntent.doctorName }}</strong>
              </p>
            </div>
          </div>

          <!-- Role Selection -->
          <div class="mb-1.5 grid grid-cols-2 gap-2">
            <AppButton
              variant="unstyled"
              size="unstyled"
              rounded="unstyled"
              @click="role = 'patient'"
              :disabled="isLoading"
              type="button"
              class="group relative flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 p-2 text-left transition-all duration-200"
              :class="
                role === 'patient'
                  ? 'border-primary bg-primary/5 shadow-primary/10 ring-primary/20 shadow-xs ring-2'
                  : 'border-border/70 hover:border-primary/40 bg-card/50 hover:bg-muted/30'
              "
            >
              <!-- Selected Checkmark Pill -->
              <div
                v-if="role === 'patient'"
                class="bg-primary text-primary-foreground absolute top-1.5 right-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full shadow-xs"
              >
                <Icon
                  name="lucide:check"
                  class="h-2 w-2 stroke-[3]"
                />
              </div>

              <div
                class="flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-200"
                :class="
                  role === 'patient'
                    ? 'bg-primary shadow-primary/30 scale-105 text-white shadow-xs'
                    : 'bg-muted/80 text-foreground/50 group-hover:bg-primary/10 group-hover:text-primary'
                "
              >
                <Icon
                  name="lucide:user"
                  class="h-4 w-4"
                />
              </div>
              <div class="text-center">
                <p
                  class="text-xs font-bold transition-colors"
                  :class="role === 'patient' ? 'text-primary' : 'text-foreground'"
                >
                  Patient
                </p>
                <p class="text-foreground/60 text-xs font-medium">Seeking consultation</p>
              </div>
            </AppButton>

            <AppButton
              variant="unstyled"
              size="unstyled"
              rounded="unstyled"
              @click="role = 'doctor'"
              :disabled="isLoading"
              type="button"
              class="group relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 p-2.5 text-left transition-all duration-200"
              :class="
                role === 'doctor'
                  ? 'border-primary bg-primary/5 shadow-primary/10 ring-primary/20 shadow-xs ring-2'
                  : 'border-border/70 hover:border-primary/40 bg-card/50 hover:bg-muted/30'
              "
            >
              <!-- Selected Checkmark Pill -->
              <div
                v-if="role === 'doctor'"
                class="bg-primary text-primary-foreground absolute top-2 right-2 flex h-3.5 w-3.5 items-center justify-center rounded-full shadow-xs"
              >
                <Icon
                  name="lucide:check"
                  class="h-2 w-2 stroke-[3]"
                />
              </div>

              <div
                class="flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-200"
                :class="
                  role === 'doctor'
                    ? 'bg-primary shadow-primary/30 scale-105 text-white shadow-xs'
                    : 'bg-muted/80 text-foreground/50 group-hover:bg-primary/10 group-hover:text-primary'
                "
              >
                <Icon
                  name="lucide:stethoscope"
                  class="h-4 w-4"
                />
              </div>
              <div class="text-center">
                <p
                  class="text-xs font-bold transition-colors"
                  :class="role === 'doctor' ? 'text-primary' : 'text-foreground'"
                >
                  Dermatologist
                </p>
                <p class="text-foreground/60 text-xs font-medium">Licensed Dermatologist</p>
              </div>
            </AppButton>
          </div>

          <!-- Name Fields: First Name, Middle Name, Last Name (Responsive 3 Columns) -->
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <AuthInput
              id="first-name"
              v-model="form.firstName"
              label="First Name"
              :only-letters="true"
              :error="errors.firstName"
              @blur="markTouched('firstName')"
              @input="markTouched('firstName')"
            />
            <AuthInput
              id="middle-name"
              v-model="form.middleName"
              label="Middle Name"
              :optional="true"
              :only-letters="true"
              :error="errors.middleName"
              @blur="markTouched('middleName')"
              @input="markTouched('middleName')"
            />
            <AuthInput
              id="last-name"
              v-model="form.lastName"
              label="Last Name"
              :only-letters="true"
              :error="errors.lastName"
              @blur="markTouched('lastName')"
              @input="markTouched('lastName')"
            />
          </div>

          <AuthInput
            id="email"
            v-model="form.email"
            label="Email Address"
            type="email"
            :error="errors.email"
            @blur="markTouched('email')"
            @input="markTouched('email')"
          />

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <AuthInput
              id="password"
              v-model="form.password"
              label="Password"
              type="password"
              :error="errors.password"
              @blur="markTouched('password')"
              @input="markTouched('password')"
            />
            <AuthInput
              id="confirm-password"
              v-model="form.password_confirmation"
              label="Confirm"
              type="password"
              :error="errors.password_confirmation"
              @blur="markTouched('password_confirmation')"
              @input="markTouched('password_confirmation')"
            />
          </div>

          <!-- Password Requirements Checklist -->
          <div
            v-if="form.password || touched.password"
            class="bg-muted/30 border-border/50 rounded-xl border p-2.5 transition-all"
          >
            <p class="text-foreground/70 mb-1.5 text-[11px] font-medium">Password Requirements:</p>
            <div class="grid grid-cols-2 gap-1.5 text-[11px]">
              <div
                class="flex items-center gap-1.5 transition-colors"
                :class="
                  passwordCriteria.minLength
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                "
              >
                <Icon
                  :name="passwordCriteria.minLength ? 'lucide:check-circle-2' : 'lucide:circle'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <span>At least 8 characters</span>
              </div>
              <div
                class="flex items-center gap-1.5 transition-colors"
                :class="
                  passwordCriteria.hasUpper
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                "
              >
                <Icon
                  :name="passwordCriteria.hasUpper ? 'lucide:check-circle-2' : 'lucide:circle'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <span>One uppercase letter</span>
              </div>
              <div
                class="flex items-center gap-1.5 transition-colors"
                :class="
                  passwordCriteria.hasLower
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                "
              >
                <Icon
                  :name="passwordCriteria.hasLower ? 'lucide:check-circle-2' : 'lucide:circle'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <span>One lowercase letter</span>
              </div>
              <div
                class="flex items-center gap-1.5 transition-colors"
                :class="
                  passwordCriteria.hasNumber
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                "
              >
                <Icon
                  :name="passwordCriteria.hasNumber ? 'lucide:check-circle-2' : 'lucide:circle'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <span>One number (0-9)</span>
              </div>
              <div
                class="col-span-2 flex items-center gap-1.5 transition-colors"
                :class="
                  passwordCriteria.hasSpecial
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-muted-foreground'
                "
              >
                <Icon
                  :name="passwordCriteria.hasSpecial ? 'lucide:check-circle-2' : 'lucide:circle'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <span>One special symbol (!@#$%^&*...)</span>
              </div>
            </div>
          </div>

          <!-- Terms and Conditions Agreement Checkbox -->
          <div
            class="border-border/50 bg-muted/20 mt-1.5 flex items-start gap-2 rounded-xl border p-2"
          >
            <input
              id="agree-terms"
              v-model="agreeToTerms"
              type="checkbox"
              class="accent-primary border-border mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer rounded"
            />
            <label
              for="agree-terms"
              class="text-foreground/75 cursor-pointer text-[11px] leading-relaxed select-none sm:text-xs"
            >
              I have read and agree to the
              <button
                type="button"
                class="text-primary cursor-pointer font-semibold underline underline-offset-2 hover:opacity-80"
                @click.stop="openTermsModal('terms')"
              >
                Terms and Conditions
              </button>
              and
              <button
                type="button"
                class="text-primary cursor-pointer font-semibold underline underline-offset-2 hover:opacity-80"
                @click.stop="openTermsModal('privacy')"
              >
                Privacy Policy</button
              >.
            </label>
          </div>

          <!-- Optional AI Retraining Dataset Contribution Checkbox (Patients) -->
          <div
            v-if="role === 'patient'"
            class="border-primary/20 bg-primary/5 mt-1.5 rounded-xl border p-2 transition-all"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <input
                  id="agree-dataset"
                  v-model="consentDataset"
                  type="checkbox"
                  class="accent-primary border-primary/30 h-3.5 w-3.5 shrink-0 cursor-pointer rounded"
                />
                <label
                  for="agree-dataset"
                  class="text-foreground cursor-pointer text-xs font-medium select-none"
                >
                  Optional: AI Retraining Dataset Contribution
                </label>
              </div>
              <button
                type="button"
                class="text-primary hover:text-primary/80 flex cursor-pointer items-center gap-1 text-[11px] font-medium transition-colors"
                @click="toggleDatasetInfo"
              >
                <span>{{ showDatasetInfo ? 'Hide details' : 'Learn more' }}</span>
                <Icon
                  :name="showDatasetInfo ? 'lucide:chevron-up' : 'lucide:chevron-down'"
                  class="h-3 w-3"
                />
              </button>
            </div>
            <transition
              enter-active-class="transition duration-150 ease-out"
              enter-from-class="transform opacity-0 -translate-y-1"
              enter-to-class="transform opacity-100 translate-y-0"
              leave-active-class="transition duration-100 ease-in"
              leave-from-class="transform opacity-100 translate-y-0"
              leave-to-class="transform opacity-0 -translate-y-1"
            >
              <p
                v-if="showDatasetInfo"
                class="text-muted-foreground mt-1.5 pl-5.5 text-[10px] leading-relaxed"
              >
                I consent to contributing my anonymized clinical scan images to help study and
                improve the DermAssist AI model. You can change this preference anytime in your
                profile.
              </p>
            </transition>
          </div>

          <AppButton
            @click="nextStep"
            block
            class="mt-2"
            :loading="isLoading"
            :disabled="!isStep1Valid || isLoading"
          >
            <span>{{
              role === 'doctor' ? 'Next' : isLoading ? 'Creating Account...' : 'Create Account'
            }}</span>
            <template
              #trailing
              v-if="!isLoading"
            >
              <Icon
                :name="role === 'doctor' ? 'lucide:chevron-right' : 'lucide:arrow-right'"
                class="h-5 w-5"
              />
            </template>
          </AppButton>

          <div class="relative my-1.5 flex items-center justify-center">
            <div class="border-border/60 absolute inset-0 flex items-center">
              <div class="border-border/60 w-full border-t" />
            </div>
            <span
              class="bg-card text-muted-foreground relative px-3 text-[11px] tracking-wider uppercase"
            >
              Or continue with
            </span>
          </div>

          <button
            type="button"
            :disabled="isLoading"
            class="border-border/80 bg-background hover:bg-muted/50 text-foreground flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-xs transition-all hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            @click="registerWithGoogle"
          >
            <svg
              class="size-4 shrink-0"
              viewBox="0 0 24 24"
            >
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            Continue with Google
          </button>

          <div class="mt-2 text-center">
            <NuxtLink
              :to="{ path: '/auth/login', query: route.query }"
              class="text-foreground/60 hover:text-primary inline-flex items-center gap-1 text-[11px] transition-colors"
            >
              <span class="font-normal">Already have an account?</span>
              <span class="text-primary font-semibold hover:underline">Login</span>
            </NuxtLink>
          </div>
        </div>

        <!-- Step 2: Professional Verification (Doctor Only) -->
        <div
          v-else-if="currentStep === 2"
          key="step2"
          class="flex w-full flex-col gap-3"
        >
          <!-- Top Step Back Navigation -->
          <div class="flex items-center justify-between">
            <AppButton
              v-if="!isGoogleOnboarding"
              variant="ghost"
              size="sm"
              @click="prevStep"
              :disabled="isLoading"
              class="text-foreground/70 hover:text-foreground -ml-2 w-fit px-2!"
            >
              <template #leading>
                <Icon
                  name="lucide:arrow-left"
                  class="h-4 w-4"
                />
              </template>
              Back to Account Info
            </AppButton>
            <div
              v-else
              class="border-primary/20 bg-primary/10 text-primary flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
            >
              <Icon
                name="heroicons:check-circle-20-solid"
                class="size-4 text-emerald-500"
              />
              <span>Google Account Connected</span>
            </div>
            <span class="text-foreground/40 text-[11px] font-medium">Step 2 of 2</span>
          </div>

          <div class="text-center">
            <h1 class="text-foreground text-2xl font-bold tracking-tight sm:text-3xl">
              Dermatologist Verification
            </h1>
            <p class="text-foreground/60 mt-1 text-xs sm:text-sm">
              Verify your professional medical license to start dermatological consultations.
            </p>
          </div>

          <!-- PRC Input with format hint -->
          <div class="flex flex-col gap-1">
            <AuthInput
              id="prc-number"
              v-model="form.prcNumber"
              label="PRC Registration Number"
              placeholder="e.g. 1234567"
              maxlength="7"
              inputmode="numeric"
              pattern="[0-9]{7}"
              :only-digits="true"
              :error="errors.prcNumber"
              @blur="markTouched('prcNumber')"
              @input="markTouched('prcNumber')"
            />
            <p class="text-foreground/45 ml-1 flex items-center gap-1 text-[11px]">
              <Icon
                name="lucide:info"
                class="inline h-3 w-3 shrink-0"
              />
              Standard 7-digit Professional Regulation Commission ID
            </p>
          </div>

          <!-- Photo Verification Card Section -->
          <div class="flex flex-col gap-2.5">
            <div class="flex items-center justify-between px-1">
              <label class="text-foreground/80 text-xs font-semibold"
                >PRC ID Document / Photo</label
              >
              <span
                v-if="form.idPhoto"
                class="text-primary flex items-center gap-1 text-[11px] font-medium"
              >
                <Icon
                  name="lucide:check-circle-2"
                  class="h-3.5 w-3.5"
                />
                Document Attached
              </span>
            </div>

            <!-- Upload vs Camera Mode Switcher -->
            <div class="bg-muted/60 border-border/50 grid grid-cols-2 gap-1 rounded-xl border p-1">
              <button
                type="button"
                @click="setVerificationMode('upload')"
                class="flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all"
                :class="
                  verificationMode === 'upload'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-foreground/60 hover:text-foreground'
                "
              >
                <Icon
                  name="lucide:upload-cloud"
                  class="h-4 w-4"
                />
                <span>Upload Document</span>
              </button>

              <button
                type="button"
                @click="setVerificationMode('camera')"
                class="flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all"
                :class="
                  verificationMode === 'camera'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-foreground/60 hover:text-foreground'
                "
              >
                <Icon
                  name="lucide:camera"
                  class="h-4 w-4"
                />
                <span>Take Photo</span>
              </button>
            </div>

            <!-- MODE 1: Upload File Area -->
            <div v-if="verificationMode === 'upload'">
              <!-- Empty State / Dropzone -->
              <div
                v-if="!form.idPhoto"
                @dragover.prevent="isDraggingOver = true"
                @dragleave.prevent="isDraggingOver = false"
                @drop.prevent="handleFileDrop"
                @click="fileInput?.click()"
                class="group flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-all duration-200"
                :class="
                  isDraggingOver
                    ? 'border-primary bg-primary/10 scale-[1.01]'
                    : 'border-border/80 hover:border-primary/50 bg-card/40 hover:bg-muted/30'
                "
              >
                <div
                  class="bg-primary/10 text-primary flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-110"
                >
                  <Icon
                    name="lucide:upload-cloud"
                    class="h-6 w-6"
                  />
                </div>
                <div>
                  <p class="text-foreground text-sm font-semibold">
                    Click to browse or drag & drop ID photo
                  </p>
                  <p class="text-foreground/50 mt-0.5 text-[11px]">
                    Supports JPG, PNG, WebP (up to 10MB)
                  </p>
                </div>
              </div>

              <!-- Uploaded Preview Card -->
              <div
                v-else
                class="border-border/80 bg-card flex items-center gap-3.5 rounded-2xl border p-3.5 shadow-xs"
              >
                <div
                  class="bg-muted/40 border-border/50 h-16 w-20 shrink-0 overflow-hidden rounded-xl border"
                >
                  <img
                    :src="form.idPhoto"
                    alt="PRC ID Preview"
                    class="h-full w-full object-cover"
                  />
                </div>
                <div class="min-w-0 flex-1">
                  <p class="text-foreground truncate text-xs font-bold">
                    {{ uploadedFileName || 'PRC_ID_Document.png' }}
                  </p>
                  <p class="text-foreground/50 mt-0.5 text-[11px]">
                    {{ uploadedFileSize || 'Ready for verification' }}
                  </p>
                  <div class="mt-1 flex items-center gap-2">
                    <button
                      type="button"
                      @click="fileInput?.click()"
                      class="text-primary cursor-pointer text-[11px] font-semibold hover:underline"
                    >
                      Replace File
                    </button>
                    <span class="text-foreground/20 text-xs">•</span>
                    <button
                      type="button"
                      @click="removePhoto"
                      class="text-destructive cursor-pointer text-[11px] font-semibold hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- MODE 2: Camera Viewfinder Area -->
            <div v-else-if="verificationMode === 'camera'">
              <div
                class="border-border/80 relative flex aspect-video h-60 w-full items-center justify-center overflow-hidden rounded-2xl border bg-neutral-950 shadow-inner"
              >
                <!-- Live Camera Stream -->
                <video
                  v-show="isCapturing"
                  ref="video"
                  autoplay
                  playsinline
                  class="h-full w-full object-cover"
                ></video>

                <!-- Document ID Framing Overlay (Visible when capturing) -->
                <div
                  v-if="isCapturing"
                  class="pointer-events-none absolute inset-4 flex flex-col justify-between rounded-xl border border-white/30 p-2"
                >
                  <div class="flex justify-between">
                    <div class="h-4 w-4 border-t-2 border-l-2 border-white"></div>
                    <div class="h-4 w-4 border-t-2 border-r-2 border-white"></div>
                  </div>
                  <div class="text-center">
                    <span
                      class="rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-white/90 backdrop-blur-xs"
                    >
                      Align PRC ID within frame
                    </span>
                  </div>
                  <div class="flex justify-between">
                    <div class="h-4 w-4 border-b-2 border-l-2 border-white"></div>
                    <div class="h-4 w-4 border-r-2 border-b-2 border-white"></div>
                  </div>
                </div>

                <!-- Captured Preview in Camera Mode -->
                <img
                  v-if="form.idPhoto && !isCapturing"
                  :src="form.idPhoto"
                  alt="Captured ID"
                  class="h-full w-full object-contain p-2"
                />

                <!-- Camera Idle Placeholder -->
                <div
                  v-if="!form.idPhoto && !isCapturing"
                  class="text-foreground/50 flex flex-col items-center justify-center p-4 text-center"
                >
                  <div
                    class="bg-foreground/10 text-foreground/70 mb-2 flex h-12 w-12 items-center justify-center rounded-full"
                  >
                    <Icon
                      name="lucide:camera"
                      class="h-6 w-6"
                    />
                  </div>
                  <p class="text-foreground/80 text-xs font-semibold">Camera is inactive</p>
                  <p class="text-foreground/50 mt-0.5 text-[11px]">
                    Click below to start video stream
                  </p>
                </div>

                <!-- Camera Controls Bar -->
                <div
                  class="absolute inset-x-0 bottom-3 z-20 flex items-center justify-center gap-3 px-4"
                >
                  <AppButton
                    v-if="!isCapturing"
                    @click="startCamera"
                    type="button"
                    size="sm"
                    class="shadow-md"
                  >
                    <template #leading>
                      <Icon
                        name="lucide:camera"
                        class="h-4 w-4"
                      />
                    </template>
                    <span>{{ form.idPhoto ? 'Retake Photo' : 'Activate Camera' }}</span>
                  </AppButton>

                  <template v-if="isCapturing">
                    <!-- Shutter Button -->
                    <button
                      type="button"
                      @click="capturePhoto"
                      title="Take Snapshot"
                      class="group bg-primary relative flex h-14 w-14 cursor-pointer items-center justify-center rounded-full border-4 border-white shadow-xl transition-all duration-200 hover:scale-105 active:scale-95"
                    >
                      <Icon
                        name="lucide:camera"
                        class="h-6 w-6 text-white transition-transform group-hover:scale-110"
                      />
                    </button>

                    <AppButton
                      @click="stopCamera"
                      variant="outline"
                      size="sm"
                      class="border-white/30 bg-black/60 text-white backdrop-blur-xs hover:bg-black/80"
                    >
                      Cancel
                    </AppButton>
                  </template>
                </div>
              </div>
            </div>

            <!-- Hidden File Input -->
            <input
              ref="fileInput"
              type="file"
              class="hidden"
              accept="image/png,image/jpeg,image/webp"
              @change="handleFileUpload"
            />
          </div>

          <!-- Main Actions -->
          <div class="mt-2 flex flex-col gap-2.5">
            <AppButton
              block
              size="lg"
              :loading="isLoading"
              :disabled="isLoading"
              @click="handleStep2Click"
            >
              <span>{{ isLoading ? 'Completing Registration...' : 'Complete Registration' }}</span>
              <template
                #trailing
                v-if="!isLoading"
              >
                <Icon
                  name="lucide:arrow-right"
                  class="h-5 w-5"
                />
              </template>
            </AppButton>
          </div>

          <div class="mt-2 text-center">
            <span class="text-foreground/60 text-xs">Already have an account?</span>
            <NuxtLink
              :to="{ path: '/auth/login', query: route.query }"
              class="text-primary ml-1 text-xs font-semibold hover:underline"
            >
              Login
            </NuxtLink>
          </div>

          <!-- Hidden Canvas for capturing -->
          <canvas
            ref="canvas"
            class="hidden"
          ></canvas>
        </div>
      </transition>
    </div>

    <!-- Skip Verification Confirmation Modal -->
    <AppModalConfirmation
      v-model="showSkipConfirmModal"
      title="No PRC ID Document Attached"
      description="You haven't uploaded your PRC license ID photo. Would you like to skip this step for now and finish registration? You can upload your credentials anytime in Profile Settings, but your account will remain pending until verified by an administrator."
      icon="lucide:file-warning"
      icon-color="warning"
      confirm-text="Skip for Now"
      cancel-text="Upload Photo"
      confirm-variant="solid"
      :loading="isLoading"
      @confirm="confirmSkipRegistration"
      @cancel="cancelSkipModal"
    />

    <!-- Terms & Conditions / Privacy Policy Modal -->
    <AppModalTermsModal
      v-model="showTermsModal"
      :initial-tab="termsInitialTab"
      @accept="handleAcceptTerms"
    />
  </div>
</template>

<style scoped>
  .custom-scrollbar::-webkit-scrollbar {
    width: 6px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: rgba(var(--foreground), 0.1);
    border-radius: 10px;
  }
</style>
