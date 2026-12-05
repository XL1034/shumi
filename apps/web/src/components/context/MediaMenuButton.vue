<template>
  <q-btn
    class="media-menu-trigger"
    flat
    round
    size="sm"
    icon="more_horiz"
    :aria-label="t('player.more')"
    aria-haspopup="menu"
    @click.stop="open"
  >
    <q-tooltip>{{ t('player.more') }}</q-tooltip>
  </q-btn>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useContextMenuStore, type MenuBinding } from 'src/stores/contextMenu';

const props = defineProps<{ menu: MenuBinding }>();
const { t } = useI18n();
const contextMenu = useContextMenuStore();
function open(event: Event): void {
  void contextMenu.open(event as MouseEvent, props.menu, event.currentTarget as HTMLElement);
}
</script>

<style lang="scss">
@media (pointer: coarse) {
  .media-menu-trigger {
    min-width: 44px;
    min-height: 44px;
  }
  .track-row__actions,
  .queue-item__actions {
    opacity: 1;
  }
}
</style>
