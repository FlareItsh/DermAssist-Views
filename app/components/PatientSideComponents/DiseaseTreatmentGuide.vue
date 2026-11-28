<script setup lang="ts">
  import { ref, computed, watch } from 'vue'
  import {
    useDiseaseTreatments,
    type TreatmentMedication
  } from '~/composables/useDiseaseTreatments'
  import { useDiagnosis } from '~/composables/useDiagnosis'
  import { toast } from 'vue-sonner'

  export interface DetectedDiseaseOption {
    label: string
    value?: number
    color?: string
  }

  interface Props {
    disease?: string | null
    detectedDiseases?: DetectedDiseaseOption[]
  }

  const props = defineProps<Props>()
  const emit = defineEmits<{
    (e: 'update:disease', disease: string): void
  }>()

  const { chartData } = useDiagnosis()
  const { getTreatmentPlan } = useDiseaseTreatments()

  const selectedDisease = ref<string>(props.disease || 'Acne')

  watch(
    () => props.disease,
    newVal => {
      if (newVal) selectedDisease.value = newVal
    }
  )

  const plan = computed(() => getTreatmentPlan(selectedDisease.value))

  const isDropdownOpen = ref(false)

  const toggleDropdown = () => {
    isDropdownOpen.value = !isDropdownOpen.value
  }

  const closeDropdown = () => {
    isDropdownOpen.value = false
  }

  const handleSelectDisease = (diseaseLabel: string) => {
    selectedDisease.value = diseaseLabel
    isDropdownOpen.value = false
    emit('update:disease', diseaseLabel)
  }

  const diseaseColorMap: Record<string, string> = {
    Acne: '#ef4444',
    Eczema: '#d97706',
    Herpes: '#4c0516',
    Clear: '#10b981',
    OutOfScope: '#8b5cf6',
    Inconclusive: '#e05328'
  }

  const availableDiseases = computed<DetectedDiseaseOption[]>(() => {
    if (props.detectedDiseases && props.detectedDiseases.length > 0) {
      return props.detectedDiseases
    }
    if (chartData.value && chartData.value.length > 0) {
      const list = chartData.value
        .filter(item => item && item.label && item.label !== 'Normal')
        .map(item => ({
          label: item.label,
          value: typeof item.value === 'number' ? item.value : undefined,
          color: item.color || diseaseColorMap[item.label] || '#0d9488'
        }))
      if (list.length > 0) return list
    }
    return [
      { label: 'Acne', color: '#ef4444' },
      { label: 'Eczema', color: '#d97706' },
      { label: 'Herpes', color: '#4c0516' }
    ]
  })

  type TabKey = 'homeCare' | 'topical' | 'whenToSeeDoctor'
  const activeTab = ref<TabKey>('homeCare')

  // Auto-switch tab if no medications exist (e.g. for Inconclusive or OutOfScope)
  watch(
    plan,
    newPlan => {
      if (newPlan.medications.length === 0 && activeTab.value === 'topical') {
        activeTab.value = 'homeCare'
      }
    },
    { immediate: true }
  )

  const expandedMedications = ref<Record<string, boolean>>({})

  const toggleMedicationDetails = (id: string) => {
    expandedMedications.value[id] = !expandedMedications.value[id]
  }

  const setActiveTab = (tab: TabKey) => {
    activeTab.value = tab
  }

  const copiedMedicationId = ref<string | null>(null)
  const isCopiedHomeCare = ref(false)

  const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        return true
      }
      const textArea = document.createElement('textarea')
      textArea.value = text
      textArea.style.position = 'fixed'
      textArea.style.opacity = '0'
      document.body.appendChild(textArea)
      textArea.focus()
      textArea.select()
      const successful = document.execCommand('copy')
      document.body.removeChild(textArea)
      return successful
    } catch {
      return false
    }
  }

  const handleCopyMedication = async (med: TreatmentMedication) => {
    const textToCopy = [
      `Treatment: ${med.name} (${med.category})`,
      `Frequency: ${med.frequency}`,
      `Purpose: ${med.purpose}`,
      '',
      'Application Instructions:',
      ...med.instructions.map((step, idx) => `${idx + 1}. ${step}`),
      ...(med.precautions ? ['', `Precautions: ${med.precautions}`] : [])
    ].join('\n')

    const success = await copyToClipboard(textToCopy)
    if (success) {
      copiedMedicationId.value = med.id
      toast.success(`Copied instructions for ${med.name}`)
      setTimeout(() => {
        if (copiedMedicationId.value === med.id) {
          copiedMedicationId.value = null
        }
      }, 2500)
    } else {
      toast.error('Unable to copy instructions to clipboard')
    }
  }

  const handleCopyHomeCare = async () => {
    if (!plan.value) return
    const textToCopy = [
      `Home Care & Routine for ${plan.value.disease}:`,
      ...plan.value.homeCare.map((item, idx) => `${idx + 1}. ${item}`)
    ].join('\n')

    const success = await copyToClipboard(textToCopy)
    if (success) {
      isCopiedHomeCare.value = true
      toast.success('Home care routine copied to clipboard')
      setTimeout(() => {
        isCopiedHomeCare.value = false
      }, 2500)
    } else {
      toast.error('Unable to copy routine to clipboard')
    }
  }
</script>

<template>
  <section
    class="relative overflow-hidden rounded-xl border border-teal-200/70 bg-gradient-to-br from-teal-50/30 via-white to-emerald-50/20 p-4 shadow-sm ring-1 ring-teal-500/10 sm:p-6"
  >
    <!-- Header Section -->
    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-3">
          <div class="h-3 w-1.5 rounded-full bg-teal-600"></div>
          <h3 class="text-xl font-bold tracking-tight text-gray-900">
            Evidence-Based Care & Medication Guide
          </h3>
        </div>
        <p class="mt-0.5 text-xs text-gray-500">
          Clinical guidance, over-the-counter options, and home routines for
          <span class="font-semibold text-gray-700">{{ plan.disease }}</span
          >.
        </p>
      </div>

      <!-- Interactive Disease Care Plan Switcher -->
      <div class="relative">
        <button
          type="button"
          @click="toggleDropdown"
          class="group inline-flex cursor-pointer items-center gap-2 rounded-full border border-teal-200/90 bg-teal-50/80 px-3.5 py-1.5 text-xs font-semibold text-teal-800 shadow-2xs transition-all hover:border-teal-300 hover:bg-teal-100/70 active:scale-98"
          :aria-expanded="isDropdownOpen"
          aria-haspopup="true"
        >
          <Icon
            name="solar:pill-bold"
            class="text-sm text-teal-600 transition-transform group-hover:scale-110"
          />
          <span>{{ plan.disease }} Care Plan</span>
          <Icon
            name="lucide:chevrons-up-down"
            class="text-xs text-teal-600 transition-transform"
            :class="isDropdownOpen ? 'rotate-180' : ''"
          />
        </button>

        <!-- Dropdown Menu -->
        <Transition
          enter-active-class="transition duration-150 ease-out"
          enter-from-class="transform scale-95 opacity-0 -translate-y-1"
          enter-to-class="transform scale-100 opacity-100 translate-y-0"
          leave-active-class="transition duration-100 ease-in"
          leave-from-class="transform scale-100 opacity-100 translate-y-0"
          leave-to-class="transform scale-95 opacity-0 -translate-y-1"
        >
          <div
            v-if="isDropdownOpen"
            class="absolute right-0 z-50 mt-2 w-64 origin-top-right rounded-2xl border border-gray-200 bg-white p-2 shadow-xl ring-1 ring-black/5"
          >
            <div class="border-b border-gray-100 px-2.5 py-2">
              <span class="block text-[10px] font-bold tracking-wider text-gray-400 uppercase">
                Detected Conditions
              </span>
              <span class="block text-[11px] text-gray-500">
                Switch care plan to view guidelines
              </span>
            </div>

            <div class="mt-1 flex max-h-60 flex-col gap-1 overflow-y-auto">
              <button
                v-for="item in availableDiseases"
                :key="item.label"
                type="button"
                @click="handleSelectDisease(item.label)"
                class="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                :class="
                  plan.disease.toLowerCase() === item.label.toLowerCase() ||
                  selectedDisease.toLowerCase() === item.label.toLowerCase()
                    ? 'bg-teal-50 font-bold text-teal-900'
                    : 'font-medium text-gray-700 hover:bg-gray-50 hover:text-gray-900'
                "
              >
                <div class="flex min-w-0 items-center gap-2">
                  <span
                    class="h-2.5 w-2.5 shrink-0 rounded-full"
                    :style="{ backgroundColor: item.color || '#0d9488' }"
                  ></span>
                  <span class="truncate">{{ item.label }}</span>
                </div>

                <div class="flex shrink-0 items-center gap-1.5">
                  <span
                    v-if="typeof item.value === 'number'"
                    class="text-[11px] font-semibold text-gray-500"
                  >
                    {{ item.value }}%
                  </span>
                  <Icon
                    v-if="
                      plan.disease.toLowerCase() === item.label.toLowerCase() ||
                      selectedDisease.toLowerCase() === item.label.toLowerCase()
                    "
                    name="lucide:check"
                    class="text-xs text-teal-600"
                  />
                </div>
              </button>
            </div>
          </div>
        </Transition>

        <!-- Invisible Backdrop to close on click outside -->
        <div
          v-if="isDropdownOpen"
          class="fixed inset-0 z-40"
          @click="closeDropdown"
        ></div>
      </div>
    </div>

    <!-- Interactive Navigation Tabs -->
    <div class="mb-5 flex flex-wrap items-center gap-2 border-b border-gray-100 pb-3">
      <!-- Tab: Home Care & Routine -->
      <button
        type="button"
        @click="setActiveTab('homeCare')"
        class="inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all"
        :class="
          activeTab === 'homeCare'
            ? 'bg-teal-600 text-white shadow-xs'
            : 'border border-gray-200 bg-gray-50/60 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        "
      >
        <Icon
          name="lucide:heart-pulse"
          class="text-sm"
        />
        <span>Home Care & Routine</span>
        <span
          class="py-0.2 rounded-full px-1.5 text-[10px] font-bold"
          :class="activeTab === 'homeCare' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'"
        >
          {{ plan.homeCare.length }}
        </span>
      </button>

      <!-- Tab: Topical / OTC -->
      <button
        v-if="plan.medications.length > 0"
        type="button"
        @click="setActiveTab('topical')"
        class="inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all"
        :class="
          activeTab === 'topical'
            ? 'bg-teal-600 text-white shadow-xs'
            : 'border border-gray-200 bg-gray-50/60 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        "
      >
        <Icon
          name="lucide:pill"
          class="text-sm"
        />
        <span>Topical / OTC</span>
        <span
          class="py-0.2 rounded-full px-1.5 text-[10px] font-bold"
          :class="activeTab === 'topical' ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'"
        >
          {{ plan.medications.length }}
        </span>
      </button>

      <!-- Tab: When to See Doctor -->
      <button
        type="button"
        @click="setActiveTab('whenToSeeDoctor')"
        class="inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all"
        :class="
          activeTab === 'whenToSeeDoctor'
            ? 'bg-amber-600 text-white shadow-xs'
            : 'border border-amber-200 bg-amber-50/60 text-amber-800 hover:bg-amber-100'
        "
      >
        <Icon
          name="lucide:alert-circle"
          class="text-sm"
        />
        <span>When to See a Doctor</span>
        <span
          class="py-0.2 rounded-full px-1.5 text-[10px] font-bold"
          :class="
            activeTab === 'whenToSeeDoctor'
              ? 'bg-white/20 text-white'
              : 'bg-amber-200 text-amber-900'
          "
        >
          {{ plan.whenToSeeDoctor.length }}
        </span>
      </button>
    </div>

    <!-- Tab 1: Home Care & Routine -->
    <div
      v-if="activeTab === 'homeCare'"
      class="space-y-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs font-bold tracking-wider text-gray-500 uppercase">
            Recommended Daily Routine & Habits
          </h4>
          <span class="text-[11px] font-medium text-gray-400"
            >Supportive practices to aid recovery and prevent irritation</span
          >
        </div>

        <button
          type="button"
          @click="handleCopyHomeCare"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-2xs transition-colors hover:bg-gray-50 active:scale-95"
        >
          <Icon
            :name="isCopiedHomeCare ? 'lucide:check' : 'lucide:copy'"
            class="text-xs"
            :class="isCopiedHomeCare ? 'text-emerald-600' : 'text-gray-500'"
          />
          <span>{{ isCopiedHomeCare ? 'Routine Copied' : 'Copy Full Routine' }}</span>
        </button>
      </div>

      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div
          v-for="(tip, idx) in plan.homeCare"
          :key="idx"
          class="flex items-start gap-3 rounded-xl border border-gray-100/90 bg-white p-3.5 shadow-2xs transition-colors hover:border-teal-100 hover:bg-gray-50/60"
        >
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700"
          >
            <Icon
              name="lucide:check-circle-2"
              class="text-sm"
            />
          </div>
          <p class="text-xs leading-relaxed font-medium text-gray-800">{{ tip }}</p>
        </div>
      </div>
    </div>

    <!-- Tab 2: Topical / OTC Medications -->
    <div
      v-else-if="activeTab === 'topical'"
      class="space-y-4"
    >
      <div class="flex items-center justify-between">
        <h4 class="text-xs font-bold tracking-wider text-gray-500 uppercase">
          Standard Over-the-Counter Options
        </h4>
        <span class="text-[11px] font-medium text-gray-400">First-line topical interventions</span>
      </div>

      <div class="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <div
          v-for="med in plan.medications"
          :key="med.id"
          class="flex flex-col justify-between rounded-xl border border-gray-100/90 bg-white p-4 shadow-2xs transition-colors hover:border-teal-100 hover:bg-gray-50/60"
        >
          <div>
            <!-- Med Header -->
            <div class="mb-2 flex items-start justify-between gap-2">
              <div class="min-w-0">
                <h5 class="text-sm font-bold text-gray-900">{{ med.name }}</h5>
                <div class="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    class="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold"
                    :class="
                      med.category.includes('Rx')
                        ? 'border border-amber-200/80 bg-amber-100/70 text-amber-900'
                        : 'bg-teal-100/70 text-teal-800'
                    "
                  >
                    {{ med.category }}
                  </span>
                  <span
                    class="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500"
                  >
                    <Icon
                      name="lucide:clock"
                      class="text-xs text-gray-400"
                    />
                    {{ med.frequency }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Purpose -->
            <p class="mb-3 text-xs leading-relaxed text-gray-600">
              <span class="font-semibold text-gray-700">Action:</span> {{ med.purpose }}
            </p>

            <!-- Instructions List -->
            <div class="mb-3 space-y-1.5">
              <span class="text-[11px] font-bold text-gray-500 uppercase">How to Apply:</span>
              <ul class="space-y-1 text-xs text-gray-700">
                <li
                  v-for="(step, sIdx) in med.instructions"
                  :key="sIdx"
                  class="flex items-start gap-2"
                >
                  <span
                    class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[10px] font-bold text-teal-700"
                  >
                    {{ sIdx + 1 }}
                  </span>
                  <span class="leading-relaxed">{{ step }}</span>
                </li>
              </ul>
            </div>

            <!-- Precautions Box (Collapsible) -->
            <div
              v-if="med.precautions && expandedMedications[med.id]"
              class="mb-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-900"
            >
              <div class="flex items-center gap-1.5 font-bold">
                <Icon
                  name="lucide:alert-triangle"
                  class="text-amber-600"
                />
                <span>Precautions:</span>
              </div>
              <p class="mt-1 leading-relaxed text-amber-800">{{ med.precautions }}</p>
            </div>
          </div>

          <!-- Bottom Card Buttons -->
          <div class="mt-2 flex items-center justify-between border-t border-gray-200/60 pt-2.5">
            <button
              v-if="med.precautions"
              type="button"
              @click="toggleMedicationDetails(med.id)"
              class="group inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
            >
              <span>{{ expandedMedications[med.id] ? 'Hide Precautions' : 'Precautions' }}</span>
              <Icon
                :name="expandedMedications[med.id] ? 'lucide:chevron-up' : 'lucide:chevron-down'"
                class="text-xs transition-transform"
              />
            </button>
            <div v-else></div>

            <button
              type="button"
              @click="handleCopyMedication(med)"
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 shadow-2xs transition-colors hover:bg-gray-50 active:scale-95"
            >
              <Icon
                :name="copiedMedicationId === med.id ? 'lucide:check' : 'lucide:copy'"
                class="text-xs"
                :class="copiedMedicationId === med.id ? 'text-emerald-600' : 'text-gray-500'"
              />
              <span>{{ copiedMedicationId === med.id ? 'Copied' : 'Copy Steps' }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Tab 3: When to See a Doctor -->
    <div
      v-else
      class="space-y-4"
    >
      <div class="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <div class="flex items-center gap-2.5 text-amber-900">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700"
          >
            <Icon
              name="lucide:alert-triangle"
              class="text-base"
            />
          </div>
          <div>
            <h4 class="text-sm font-bold">Red-Flag Symptoms & Medical Escalation</h4>
            <p class="text-xs text-amber-800">
              Schedule an in-person doctor appointment if you encounter any of these indicators:
            </p>
          </div>
        </div>

        <ul class="mt-4 space-y-2.5 border-t border-amber-200/70 pt-3">
          <li
            v-for="(reason, idx) in plan.whenToSeeDoctor"
            :key="idx"
            class="flex items-start gap-2.5 text-xs text-amber-950"
          >
            <Icon
              name="lucide:shield-alert"
              class="mt-0.5 shrink-0 text-sm text-amber-600"
            />
            <span class="leading-relaxed font-medium">{{ reason }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- Medical References & Citations Footer -->
    <div class="mt-6 border-t border-gray-100 pt-4">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Icon
            name="solar:verified-check-bold"
            class="text-base text-emerald-600"
          />
          <h4 class="text-xs font-bold tracking-wider text-gray-500 uppercase">
            Medical References & Evidence Sources
          </h4>
        </div>
        <span class="text-[11px] font-medium text-gray-400">Peer-reviewed clinical citations</span>
      </div>

      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <a
          v-for="(refItem, rIdx) in plan.references"
          :key="rIdx"
          :href="refItem.url"
          target="_blank"
          rel="noopener noreferrer"
          class="group flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3 transition-all hover:border-teal-300 hover:bg-teal-50/20"
        >
          <div class="min-w-0">
            <span class="block text-[11px] font-bold text-teal-800">
              {{ refItem.organization }}
            </span>
            <span class="block truncate text-xs text-gray-600 group-hover:text-gray-900">
              {{ refItem.title }}
            </span>
          </div>
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 transition-colors group-hover:bg-teal-100 group-hover:text-teal-700"
          >
            <Icon
              name="lucide:external-link"
              class="text-xs"
            />
          </div>
        </a>
      </div>
    </div>

    <!-- Educational Disclaimer -->
    <div
      class="mt-4 flex items-start gap-2.5 rounded-lg border border-gray-100 bg-gray-50/70 p-3 text-gray-600"
    >
      <Icon
        name="solar:info-circle-bold"
        class="mt-0.5 shrink-0 text-sm text-gray-400"
      />
      <p class="text-[11px] leading-relaxed">
        <span class="font-semibold text-gray-700">Educational Notice:</span>
        {{ plan.disclaimer }}
      </p>
    </div>
  </section>
</template>
