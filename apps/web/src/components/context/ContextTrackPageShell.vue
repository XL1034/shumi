<template>
  <section class="context-page">
    <div class="context-page__sticky-head">
      <ContextPageHeader :menu="menu" :eyebrow="eyebrow" :title="title">
        <template v-if="$slots.actions" #actions>
          <slot name="actions" />
        </template>
      </ContextPageHeader>

      <div v-if="$slots.meta" class="context-header__breadcrumbs">
        <slot name="meta" />
      </div>
    </div>

    <slot v-if="$slots.hero" name="hero" />
    <slot />
  </section>
</template>

<script setup lang="ts">
import type { MenuBinding } from 'src/stores/contextMenu';
import ContextPageHeader from 'src/components/context/ContextPageHeader.vue';

defineProps<{
  title: string;
  menu?: MenuBinding | undefined;
  eyebrow?: string | undefined;
}>();
</script>
