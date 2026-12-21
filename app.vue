<template>
  <div>
    <template v-if="isAdmin"><NuxtPage /></template>
    <template v-else
      ><a href="#main-content" class="skip-link">Skip to content</a>
      <SiteNav :show-faq="true" />
      <main id="main-content"><NuxtPage /></main>
      <SiteFooter
    /></template>
  </div>
</template>
<script setup lang="ts">
const route = useRoute();
const isAdmin = computed(() => route.path.replace(/\/$/, "") === "/admin");
</script>
