<template>
  <q-dialog :model-value="trackTags.dialogOpen" @update:model-value="handleDialogToggle">
    <q-card class="queue-dialog track-tags-dialog">
      <q-card-section>
        <div class="queue-dialog__title">
          {{ t('tags.dialogTitle') }}
        </div>
        <div v-if="trackTags.selectedTrack" class="queue-dialog__meta">
          {{ trackTags.selectedTrack.name }}
        </div>
      </q-card-section>

      <q-card-section class="queue-dialog__body">
        <p v-if="trackTags.accessState !== 'writable'" role="status">
          {{ t(`tags.${trackTags.accessState}`) }}
        </p>
        <q-banner
          v-if="hasEncodingIssue"
          dense
          rounded
          class="track-tags-dialog__encoding-warning"
        >
          <template #avatar>
            <q-icon name="warning_amber" />
          </template>
          {{ t('tags.encodingPreview') }}
        </q-banner>

        <q-input
          v-model="trackTags.form.title"
          dense
          borderless
          class="settings-input"
          :label="t('tags.title')"
          :disable="trackTags.saving"
          :readonly="trackTags.accessState !== 'writable'"
          autofocus
          @keydown.enter.prevent="save"
        />
        <q-input
          v-model="trackTags.form.artist"
          dense
          borderless
          class="settings-input"
          :label="t('tags.artist')"
          :disable="trackTags.saving"
          :readonly="trackTags.accessState !== 'writable'"
          @keydown.enter.prevent="save"
        />
        <q-input
          v-model="trackTags.form.album"
          dense
          borderless
          class="settings-input"
          :label="t('tags.album')"
          :disable="trackTags.saving"
          :readonly="trackTags.accessState !== 'writable'"
          @keydown.enter.prevent="save"
        />
        <q-input
          v-model="trackTags.form.genre"
          dense
          borderless
          class="settings-input"
          :label="t('tags.genre')"
          :disable="trackTags.saving"
          :readonly="trackTags.accessState !== 'writable'"
          @keydown.enter.prevent="save"
        />
        <q-input
          v-model.number="trackTags.form.year"
          dense
          borderless
          class="settings-input"
          type="number"
          min="0"
          max="9999"
          :label="t('tags.year')"
          :disable="trackTags.saving"
          :readonly="trackTags.accessState !== 'writable'"
          @keydown.enter.prevent="save"
        />

        <q-expansion-item
          v-if="hasEncodingIssue"
          dense
          dense-toggle
          class="track-tags-dialog__raw"
          :label="t('tags.rawMetadata')"
        >
          <dl class="track-tags-dialog__raw-list">
            <template v-for="field in rawFields" :key="field.label">
              <dt>{{ field.label }}</dt>
              <dd>{{ field.value || '—' }}</dd>
            </template>
          </dl>
        </q-expansion-item>
      </q-card-section>

      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" :disable="trackTags.saving" @click="trackTags.close" />
        <q-btn
          unelevated
          color="primary"
          no-caps
          :label="t('common.save')"
          :loading="trackTags.saving"
          :disable="!canSave"
          @click="save"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useTrackTagsStore } from 'src/stores/trackTags';

const $q = useQuasar();
const { t } = useI18n();
const trackTags = useTrackTagsStore();

const canSave = computed(() => (
  trackTags.accessState === 'writable'
  && !trackTags.saving
  && trackTags.selectedTrack !== null
  && trackTags.form.title.trim().length > 0
));

const hasEncodingIssue = computed(() => trackTags.selectedTrack?.metadataEncodingIssue === true);

const rawFields = computed(() => {
  const track = trackTags.selectedTrack;

  if (track === null) {
    return [];
  }

  return [
    { label: t('tags.title'), value: track.rawTitle },
    { label: t('tags.artist'), value: track.rawArtist },
    { label: t('tags.album'), value: track.rawAlbum },
    { label: t('tags.genre'), value: track.rawGenre },
  ].filter((field) => field.value !== undefined && field.value !== null);
});

function normalizeOptionalText(value: string | null): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeForm(): void {
  trackTags.form.title = trackTags.form.title.trim();
  trackTags.form.artist = normalizeOptionalText(trackTags.form.artist);
  trackTags.form.album = normalizeOptionalText(trackTags.form.album);
  trackTags.form.genre = normalizeOptionalText(trackTags.form.genre);

  if (trackTags.form.year === null || trackTags.form.year === undefined || String(trackTags.form.year).length === 0) {
    trackTags.form.year = null;
  }
}

function handleDialogToggle(open: boolean): void {
  if (!open) {
    trackTags.close();
  }
}

async function save(): Promise<void> {
  if (!canSave.value) {
    return;
  }

  normalizeForm();

  try {
    await trackTags.save();
    $q.notify({ type: 'positive', message: t('tags.saved') });
  } catch (error) {
    console.error(error);
    $q.notify({ type: 'negative', message: trackTags.accessState === 'writable' ? t('tags.failed') : t(`tags.${trackTags.accessState}`) });
  }
}
</script>
