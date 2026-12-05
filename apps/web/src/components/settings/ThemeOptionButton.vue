<template>
  <button
    type="button"
    class="theme-chip"
    :class="{ 'theme-chip--active': active }"
    @click="$emit('select')"
  >
    <span class="theme-chip__swatch" :style="{ background: color }" />
    <span>{{ label }}</span>
  </button>
</template>

<script setup lang="ts">
defineEmits<{
  select: [];
}>();

defineProps<{
  label: string;
  color: string;
  active: boolean;
}>();
</script>
