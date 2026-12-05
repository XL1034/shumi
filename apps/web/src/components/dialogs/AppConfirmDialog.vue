<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="queue-dialog">
      <q-card-section>
        <div class="queue-dialog__title">
          {{ title }}
        </div>
        <div v-if="message" class="queue-dialog__meta">
          {{ message }}
        </div>
      </q-card-section>

      <q-card-actions align="right">
        <q-btn flat no-caps :label="cancelLabel" @click="emit('update:modelValue', false)" />
        <q-btn
          unelevated
          :color="confirmColor"
          no-caps
          :disable="confirmDisabled"
          :label="confirmLabel"
          @click="emit('confirm')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  modelValue: boolean;
  title: string;
  message?: string | undefined;
  confirmLabel: string;
  cancelLabel: string;
  confirmColor?: string;
  confirmDisabled?: boolean;
}>(), {
  confirmColor: 'negative',
  confirmDisabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  confirm: [];
}>();
</script>
