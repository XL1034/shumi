<template>
  <div v-context-menu="menu" class="context-hero" :class="{ 'context-hero--compact': compact }">
    <slot name="cover" />
    <div class="context-hero__body">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import type { MenuBinding } from 'src/stores/contextMenu';
withDefaults(
  defineProps<{
    compact?: boolean;
    menu?: MenuBinding | undefined;
  }>(),
  {
    compact: false,
  },
);
</script>
