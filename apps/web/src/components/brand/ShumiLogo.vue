<template>
  <img
    class="shumi-logo"
    :class="`shumi-logo--${size}`"
    :src="source"
    alt="Shumi"
    width="940"
    height="256"
  >
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  inverse?: boolean;
  size?: 'small' | 'medium' | 'large';
}>(), {
  inverse: false,
  size: 'medium',
});

const source = computed(() => (
  props.inverse
    ? '/brand/shumi-logo-horizontal-light.svg'
    : '/brand/shumi-logo-horizontal.svg'
));
</script>

<style scoped>
.shumi-logo {
  display: block;
  width: auto;
  max-width: 100%;
  object-fit: contain;
  object-position: left center;
}

.shumi-logo--small {
  height: 38px;
}

.shumi-logo--medium {
  height: 46px;
}

.shumi-logo--large {
  height: 58px;
}
</style>
