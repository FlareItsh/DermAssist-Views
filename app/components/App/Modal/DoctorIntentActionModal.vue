<script setup lang="ts">
  import { computed } from 'vue'
  import { toast } from 'vue-sonner'
  import { conversationService } from '~/api/conversation/ConversationService'
  import { useDoctorIntent } from '~/composables/useDoctorIntent'
  import { useStorage } from '~/composables/useStorage'

  const props = defineProps<{
    modelValue: boolean
  }>()
  const emit = defineEmits<{
    (e: 'update:modelValue', val: boolean): void
  }>()

  const { getDoctorIntent, clearDoctorIntent } = useDoctorIntent()
  const { getStorageUrl } = useStorage()

  const intent = computed(() => getDoctorIntent())

  const isOpen = computed({
    get: () => props.modelValue,
    set: val => emit('update:modelValue', val)
  })

  const doctorAvatar = computed(() => {
    const url = intent.value?.doctorAvatarUrl
    if (!url) return null
    return url.startsWith('http') ? url : getStorageUrl(url)
  })

  const doctorInitials = computed(() => {
    const name = intent.value?.doctorName ?? ''
    const parts = name.replace(/^Dr\.?\s*/i, '').split(' ')
    return ((parts[0]?.charAt(0) ?? '') + (parts[1]?.charAt(0) ?? '')).toUpperCase() || 'DR'
  })

  const isLoadingMessage = ref(false)

  const handleBook = () => {
    const uuid = intent.value?.doctorUuid
    if (!uuid) return
    clearDoctorIntent()
    isOpen.value = false
    navigateTo(`/Patient/Appointments?doctor=${uuid}&book=true`)
  }

  const handleSendMessage = async () => {
    const uuid = intent.value?.doctorUuid
    if (!uuid) return
    isLoadingMessage.value = true
    try {
      const res = await conversationService.create({ doctor_id: uuid })
      const convUuid = res?.data?.id || res?.id || res?.data?.uuid || res?.uuid
      clearDoctorIntent()
      isOpen.value = false
      if (convUuid) {
        await navigateTo(`/Patient/Messages/${convUuid}`)
      } else {
        await navigateTo('/Patient/Messages')
      }
    } catch (e: any) {
      console.error('Failed to start conversation:', e)
      toast.error(e?.data?.message || 'Could not start conversation. Please try again.')
    } finally {
      isLoadingMessage.value = false
    }
  }

  const handleDismiss = () => {
    clearDoctorIntent()
    isOpen.value = false
  }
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
        v-if="isOpen && intent"
        class="fixed inset-0 z-[120] flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        @keydown.esc="handleDismiss"
      >
        <!-- Backdrop: standard dark overlay without blur, consistent with other modals -->
        <div
          class="fixed inset-0 bg-black/60 transition-opacity"
          @click="handleDismiss"
        />

        <!-- Modal panel -->
        <Transition
          enter-active-class="transition duration-200 ease-out"
          enter-from-class="opacity-0 scale-95 translate-y-2"
          enter-to-class="opacity-100 scale-100 translate-y-0"
          leave-active-class="transition duration-150 ease-in"
          leave-from-class="opacity-100 scale-100 translate-y-0"
          leave-to-class="opacity-0 scale-95 translate-y-2"
          appear
        >
          <div
            v-if="isOpen && intent"
            class="modal-container bg-card border-border relative z-10 w-full max-w-sm rounded-3xl border p-7 shadow-2xl transition-all"
          >
            <!-- Close button -->
            <button
              type="button"
              class="text-muted-foreground hover:text-foreground hover:bg-muted/50 absolute top-4 right-4 z-10 cursor-pointer rounded-full p-1.5 transition-colors"
              @click="handleDismiss"
            >
              <Icon
                name="lucide:x"
                class="size-4"
              />
            </button>

            <!-- Doctor avatar -->
            <div class="flex flex-col items-center text-center">
              <div class="relative mb-4">
                <img
                  v-if="doctorAvatar"
                  :src="doctorAvatar"
                  :alt="intent.doctorName"
                  class="size-20 rounded-2xl object-cover shadow-md ring-4 ring-white"
                />
                <div
                  v-else
                  class="bg-primary/10 text-primary flex size-20 items-center justify-center rounded-2xl text-2xl font-bold shadow-md ring-4 ring-white"
                >
                  {{ doctorInitials }}
                </div>
                <span
                  class="absolute -right-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-full bg-emerald-500 shadow ring-2 ring-white"
                >
                  <Icon
                    name="lucide:check"
                    class="size-3.5 text-white"
                  />
                </span>
              </div>

              <h3 class="text-foreground text-lg leading-tight font-bold">
                {{ intent.doctorName }}
              </h3>
              <p class="text-primary mt-0.5 text-xs font-semibold">Board-Certified Dermatologist</p>

              <p class="text-muted-foreground mt-4 text-sm leading-relaxed">
                You're now signed in! How would you like to start your consultation?
              </p>
            </div>

            <!-- Action buttons -->
            <div class="mt-6 flex flex-col gap-3">
              <button
                type="button"
                class="bg-primary hover:bg-primary/90 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold text-white transition-all disabled:opacity-60"
                :disabled="isLoadingMessage"
                @click="handleBook"
              >
                <Icon
                  name="lucide:calendar-plus"
                  class="size-4"
                />
                Book an Appointment
              </button>

              <button
                type="button"
                class="border-border/80 text-foreground hover:bg-muted/50 flex w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3.5 text-sm font-bold transition-all disabled:opacity-60"
                :disabled="isLoadingMessage"
                @click="handleSendMessage"
              >
                <Icon
                  v-if="!isLoadingMessage"
                  name="lucide:message-circle"
                  class="size-4"
                />
                <Icon
                  v-else
                  name="lucide:loader-circle"
                  class="size-4 animate-spin"
                />
                {{ isLoadingMessage ? 'Opening Chat…' : 'Send a Message' }}
              </button>

              <button
                type="button"
                class="text-muted-foreground hover:text-foreground cursor-pointer pt-1 text-center text-xs font-medium transition-colors"
                @click="handleDismiss"
              >
                Maybe later
              </button>
            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>
