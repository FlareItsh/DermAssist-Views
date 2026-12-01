<script setup lang="ts">
  import { computed, onMounted, ref, watch } from 'vue'
  import { $api } from '~/composables/useApi'
  import { DISEASE_DATABASE, COLOR_MAP } from '~/composables/useDiagnosis'
  import { useStorage } from '~/composables/useStorage'
  import { useDoctorSubscription } from '~/composables/useDoctorSubscription'
  import { recordService } from '~/api/record/RecordService'
  import { toast } from 'vue-sonner'
  import PdfExportUpgradeModal from '~/components/App/Modal/PdfExportUpgradeModal.vue'

  const props = defineProps<{
    record: any
    role?: 'doctor' | 'patient'
  }>()

  const emit = defineEmits(['close'])

  useModalLock().registerModal(computed(() => true))

  const { role: authRole } = useAuth()
  const userRole = computed(() => authRole.value || useCookie('user_role').value || '')
  const { getStorageUrl } = useStorage()
  const { canExportPdf, fetchSubscription } = useDoctorSubscription()
  const isImageExpanded = ref(false)
  const scanViewerTab = ref<'intake' | 'home'>('intake')
  const isDownloadingPdf = ref(false)
  const showUpgradeModal = ref(false)

  const openScanViewer = (tab: 'intake' | 'home') => {
    scanViewerTab.value = tab
    isImageExpanded.value = true
  }

  const recordPatientName = computed(() => {
    const p = props.record?.patient
    if (!p) return ''
    return `${p.first_name || ''} ${p.last_name || ''}`.trim()
  })

  const isManualAssessment = computed(() => {
    const rec = props.record
    if (!rec) return false
    if (rec.is_manual_assessment) return true
    return !rec.image_path && rec.confidence == null && rec.type === 'doctor_diagnosis'
  })

  const effectiveIntakeScan = computed(() => {
    const rec = props.record
    if (!rec) return null
    if (rec.intake_scan?.image_path) return rec.intake_scan
    if (rec.image_path && rec.scan_type !== 'home') {
      return {
        id: rec.id,
        uuid: rec.uuid,
        image_path: rec.image_path,
        label: rec.label,
        confidence: rec.confidence,
        scan_type: rec.scan_type || 'in_clinic',
        created_at: rec.created_at,
        user: rec.captured_by
          ? {
              uuid: rec.captured_by.uuid,
              first_name: rec.captured_by.name,
              last_name: '',
              role: rec.captured_by.role ? { slug: rec.captured_by.role } : null
            }
          : null
      }
    }
    return null
  })

  const effectiveHomeScan = computed(() => {
    const rec = props.record
    if (!rec) return null
    if (rec.home_scan?.image_path) return rec.home_scan
    if (rec.image_path && rec.scan_type === 'home') {
      return {
        id: rec.id,
        uuid: rec.uuid,
        image_path: rec.image_path,
        label: rec.label,
        confidence: rec.confidence,
        scan_type: 'home',
        created_at: rec.created_at,
        user: rec.patient || null
      }
    }
    return null
  })

  const hasDualScans = computed(() =>
    Boolean(effectiveIntakeScan.value?.image_path && effectiveHomeScan.value?.image_path)
  )

  const hasAnyScanImage = computed(() =>
    Boolean(effectiveIntakeScan.value?.image_path || effectiveHomeScan.value?.image_path)
  )

  const intakeCapturerLabel = computed(() => {
    const user = effectiveIntakeScan.value?.user
    if (!user) return 'In-Clinic Scan'
    const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim()
    const roleSlug = user.role?.slug
    if (roleSlug === 'secretary') {
      return fullName ? `Secretary Intake • ${fullName}` : 'Secretary Intake'
    }
    return fullName ? `Dr. ${fullName.replace(/^Dr\.\s+/i, '')}` : 'In-Clinic Scan'
  })

  const formatConfidenceVal = (val: any): number | null => {
    if (val === null || val === undefined || val === '') return null
    const n = Number(val)
    if (isNaN(n)) return null
    return Math.round(n <= 1 ? n * 100 : n)
  }

  const isDoctorOrSecretary = computed(() => {
    if (props.role === 'patient') return false
    if (props.role === 'doctor') return true
    return userRole.value === 'doctor' || userRole.value === 'secretary'
  })

  const isExportLocked = computed(() => {
    return isDoctorOrSecretary.value && !canExportPdf.value
  })

  onMounted(() => {
    if (isDoctorOrSecretary.value) {
      fetchSubscription()
    }
  })

  const isPatientView = computed(() => {
    if (props.role === 'patient') return true
    if (props.role === 'doctor') return false
    return userRole.value === 'patient'
  })

  const isAppealed = computed(() => {
    return Boolean(props.record?.is_appealed || props.record?.appeal)
  })

  const prescriptionText = computed(() => {
    return props.record?.clinical_note?.prescription || props.record?.prescription || null
  })

  // Selected disease for dynamic characteristics and symptoms switching
  const selectedDisease = ref<string>('Acne')
  const showPrescriptionPad = ref(false)
  const isDownloadingRxPdf = ref(false)
  const isQuestionnaireExpanded = ref(true)

  const toggleQuestionnaireExpanded = () => {
    isQuestionnaireExpanded.value = !isQuestionnaireExpanded.value
  }

  const downloadPrescriptionPdf = async () => {
    if (!props.record?.uuid) return
    isDownloadingRxPdf.value = true
    try {
      const blob = await $api<Blob>(`/diagnoses/${props.record.uuid}/prescription/pdf`, {
        responseType: 'blob'
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `prescription-${props.record.uuid.slice(0, 8)}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      toast.success('Prescription PDF downloaded successfully')
    } catch (err: any) {
      console.error('Failed to download prescription PDF:', err)
      toast.error('Failed to download PDF.')
    } finally {
      isDownloadingRxPdf.value = false
    }
  }

  watch(
    () => props.record,
    rec => {
      if (rec) {
        selectedDisease.value = rec.label || rec.title || 'Acne'
      }
    },
    { immediate: true }
  )

  const activeDiseaseInfo = computed(() => {
    return (
      DISEASE_DATABASE[selectedDisease.value] ||
      DISEASE_DATABASE[props.record?.label] ||
      DISEASE_DATABASE['None']
    )
  })

  const diseaseColor = computed(() => {
    return (
      COLOR_MAP[selectedDisease.value] ||
      activeDiseaseInfo.value?.color ||
      COLOR_MAP[props.record?.label] ||
      '#7B5EF5'
    )
  })

  const probabilityList = computed(() => {
    if (!props.record?.probabilities) return []
    return Object.entries(props.record.probabilities)
      .map(([label, val]) => ({
        label,
        value: Math.round((val as number) * 100),
        color: COLOR_MAP[label] || '#94a3b8'
      }))
      .filter(item => item.value > 0)
      .sort((a, b) => b.value - a.value)
  })

  const activeConfidence = computed(() => {
    if (isManualAssessment.value) return null
    if (
      props.record?.probabilities &&
      props.record.probabilities[selectedDisease.value] !== undefined
    ) {
      return Math.round(props.record.probabilities[selectedDisease.value] * 100)
    }
    if (props.record?.confidence !== null && props.record?.confidence !== undefined) {
      return Math.round(Number(props.record.confidence) * 100)
    }
    return null
  })

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'Unknown Date'
    const d = new Date(dateStr)
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  }

  const formatListText = (text: string) => {
    if (text.includes(':')) {
      const parts = text.split(':')
      return `<span class="font-semibold text-gray-800">${parts[0]}:</span>${parts[1]}`
    }
    return text
  }

  const handleExportPdf = async () => {
    if (isExportLocked.value) {
      showUpgradeModal.value = true
      return
    }

    if (!props.record?.uuid) return
    isDownloadingPdf.value = true
    try {
      const blob = await recordService.downloadPdf(props.record.uuid)
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `clinical-assessment-${props.record.uuid.slice(0, 8)}.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
      toast.success('Clinical assessment PDF downloaded successfully')
    } catch (err: any) {
      if ((err?.status === 403 || err?.statusCode === 403) && isDoctorOrSecretary.value) {
        showUpgradeModal.value = true
      } else {
        toast.error(err?.data?.message || err?.message || 'Failed to download PDF report')
      }
    } finally {
      isDownloadingPdf.value = false
    }
  }
</script>

<template>
  <div class="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-white text-gray-900">
    <!-- Header Row (Non-scrollable, fixed at top) -->
    <div
      class="flex shrink-0 items-center justify-between border-b border-gray-100 bg-white px-6 py-4 sm:px-7 sm:py-5"
    >
      <div class="flex items-center gap-2.5">
        <div
          class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          :style="{ backgroundColor: `${diseaseColor}15`, color: diseaseColor }"
        >
          <Icon
            :name="
              record.type === 'doctor_diagnosis'
                ? 'material-symbols:stethoscope-rounded'
                : 'solar:shield-check-bold-duotone'
            "
            size="20"
          />
        </div>
        <div>
          <h2 class="text-base font-bold text-gray-900 sm:text-lg">
            {{
              record.type === 'doctor_diagnosis' ? 'Doctor Clinical Assessment' : 'AI Scan Result'
            }}
          </h2>
          <p class="text-[11px] text-gray-500">
            Record ID:
            <span class="font-mono font-medium">#{{ record.uuid?.slice(0, 8) || 'RECORD' }}</span>
          </p>
        </div>
      </div>
      <div class="flex items-center gap-2.5">
        <button
          v-if="props.role === 'patient' && record.type !== 'doctor_diagnosis' && !record.doctor"
          type="button"
          @click="navigateTo(`/Patient/Scan/SelectDoctor?diagnosis_uuid=${record.uuid}`)"
          class="bg-primary hover:bg-primary/90 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-all active:scale-95"
        >
          <Icon
            name="lucide:stethoscope"
            class="size-3.5"
          />
          <span>Consult Dermatologist</span>
        </button>

        <span
          class="rounded-full px-2.5 py-1 text-xs font-bold"
          :style="{ backgroundColor: `${diseaseColor}15`, color: diseaseColor }"
        >
          {{ selectedDisease }}
        </span>
        <button
          type="button"
          @click="emit('close')"
          class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 active:scale-95"
          aria-label="Close modal"
        >
          <Icon
            name="material-symbols:close-rounded"
            class="text-xl"
          />
        </button>
      </div>
    </div>

    <!-- Scrollable Content Body with Custom Scrollbar Inside -->
    <div class="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-6 py-5 sm:px-7 sm:py-6">
      <!-- Primary Overview Card -->
      <div class="flex items-center gap-4 rounded-2xl border border-gray-100 bg-gray-50/60 p-3.5">
        <!-- Lesion Image Thumbnail (single-scan quick preview; hidden when dual-scan gallery renders below) -->
        <div
          v-if="!hasDualScans && hasAnyScanImage"
          class="group relative shrink-0"
        >
          <NuxtImg
            :src="getStorageUrl(effectiveIntakeScan?.image_path || effectiveHomeScan?.image_path)"
            class="h-20 w-20 cursor-pointer rounded-xl border border-gray-200/80 object-cover shadow-2xs transition-transform group-hover:scale-105"
            alt="Lesion Scan"
            @click="openScanViewer(effectiveIntakeScan ? 'intake' : 'home')"
          />
          <div
            class="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/30 opacity-0 transition-opacity group-hover:opacity-100"
          >
            <Icon
              name="solar:magnifer-zoom-in-bold"
              class="text-lg text-white"
            />
          </div>
        </div>

        <div class="min-w-0 flex-1">
          <span class="text-[10px] font-semibold tracking-wider text-gray-400 uppercase">
            {{ record.type === 'doctor_diagnosis' ? 'Diagnosed Condition' : 'Primary Detection' }}
          </span>
          <h3 class="truncate text-base leading-tight font-bold text-gray-900 sm:text-lg">
            {{ record.label || record.title }}
          </h3>
          <div class="mt-1 flex flex-wrap items-center gap-2">
            <span
              v-if="isManualAssessment"
              class="bg-primary/10 text-primary inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
            >
              <Icon
                name="lucide:stethoscope"
                class="text-xs"
              />
              Physical Examination • No AI Scan
            </span>

            <span
              v-else-if="activeConfidence !== null && !(isPatientView && isAppealed)"
              class="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
              :style="{ backgroundColor: `${diseaseColor}15`, color: diseaseColor }"
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                :style="{ backgroundColor: diseaseColor }"
              ></span>
              {{ activeConfidence }}% Confidence
            </span>

            <!-- Symptom-Refined Badge (Only when patient completed Bayesian questionnaire) -->
            <span
              v-if="record.is_questionnaire_refined"
              class="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 shadow-2xs"
            >
              <Icon
                name="lucide:sparkles"
                class="text-xs text-emerald-600"
              />
              Symptom-Refined
            </span>

            <span class="text-[11px] text-gray-500">
              {{ formatDate(record.created_at) }}
            </span>
            <span
              v-if="record.patient"
              class="text-[11px] text-gray-400"
            >
              • Patient: {{ record.patient.first_name }} {{ record.patient.last_name }}
            </span>
          </div>
        </div>
      </div>

      <!-- Attached Consultation Scans Gallery (Dual-Scan Comparison: In-Clinic/Intake + Patient Home Scan) -->
      <div
        v-if="hasDualScans"
        class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs"
      >
        <div class="mb-3 flex items-center justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold tracking-wider text-gray-400 uppercase">
              Attached Consultation Scans
            </span>
            <p class="text-[11px] text-gray-500">
              Click either scan to inspect at full resolution with zoom &amp; side-by-side switcher.
            </p>
          </div>
          <span
            class="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700"
          >
            2 Scans Linked
          </span>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <!-- In-Clinic / Secretary Intake Scan Card -->
          <button
            v-if="effectiveIntakeScan"
            type="button"
            @click="openScanViewer('intake')"
            class="group flex cursor-pointer items-center gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5 text-left transition-all hover:border-emerald-300 hover:bg-emerald-50/80 active:scale-[0.99]"
          >
            <div
              class="relative h-18 w-18 shrink-0 overflow-hidden rounded-lg border border-emerald-200"
            >
              <img
                :src="getStorageUrl(effectiveIntakeScan.image_path)"
                alt="In-Clinic Scan"
                class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <div
                class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100"
              >
                <Icon
                  name="solar:magnifer-zoom-in-bold"
                  class="text-base text-white"
                />
              </div>
            </div>
            <div class="min-w-0 flex-1">
              <span
                class="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800"
              >
                <Icon
                  name="lucide:scan-eye"
                  class="text-[11px]"
                />
                {{ intakeCapturerLabel }}
              </span>
              <p class="mt-1 truncate text-xs font-bold text-gray-900">
                {{ effectiveIntakeScan.label || 'In-Clinic Scan' }}
                <span
                  v-if="formatConfidenceVal(effectiveIntakeScan.confidence) !== null"
                  class="font-semibold text-emerald-700"
                >
                  • {{ formatConfidenceVal(effectiveIntakeScan.confidence) }}%
                </span>
              </p>
              <p class="mt-0.5 text-[10px] font-medium text-gray-500">
                {{ formatDate(effectiveIntakeScan.created_at) }}
              </p>
            </div>
          </button>

          <!-- Patient Home Scan Card -->
          <button
            v-if="effectiveHomeScan"
            type="button"
            @click="openScanViewer('home')"
            class="group flex cursor-pointer items-center gap-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-2.5 text-left transition-all hover:border-blue-300 hover:bg-blue-50/80 active:scale-[0.99]"
          >
            <div
              class="relative h-18 w-18 shrink-0 overflow-hidden rounded-lg border border-blue-200"
            >
              <img
                :src="getStorageUrl(effectiveHomeScan.image_path)"
                alt="Patient Home Scan"
                class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <div
                class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100"
              >
                <Icon
                  name="solar:magnifer-zoom-in-bold"
                  class="text-base text-white"
                />
              </div>
            </div>
            <div class="min-w-0 flex-1">
              <span
                class="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800"
              >
                <Icon
                  name="lucide:home"
                  class="text-[11px]"
                />
                Patient Home Scan
              </span>
              <p class="mt-1 truncate text-xs font-bold text-gray-900">
                {{ effectiveHomeScan.label || 'Pre-Consultation Scan' }}
                <span
                  v-if="formatConfidenceVal(effectiveHomeScan.confidence) !== null"
                  class="font-semibold text-blue-700"
                >
                  • {{ formatConfidenceVal(effectiveHomeScan.confidence) }}%
                </span>
              </p>
              <p class="mt-0.5 text-[10px] font-medium text-gray-500">
                {{ formatDate(effectiveHomeScan.created_at) }}
              </p>
            </div>
          </button>
        </div>
      </div>

      <!-- Probability Distribution & Interactive Disease Selector -->
      <div
        v-if="probabilityList.length > 0 && !(isPatientView && isAppealed)"
        class="rounded-2xl border border-gray-100 bg-white p-4 shadow-2xs"
      >
        <div class="mb-3 flex items-center justify-between">
          <div>
            <span class="text-[10px] font-bold tracking-wider text-gray-400 uppercase">
              AI Probability Breakdown
            </span>
            <p class="text-[11px] text-gray-500">
              Click any condition to view its specific clinical profile and symptoms.
            </p>
          </div>
          <span class="text-[10px] font-semibold text-gray-400">
            {{ probabilityList.length }} Analyzed
          </span>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div
            v-for="item in probabilityList"
            :key="item.label"
            @click="selectedDisease = item.label"
            class="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-2.5 transition-all"
            :class="
              selectedDisease === item.label
                ? 'border-indigo-500/50 bg-indigo-50/60 shadow-2xs'
                : 'border-gray-100 bg-gray-50/40 hover:border-gray-200 hover:bg-gray-50'
            "
          >
            <div class="flex min-w-0 items-center gap-2">
              <span
                class="h-2.5 w-2.5 shrink-0 rounded-full"
                :style="{ backgroundColor: item.color }"
              ></span>
              <span
                class="truncate text-xs font-bold"
                :class="selectedDisease === item.label ? 'text-indigo-900' : 'text-gray-700'"
              >
                {{ item.label }}
              </span>
            </div>
            <span
              class="text-xs font-black"
              :class="selectedDisease === item.label ? 'text-indigo-700' : 'text-gray-900'"
            >
              {{ item.value }}%
            </span>
          </div>
        </div>
      </div>

      <!-- Patient Reported Symptoms & Multimodal Bayesian Verification (Only when patient completed questionnaire) -->
      <div
        v-if="
          record.is_questionnaire_refined &&
          (record.questionnaire_answers || record.clinical_evidence)
        "
        class="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xs"
      >
        <button
          type="button"
          @click="toggleQuestionnaireExpanded"
          class="flex w-full items-center justify-between border-b border-gray-100 bg-gray-50/50 px-4 py-3 text-left transition-colors hover:bg-gray-50"
        >
          <div class="flex items-center gap-2.5">
            <div
              class="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700"
            >
              <Icon
                name="lucide:clipboard-check"
                class="text-sm"
              />
            </div>
            <div>
              <div class="flex items-center gap-2">
                <span class="text-xs font-bold text-gray-900">Patient Reported Symptoms</span>
                <span
                  class="rounded-full border border-emerald-200/60 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                >
                  Bayesian Verified
                </span>
              </div>
              <p class="text-[11px] text-gray-500">
                Detailed symptom questionnaire answers and explainable clinical evidence (XAI).
              </p>
            </div>
          </div>
          <Icon
            :name="isQuestionnaireExpanded ? 'lucide:chevron-up' : 'lucide:chevron-down'"
            class="text-base text-gray-400"
          />
        </button>

        <div
          v-show="isQuestionnaireExpanded"
          class="p-3.5 sm:p-4"
        >
          <AppQuestionnaireAnswersCard
            :diagnosis="record"
            :allow-retake="false"
          />
        </div>
      </div>

      <!-- Doctor Clinical Assessment Section (when doctor notes exist) -->
      <template
        v-if="record.type === 'doctor_diagnosis' || record.clinical_note || prescriptionText"
      >
        <!-- Doctor Card -->
        <div
          v-if="record.doctor"
          class="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-3 shadow-2xs"
        >
          <img
            :src="record.doctor.avatar_path ? getStorageUrl(record.doctor.avatar_path) : ''"
            :onerror="`this.src='https://ui-avatars.com/api/?name=${encodeURIComponent((record.doctor.first_name || 'D') + '+' + (record.doctor.last_name || 'r'))}&background=7B5EF5&color=fff&size=128'`"
            class="h-10 w-10 rounded-xl object-cover"
            alt="Doctor photo"
          />
          <div class="min-w-0 flex-1 text-xs">
            <p class="font-semibold text-gray-900">
              Dr. {{ record.doctor.first_name }} {{ record.doctor.last_name }}
            </p>
            <p
              v-if="record.doctor.affiliation"
              class="truncate text-[11px] text-gray-500"
            >
              {{ record.doctor.affiliation }}
            </p>
          </div>
        </div>

        <!-- Prescription -->
        <div
          v-if="prescriptionText"
          class="rounded-2xl border border-gray-200 bg-white p-4 shadow-2xs"
        >
          <div class="mb-2 flex items-center justify-between">
            <div class="flex items-center gap-1.5 font-semibold text-gray-900">
              <Icon
                name="material-symbols:prescriptions-outline-rounded"
                size="18"
                class="text-indigo-600"
              />
              <span class="text-xs font-bold tracking-wider uppercase">Prescription</span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="isDownloadingRxPdf"
                @click="downloadPrescriptionPdf"
                class="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-600 transition-colors hover:bg-emerald-100 disabled:opacity-50"
              >
                <Icon
                  v-if="isDownloadingRxPdf"
                  name="lucide:loader-2"
                  class="animate-spin text-xs"
                />
                <Icon
                  v-else
                  name="lucide:download"
                  class="text-xs"
                />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                @click="showPrescriptionPad = true"
                class="flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-600 transition-colors hover:bg-indigo-100"
              >
                <Icon
                  name="lucide:printer"
                  class="text-xs"
                />
                <span>Print Rx</span>
              </button>
            </div>
          </div>
          <div
            class="rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-gray-800 select-text"
          >
            {{ prescriptionText }}
          </div>
        </div>

        <!-- Clinical Notes Summary -->
        <div
          v-if="record.clinical_note"
          class="space-y-2.5 rounded-2xl border border-gray-100 bg-white p-3.5 text-xs shadow-2xs"
        >
          <div v-if="record.clinical_note.final_diagnosis">
            <p class="font-semibold text-gray-800">Final Diagnosis:</p>
            <p class="mt-0.5 leading-relaxed text-gray-600">
              {{ record.clinical_note.final_diagnosis }}
            </p>
          </div>
          <div v-if="record.clinical_note.patient_education">
            <p class="font-semibold text-gray-800">Patient Education:</p>
            <p class="mt-0.5 leading-relaxed text-gray-600">
              {{ record.clinical_note.patient_education }}
            </p>
          </div>
          <div
            v-if="
              record.clinical_note.follow_up_instructions || record.clinical_note.follow_up_date
            "
          >
            <p class="font-semibold text-gray-800">Follow-up:</p>
            <p
              v-if="record.clinical_note.follow_up_date"
              class="mt-0.5 text-gray-600"
            >
              Date: {{ record.clinical_note.follow_up_date }}
            </p>
            <p
              v-if="record.clinical_note.follow_up_instructions"
              class="mt-0.5 text-gray-600"
            >
              {{ record.clinical_note.follow_up_instructions }}
            </p>
          </div>
        </div>
      </template>

      <!-- Clinical Overview & Understanding -->
      <div
        v-if="activeDiseaseInfo"
        class="rounded-2xl border border-gray-100 bg-white p-4 text-xs shadow-2xs"
      >
        <div class="mb-2 flex items-center gap-2">
          <div
            class="h-3 w-1.5 rounded-full"
            :style="{ backgroundColor: diseaseColor }"
          ></div>
          <span class="text-xs font-bold tracking-wider text-gray-800 uppercase">
            Clinical Overview — {{ selectedDisease }}
          </span>
        </div>
        <p class="leading-relaxed text-gray-600">
          {{ activeDiseaseInfo.description }}
        </p>

        <!-- Dynamic Key Clinical Characteristics (Patient Side Only) -->
        <div
          v-if="isPatientView"
          class="mt-4 border-t border-gray-100 pt-3.5"
        >
          <div class="mb-3 flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-wider text-indigo-700 uppercase">
                Everyday Skin Guide
              </span>
              <p class="text-[10px] text-gray-400">
                Simple, easy-to-understand features of {{ selectedDisease }}.
              </p>
            </div>
            <span class="text-[10px] font-semibold text-gray-400">
              {{ selectedDisease }} Guide
            </span>
          </div>

          <!-- Only display the 5 characteristics cards for our 3 main conditions: Acne, Eczema, Herpes -->
          <div
            v-if="
              ['Acne', 'Eczema', 'Herpes'].includes(selectedDisease) &&
              activeDiseaseInfo?.characteristics
            "
            class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
          >
            <!-- What It Looks Like -->
            <div class="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5">
              <div class="mb-1 flex items-center gap-1.5 text-indigo-600">
                <Icon
                  name="lucide:shapes"
                  class="text-xs"
                />
                <span class="text-[10px] font-bold tracking-wider text-gray-500 uppercase"
                  >What It Looks Like</span
                >
              </div>
              <p class="text-[11px] leading-snug font-medium text-gray-800">
                {{ activeDiseaseInfo.characteristics.lesionType }}
              </p>
            </div>

            <!-- Where It Shows Up -->
            <div class="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5">
              <div class="mb-1 flex items-center gap-1.5 text-emerald-600">
                <Icon
                  name="lucide:map-pin"
                  class="text-xs"
                />
                <span class="text-[10px] font-bold tracking-wider text-gray-500 uppercase"
                  >Where It Shows Up</span
                >
              </div>
              <p class="text-[11px] leading-snug font-medium text-gray-800">
                {{ activeDiseaseInfo.characteristics.distribution }}
              </p>
            </div>

            <!-- How It Feels to Touch -->
            <div class="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5">
              <div class="mb-1 flex items-center gap-1.5 text-amber-600">
                <Icon
                  name="lucide:fingerprint"
                  class="text-xs"
                />
                <span class="text-[10px] font-bold tracking-wider text-gray-500 uppercase"
                  >How It Feels to Touch</span
                >
              </div>
              <p class="text-[11px] leading-snug font-medium text-gray-800">
                {{ activeDiseaseInfo.characteristics.texture }}
              </p>
            </div>

            <!-- What You Might Feel -->
            <div class="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5">
              <div class="mb-1 flex items-center gap-1.5 text-rose-600">
                <Icon
                  name="lucide:flame"
                  class="text-xs"
                />
                <span class="text-[10px] font-bold tracking-wider text-gray-500 uppercase"
                  >What You Might Feel</span
                >
              </div>
              <p class="text-[11px] leading-snug font-medium text-gray-800">
                {{ activeDiseaseInfo.characteristics.sensation }}
              </p>
            </div>

            <!-- How It Starts & Heals -->
            <div
              class="rounded-xl border border-gray-100 bg-gray-50/70 p-2.5 sm:col-span-2 lg:col-span-2"
            >
              <div class="mb-1 flex items-center gap-1.5 text-purple-600">
                <Icon
                  name="lucide:activity"
                  class="text-xs"
                />
                <span class="text-[10px] font-bold tracking-wider text-gray-500 uppercase"
                  >How It Starts & Heals</span
                >
              </div>
              <p class="text-[11px] leading-snug font-medium text-gray-800">
                {{ activeDiseaseInfo.characteristics.progression }}
              </p>
            </div>
          </div>

          <!-- Outside Main 3 Conditions: Friendly Message -->
          <div
            v-else
            class="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5 text-amber-900"
          >
            <div
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700"
            >
              <Icon
                name="solar:info-circle-bold"
                class="text-base"
              />
            </div>
            <div class="space-y-0.5">
              <h4 class="text-xs font-bold text-amber-900">Outside Our 3 Main Conditions</h4>
              <p class="text-[11px] leading-relaxed text-amber-800/90">
                This result is not one of our 3 main focus conditions (Acne, Eczema, or Herpes).
                Detailed characteristics are only available for our 3 primary conditions. Please
                consult a licensed dermatologist for personal guidance.
              </p>
            </div>
          </div>
        </div>

        <!-- Common Symptoms Grid -->
        <div
          v-if="activeDiseaseInfo.symptoms && activeDiseaseInfo.symptoms.length > 0"
          class="mt-4 border-t border-gray-100 pt-3"
        >
          <span class="text-[10px] font-bold tracking-wider text-gray-400 uppercase">
            Common Symptoms
          </span>
          <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div
              v-for="(symptom, i) in activeDiseaseInfo.symptoms"
              :key="i"
              class="flex items-start gap-2"
            >
              <span
                class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                :style="{ backgroundColor: diseaseColor }"
              ></span>
              <span
                class="leading-snug text-gray-600"
                v-html="formatListText(symptom)"
              ></span>
            </div>
          </div>
        </div>

        <!-- General Guidelines -->
        <div
          v-if="activeDiseaseInfo.guidelines && activeDiseaseInfo.guidelines.length > 0"
          class="mt-3 border-t border-gray-100 pt-2.5"
        >
          <span class="text-[10px] font-bold tracking-wider text-gray-400 uppercase">
            Care Guidelines
          </span>
          <ul class="mt-1.5 list-inside list-disc space-y-1 text-gray-600">
            <li
              v-for="(guide, i) in activeDiseaseInfo.guidelines"
              :key="i"
              class="leading-snug"
            >
              {{ guide }}
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Footer Actions (Non-scrollable, pinned at bottom) -->
    <div
      class="flex shrink-0 items-center justify-between border-t border-gray-100 bg-white px-6 py-3.5 sm:px-7 sm:py-4"
    >
      <div class="flex items-center gap-2">
        <AppButton
          variant="unstyled"
          size="unstyled"
          rounded="unstyled"
          :disabled="isDownloadingPdf"
          @click="handleExportPdf"
          class="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition-all hover:bg-gray-800 active:scale-95 disabled:opacity-50"
        >
          <Icon
            v-if="isDownloadingPdf"
            name="svg-spinners:ring-resize"
            size="14"
          />
          <Icon
            v-else-if="isExportLocked"
            name="lucide:lock"
            size="13"
            class="text-indigo-300"
          />
          <Icon
            v-else
            name="solar:file-download-bold"
            size="14"
          />
          <span>{{ isDownloadingPdf ? 'Generating PDF...' : 'Export PDF Report' }}</span>
          <span
            v-if="isExportLocked"
            class="ml-0.5 inline-flex items-center rounded-md border border-indigo-400/30 bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-indigo-200"
          >
            PRO
          </span>
        </AppButton>
      </div>

      <button
        type="button"
        @click="emit('close')"
        class="cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold text-gray-500 transition-colors hover:bg-gray-100"
      >
        Close
      </button>
    </div>
  </div>

  <!-- Zoomable Clinical Scan Viewer Lightbox (In-Clinic/Intake + Patient Home Scan) -->
  <AppModalClinicalScanViewerModal
    v-if="hasAnyScanImage"
    :is-open="isImageExpanded"
    :intake-scan="effectiveIntakeScan"
    :home-scan="effectiveHomeScan"
    :initial-tab="scanViewerTab"
    :patient-name="recordPatientName"
    :can-retake="false"
    @close="isImageExpanded = false"
  />

  <!-- Official Prescription Pad Modal -->
  <AppPrescriptionPrescriptionPadModal
    v-model="showPrescriptionPad"
    :record-uuid="props.record?.uuid"
  />

  <!-- PDF Export Feature Upgrade Modal -->
  <PdfExportUpgradeModal v-model="showUpgradeModal" />
</template>

<style scoped>
  .custom-scrollbar::-webkit-scrollbar {
    width: 6px;
  }

  .custom-scrollbar::-webkit-scrollbar-track {
    background: transparent;
  }

  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: #cbd5e1;
    border-radius: 9999px;
  }

  .custom-scrollbar::-webkit-scrollbar-thumb:hover {
    background: #94a3b8;
  }
</style>
