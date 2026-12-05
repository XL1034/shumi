<template>
  <div class="nav-panel__toolbar">
    <q-btn
      v-for="mode in modes"
      :key="mode.to"
      flat
      round
      class="mode-link mode-link--icon"
      :class="{ 'mode-link--active': mode.active }"
      :icon="mode.icon"
      :aria-label="mode.label"
      @click="emit('select', mode.to)"
    >
      <q-tooltip anchor="bottom middle" self="top middle" :offset="[0, 8]">
        {{ mode.label }}
      </q-tooltip>
    </q-btn>

    <q-btn
      flat
      round
      class="mode-link mode-link--icon"
      icon="logout"
      :aria-label="logoutLabel"
      @click="emit('logout')"
    >
      <q-tooltip anchor="bottom middle" self="top middle" :offset="[0, 8]">
        {{ logoutLabel }}
      </q-tooltip>
    </q-btn>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  modes: Array<{
    to: string;
    icon: string;
    label: string;
    active: boolean;
  }>;
  logoutLabel: string;
}>();

const emit = defineEmits<{
  select: [to: string];
  logout: [];
}>();
</script>
