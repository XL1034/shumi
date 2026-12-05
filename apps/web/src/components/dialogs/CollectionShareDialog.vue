<template>
  <q-dialog :model-value="modelValue" @update:model-value="handleDialogUpdate">
    <q-card class="queue-dialog track-share-dialog">
      <q-card-section>
        <div class="queue-dialog__title">
          {{ t('share.collectionTitle') }}
        </div>
        <div v-if="collection" class="queue-dialog__meta">
          {{ collection.name }} - {{ t('layout.tracksCount', { count: collection.trackCount }) }}
        </div>
      </q-card-section>

      <q-card-section class="queue-dialog__body">
        <div class="track-share-dialog__label">
          {{ t('share.ttlLabel') }}
        </div>
        <div class="track-share-dialog__ttl" role="radiogroup" :aria-label="t('share.ttlLabel')">
          <q-btn
            v-for="hours in ttlOptions"
            :key="hours"
            no-caps
            unelevated
            class="track-share-dialog__ttl-button"
            :class="{ 'track-share-dialog__ttl-button--active': ttlHours === hours }"
            :label="formatTtlOption(hours)"
            :aria-pressed="ttlHours === hours"
            @click="ttlHours = hours"
          />
        </div>

        <q-input
          v-if="shareUrl"
          :model-value="shareUrl"
          readonly
          dense
          borderless
          class="settings-input"
          :label="t('share.linkLabel')"
        >
          <template #append>
            <q-btn
              flat
              round
              icon="content_copy"
              :aria-label="t('share.copy')"
              @click="copyLink"
            />
          </template>
        </q-input>

        <div v-if="expiresAtLabel" class="track-share-dialog__expires">
          {{ t('share.expiresAt', { value: expiresAtLabel }) }}
        </div>
      </q-card-section>

      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" :disable="creating" @click="close" />
        <q-btn
          unelevated
          color="primary"
          no-caps
          :loading="creating"
          :disable="collection === null"
          :label="shareUrl ? t('share.createNew') : t('share.create')"
          @click="createShare"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { copyToClipboard, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  TRACK_SHARE_TTL_HOURS,
  type CollectionDetails,
  type CreateCollectionShareResponse,
  type TrackShareTtlHours,
} from '@shumi/shared';
import { api } from 'boot/axios';

const props = defineProps<{
  modelValue: boolean;
  collection: CollectionDetails | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const $q = useQuasar();
const { t, locale } = useI18n();
const ttlOptions = TRACK_SHARE_TTL_HOURS;
const ttlHours = ref<TrackShareTtlHours>(TRACK_SHARE_TTL_HOURS[0]);
const creating = ref(false);
const shareUrl = ref('');
const expiresAt = ref<string | null>(null);

const expiresAtLabel = computed(() => {
  if (expiresAt.value === null) {
    return '';
  }

  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(expiresAt.value));
});

function resetShareState(): void {
  ttlHours.value = TRACK_SHARE_TTL_HOURS[0];
  shareUrl.value = '';
  expiresAt.value = null;
  creating.value = false;
}

function close(): void {
  emit('update:modelValue', false);
}

function formatTtlOption(hours: TrackShareTtlHours): string {
  return hours === 168
    ? t('share.ttlDays', { count: hours / 24 })
    : t('share.ttlHours', { count: hours });
}

function handleDialogUpdate(value: boolean): void {
  emit('update:modelValue', value);
}

async function copyLink(): Promise<void> {
  if (shareUrl.value.length === 0) {
    return;
  }

  await copyToClipboard(shareUrl.value);
  $q.notify({ type: 'positive', message: t('share.copied') });
}

async function createShare(): Promise<void> {
  if (props.collection === null || creating.value) {
    return;
  }

  creating.value = true;

  try {
    const response = await api.post<CreateCollectionShareResponse>('/share-links/collection', {
      collectionId: props.collection.id,
      ttlHours: ttlHours.value,
    });

    shareUrl.value = response.data.url;
    expiresAt.value = response.data.expiresAt;
    await copyLink();
  } catch {
    $q.notify({ type: 'negative', message: t('share.failed') });
  } finally {
    creating.value = false;
  }
}

watch(
  () => [props.modelValue, props.collection?.id] as const,
  ([modelValue]) => {
    if (modelValue) {
      resetShareState();
    }
  },
);
</script>
