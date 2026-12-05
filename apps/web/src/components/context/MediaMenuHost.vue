<template>
  <span
    class="media-menu-anchor"
    :style="{ left: `${menu.position.x}px`, top: `${menu.position.y}px` }"
  >
    <q-menu
      v-model="menu.visible"
      no-parent-event
      anchor="top left"
      self="top left"
      :aria-label="t('player.more')"
      class="media-menu"
      @keydown.stop="handleKeydown"
      @before-show="levels = []"
      @hide="finishHide"
    >
      <q-list ref="listElement" role="presentation">
        <q-item
          v-if="levels.length"
          clickable
          tag="button"
          role="menuitem"
          tabindex="-1"
          @click="back"
        >
          <q-item-section avatar><q-icon name="arrow_back" /></q-item-section>
          <q-item-section>{{ t('menu.back') }}</q-item-section>
        </q-item>
        <template v-for="item in activeItems" :key="item.key">
          <q-separator v-if="item.separator" />
          <q-item
            clickable
            tag="button"
            role="menuitem"
            tabindex="-1"
            :data-menu-key="item.key"
            :data-autofocus="
              item.key === activeItems.find((candidate) => !candidate.disabled)?.key
                ? ''
                : undefined
            "
            :disable="item.disabled || busy"
            :aria-disabled="item.disabled || busy"
            :aria-haspopup="item.children ? 'menu' : undefined"
            :class="{ 'media-menu__danger': item.danger }"
            @click="choose(item)"
          >
            <q-item-section avatar><q-icon :name="item.icon || 'more_horiz'" /></q-item-section>
            <q-item-section>{{ item.label }}</q-item-section>
            <q-item-section v-if="item.children" side
              ><q-icon name="chevron_right"
            /></q-item-section>
          </q-item>
        </template>
      </q-list>
    </q-menu>
  </span>

  <TrackShareDialog
    :model-value="dialogs.shareTrack !== null"
    :track="dialogs.shareTrack"
    @update:model-value="!$event && (dialogs.shareTrack = null)"
  />
  <CollectionShareDialog
    :model-value="dialogs.shareCollection !== null"
    :collection="dialogs.shareCollection"
    @update:model-value="!$event && (dialogs.shareCollection = null)"
  />
  <FolderShareDialog
    :model-value="dialogs.shareFolder !== null"
    :folder-path="dialogs.shareFolder?.path ?? null"
    :folder-name="dialogs.shareFolder?.name ?? ''"
    @update:model-value="!$event && (dialogs.shareFolder = null)"
  />

  <q-dialog
    v-model="dialogs.collectionOpen"
    :persistent="dialogBusy"
    @hide="!dialogs.collectionOpen && (dialogs.tracks = [])"
  >
    <q-card class="queue-dialog">
      <q-card-section>
        <div class="queue-dialog__title">{{ t('collections.dialogTitle') }}</div>
        <div class="queue-dialog__meta">
          {{ t('collections.dialogMeta', { count: dialogs.tracks.length }) }}
        </div>
      </q-card-section>
      <q-card-section class="queue-dialog__body">
        <q-select
          v-model="selectedCollectionId"
          :options="collectionOptions"
          emit-value
          map-options
          :label="t('collections.listTitle')"
          :disable="dialogBusy"
        />
        <q-input
          v-model="newCollectionName"
          :label="t('collections.newCollectionPlaceholder')"
          :disable="dialogBusy"
          @keydown.enter.prevent="saveCollection(true)"
        />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" :disable="dialogBusy" v-close-popup />
        <q-btn
          flat
          no-caps
          :label="t('collections.addToExisting')"
          :loading="dialogBusy"
          :disable="selectedCollectionId === null || !dialogs.tracks.length"
          @click="saveCollection(false)"
        />
        <q-btn
          unelevated
          color="primary"
          no-caps
          :label="t('collections.createCollection')"
          :loading="dialogBusy"
          :disable="!newCollectionName.trim() || !dialogs.tracks.length"
          @click="saveCollection(true)"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>

  <q-dialog
    :model-value="dialogs.prompt !== null"
    :persistent="dialogBusy"
    @update:model-value="!$event && (dialogs.prompt = null)"
  >
    <q-card class="queue-dialog">
      <q-card-section
        ><div class="queue-dialog__title">{{ dialogs.prompt?.title }}</div></q-card-section
      >
      <q-card-section
        ><q-input
          v-model="nameDraft"
          autofocus
          :disable="dialogBusy"
          :label="dialogs.prompt?.title"
          @keydown.enter.prevent="saveName"
      /></q-card-section>
      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" :disable="dialogBusy" v-close-popup />
        <q-btn
          unelevated
          color="primary"
          no-caps
          :label="t('common.save')"
          :loading="dialogBusy"
          :disable="!nameDraft.trim()"
          @click="saveName"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
  <q-dialog
    :model-value="dialogs.confirmation !== null"
    :persistent="dialogBusy"
    @update:model-value="!$event && (dialogs.confirmation = null)"
  >
    <q-card class="queue-dialog">
      <q-card-section>
        <div class="queue-dialog__title">{{ dialogs.confirmation?.title }}</div>
        <p>{{ dialogs.confirmation?.message }}</p>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" :disable="dialogBusy" v-close-popup />
        <q-btn
          unelevated
          color="negative"
          no-caps
          :label="t('menu.remove')"
          :loading="dialogBusy"
          @click="confirmRemove"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useQuasar, type QList } from 'quasar';
import { useContextMenuStore, type MenuAction } from 'src/stores/contextMenu';
import { useMediaDialogsStore } from 'src/stores/mediaDialogs';
import { useCollectionsStore } from 'src/stores/collections';
import TrackShareDialog from 'src/components/dialogs/TrackShareDialog.vue';
import CollectionShareDialog from 'src/components/dialogs/CollectionShareDialog.vue';
import FolderShareDialog from 'src/components/dialogs/FolderShareDialog.vue';

const menu = useContextMenuStore();
const dialogs = useMediaDialogsStore();
const collections = useCollectionsStore();
const route = useRoute();
const { t } = useI18n();
const $q = useQuasar();
const listElement = ref<QList | null>(null);
const levels = ref<MenuAction[][]>([]);
const activeItems = computed(() => levels.value.at(-1) ?? menu.items);
const busy = ref(false);
const dialogBusy = ref(false);
const selectedCollectionId = ref<number | null>(null);
const newCollectionName = ref('');
const nameDraft = ref('');
const collectionOptions = computed(() =>
  collections.items
    .filter((item) => item.systemKey === null)
    .map((item) => ({ label: item.name, value: item.id })),
);

function finishHide(): void {
  if (menu.visible) return;
  levels.value = [];
  menu.items = [];
  menu.owner = null;
}

function reportError(error: unknown): void {
  console.error(error);
  $q.notify({ type: 'negative', message: t('menu.failed') });
}

async function run(action: () => unknown): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

function buttons(): HTMLButtonElement[] {
  return Array.from(
    listElement.value?.$el.querySelectorAll('button:not([disabled]):not([aria-disabled="true"])') ??
      [],
  );
}

function focusItem(index: number): void {
  const items = buttons();
  items[(index + items.length) % items.length]?.focus();
}

async function back(): Promise<void> {
  levels.value.pop();
  await nextTick();
  focusItem(0);
}

async function choose(item: MenuAction): Promise<void> {
  if (item.disabled || busy.value) return;
  if (item.children) {
    levels.value.push(item.children);
    await nextTick();
    focusItem(0);
    return;
  }
  menu.close();
  if (!item.run) return;
  busy.value = true;
  const dismiss = $q.notify({
    message: t('menu.working'),
    spinner: true,
    timeout: 0,
    group: false,
  });
  try {
    await run(item.run);
  } finally {
    busy.value = false;
    dismiss();
  }
}

function handleKeydown(event: KeyboardEvent): void {
  const items = buttons();
  const index = items.indexOf(document.activeElement as HTMLButtonElement);
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    focusItem(
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : index + (event.key === 'ArrowDown' ? 1 : -1),
    );
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault();
    menu.close();
  } else if (event.key === 'ArrowLeft' && levels.value.length) {
    event.preventDefault();
    void back();
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    const key = items[index]?.dataset.menuKey;
    const item = activeItems.value.find((item) => item.key === key);
    if (item?.children) void choose(item);
  }
}

async function saveCollection(create: boolean): Promise<void> {
  if (
    dialogBusy.value ||
    !dialogs.tracks.length ||
    (create ? !newCollectionName.value.trim() : selectedCollectionId.value === null)
  )
    return;
  dialogBusy.value = true;
  const saved = await run(() =>
    create
      ? collections.create(newCollectionName.value.trim(), dialogs.tracks)
      : collections.addTracks(selectedCollectionId.value!, dialogs.tracks),
  );
  dialogBusy.value = false;
  if (saved) dialogs.collectionOpen = false;
}

async function saveName(): Promise<void> {
  if (dialogBusy.value || !dialogs.prompt || !nameDraft.value.trim()) return;
  dialogBusy.value = true;
  const saved = await run(() => dialogs.prompt!.save(nameDraft.value.trim()));
  dialogBusy.value = false;
  if (saved) dialogs.prompt = null;
}

async function confirmRemove(): Promise<void> {
  if (dialogBusy.value || !dialogs.confirmation) return;
  dialogBusy.value = true;
  const saved = await run(dialogs.confirmation.run);
  dialogBusy.value = false;
  if (saved) dialogs.confirmation = null;
}

watch(
  () => dialogs.collectionOpen,
  async (open) => {
    if (!open) return;
    newCollectionName.value = '';
    selectedCollectionId.value = null;
    dialogBusy.value = true;
    await run(() => collections.load());
    selectedCollectionId.value = collectionOptions.value[0]?.value ?? null;
    dialogBusy.value = false;
  },
);
watch(
  () => dialogs.prompt,
  (prompt) => {
    nameDraft.value = prompt?.value ?? '';
  },
);
watch(
  () => route.fullPath,
  () => menu.close(),
);
</script>

<style lang="scss">
@media (prefers-reduced-motion: reduce) {
  .media-menu {
    transition: none !important;
  }
}

.media-menu-anchor {
  position: fixed;
  width: 1px;
  height: 1px;
  pointer-events: none;
}
.media-menu {
  min-width: 240px;
  max-width: min(360px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  background: var(--panel-bg);
  color: var(--text-main);
  border: 1px solid var(--panel-border);
  .q-item {
    width: 100%;
    text-align: start;
    min-height: 44px;
    font: inherit;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: inherit;
  }
  .q-item__section--avatar {
    min-width: 36px;
  }
  .q-item__section--side {
    color: inherit;
  }
  .q-separator {
    background: var(--panel-border);
  }
  .q-item:focus-visible {
    outline: 2px solid var(--accent-strong);
    outline-offset: -2px;
  }
  .media-menu__danger {
    color: var(--text-danger);
  }
}
</style>
