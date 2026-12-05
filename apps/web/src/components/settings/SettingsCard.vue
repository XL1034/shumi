<template>
  <section class="settings-card">
    <div class="settings-card__title">
      {{ title }}
    </div>
    <div class="settings-card__body" :class="bodyClass">
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
defineProps<{
  title: string;
  bodyClass?: string;
}>();
</script>
