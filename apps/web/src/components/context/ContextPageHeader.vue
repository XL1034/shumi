<template>
  <header class="context-header" v-context-menu="menu">
    <div>
      <div v-if="eyebrow" class="context-header__eyebrow">
        {{ eyebrow }}
      </div>
      <h1 class="context-header__title">
        {{ title }}
      </h1>
    </div>
    <div v-if="$slots.actions" class="context-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { vContextMenu } from 'src/directives/contextMenu';
import type { MenuBinding } from 'src/stores/contextMenu';
defineProps<{
  title: string;
  menu?: MenuBinding | undefined;
  eyebrow?: string | undefined;
}>();
</script>
