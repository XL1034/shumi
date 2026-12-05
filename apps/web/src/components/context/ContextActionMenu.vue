<template>
  <q-btn flat round icon="more_horiz">
    <q-menu anchor="bottom right" self="top right">
      <q-list dense>
        <q-item
          v-for="item in items"
          :key="item.key"
          clickable
          v-close-popup
          :disable="item.disabled === true"
          @click="emit('select', item.key)"
        >
          <q-item-section>{{ item.label }}</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script setup lang="ts" generic="T extends string">
export interface ContextActionMenuItem<T extends string> {
  key: T;
  label: string;
  disabled?: boolean;
}

defineProps<{
  items: ContextActionMenuItem<T>[];
}>();

const emit = defineEmits<{
  select: [key: T];
}>();
</script>
