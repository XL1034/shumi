<template>
  <q-input
    :model-value="modelValue"
    dense
    borderless
    :placeholder="placeholder"
    class="nav-panel__search"
    @update:model-value="emit('update:modelValue', $event)"
    @keydown.enter.prevent="emit('commit', modelValue)"
  >
    <template #prepend>
      <q-icon name="search" />
    </template>
  </q-input>
</template>

<script setup lang="ts">
defineProps<{
  modelValue: string;
  placeholder: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string | number | null];
  commit: [value: string];
}>();
</script>
