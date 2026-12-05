<template>
  <q-dialog
    :model-value="queueReplacement.isOpen"
    @update:model-value="handleModelUpdate"
  >
    <q-card class="queue-dialog">
      <q-card-section>
        <div class="queue-dialog__title">
          {{ t('player.replaceDirtyQueueTitle') }}
        </div>
        <div class="queue-dialog__meta">
          {{ t('player.replaceDirtyQueueBody') }}
        </div>
      </q-card-section>

      <q-card-actions class="queue-replacement-dialog__actions">
        <div class="queue-replacement-dialog__safe-actions">
          <q-btn flat no-caps :label="t('player.cancelReplaceQueue')" @click="choose('cancel')" />
          <q-btn flat no-caps :label="t('player.addToQueue')" @click="choose('add-queue')" />
          <q-btn flat no-caps :label="t('player.playNext')" @click="choose('play-next')" />
        </div>
        <q-btn
          unelevated
          color="primary"
          no-caps
          class="queue-replacement-dialog__replace"
          :label="t('player.replaceQueue')"
          @click="choose('replace')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useQueueReplacementStore, type QueueReplacementChoice } from 'src/stores/queueReplacement';

const { t } = useI18n();
const queueReplacement = useQueueReplacementStore();

function choose(choice: QueueReplacementChoice): void {
  queueReplacement.choose(choice);
}

function handleModelUpdate(value: boolean): void {
  if (!value) {
    queueReplacement.choose('cancel');
  }
}
</script>

<style scoped lang="scss">
.queue-replacement-dialog__actions {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  padding: 8px 16px 16px;
}

.queue-replacement-dialog__safe-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.queue-replacement-dialog__safe-actions :deep(.q-btn),
.queue-replacement-dialog__replace {
  min-height: 40px;
}

.queue-replacement-dialog__safe-actions :deep(.q-btn__content),
.queue-replacement-dialog__replace :deep(.q-btn__content) {
  white-space: normal;
  line-height: 1.2;
  text-align: center;
}

.queue-replacement-dialog__replace {
  align-self: flex-end;
  min-width: 168px;
}

@media (max-width: 520px) {
  .queue-replacement-dialog__safe-actions {
    grid-template-columns: 1fr;
  }

  .queue-replacement-dialog__replace {
    align-self: stretch;
  }
}
</style>
