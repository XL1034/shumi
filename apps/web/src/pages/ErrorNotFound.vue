<template>
  <div class="context-page context-page--empty">
    <h1 class="context-header__title">
      {{ t('common.pageNotFound') }}
    </h1>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>
