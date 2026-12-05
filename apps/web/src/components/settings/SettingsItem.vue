<template>
  <div class="settings-item">
    <div class="settings-item__title">
      {{ title }}
    </div>
    <div class="settings-item__meta">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  title: string;
}>();
</script>
