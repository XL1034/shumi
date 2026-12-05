<template>
  <SettingsCard :title="t('settings.musicRootsSimple')">
    <div v-for="root in musicRoots" :key="root.path" class="settings-item">
      <div>
        <div v-if="editingRootPath !== root.path" class="settings-item__title">
          {{ root.label }}
        </div>
        <q-input
          v-else
          :model-value="editingRootLabel"
          dense
          borderless
          class="settings-input"
          :placeholder="t('settings.labelPlaceholder')"
          @update:model-value="emit('update:editingRootLabel', String($event ?? ''))"
          @keydown.enter.prevent="emit('rename-root', root.path)"
          @keydown.escape.prevent="emit('cancel-edit-root')"
        />
        <div class="settings-item__meta">
          {{ root.path }}
        </div>
      </div>
      <div class="settings-card__actions">
        <q-btn
          v-if="editingRootPath === root.path"
          flat
          no-caps
          :label="t('settings.cancelRename')"
          @click="emit('cancel-edit-root')"
        />
        <q-btn
          v-if="editingRootPath === root.path"
          unelevated
          color="primary"
          no-caps
          :disable="editingRootLabel.trim().length === 0"
          :label="t('settings.saveLabel')"
          @click="emit('rename-root', root.path)"
        />
        <q-btn
          v-else
          flat
          no-caps
          :label="t('settings.renameSource')"
          @click="emit('start-edit-root', root.path)"
        />
        <q-btn
          flat
          no-caps
          color="negative"
          :label="t('settings.removeSource')"
          @click="emit('prompt-remove-root', root.path)"
        />
      </div>
    </div>
    <q-input
      :model-value="newRootPath"
      dense
      borderless
      class="settings-input"
      :placeholder="t('settings.pathPlaceholder')"
      @update:model-value="emit('update:newRootPath', String($event ?? ''))"
    />
    <div class="settings-card__actions">
      <q-btn
        unelevated
        color="primary"
        no-caps
        :label="t('settings.addRoot')"
        @click="emit('add-root')"
      />
      <q-btn
        flat
        no-caps
        :loading="isRescanning"
        :disable="isRescanning"
        :label="t('settings.rescan')"
        @click="emit('rescan')"
      />
    </div>
  </SettingsCard>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { MusicRoot } from '@shumi/shared';
import SettingsCard from 'src/components/settings/SettingsCard.vue';

defineProps<{
  musicRoots: MusicRoot[];
  newRootPath: string;
  editingRootPath: string | null;
  editingRootLabel: string;
  isRescanning: boolean;
}>();

const emit = defineEmits<{
  'update:newRootPath': [value: string];
  'update:editingRootLabel': [value: string];
  'start-edit-root': [path: string];
  'cancel-edit-root': [];
  'rename-root': [path: string];
  'prompt-remove-root': [path: string];
  'add-root': [];
  rescan: [];
}>();

const { t } = useI18n();
</script>
