<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="queue-dialog">
      <q-card-section>
        <div class="queue-dialog__title">
          {{ title }}
        </div>
      </q-card-section>

      <q-card-section class="queue-dialog__body">
        <q-input
          :model-value="textValue"
          dense
          borderless
          class="settings-input"
          :placeholder="placeholder"
          @update:model-value="emit('update:textValue', $event)"
          @keydown.enter.prevent="emit('confirm')"
        />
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
  textValue: string;
  title: string;
  placeholder: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmColor?: string;
  confirmDisabled?: boolean;
}>(), {
  confirmColor: 'primary',
  confirmDisabled: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  'update:textValue': [value: string | number | null];
  confirm: [];
}>();
</script>
