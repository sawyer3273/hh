<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const showNav = computed(() => Boolean(auth.authenticated) && route.name !== 'login');

async function logout(): Promise<void> {
  await auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <header v-if="showNav" class="app-header">
    <div class="app-header-inner">
      <RouterLink class="brand" to="/">HH Tracker</RouterLink>
      <nav class="nav">
        <RouterLink to="/">Парсеры</RouterLink>
        <RouterLink to="/runs">Запуски</RouterLink>
        <RouterLink to="/settings">Настройки</RouterLink>
      </nav>
      <Button label="Выйти" size="small" severity="secondary" text @click="logout" />
    </div>
  </header>
  <RouterView />
</template>

<style scoped>
.app-header {
  background: #fff;
  border-bottom: 1px solid var(--hh-border);
}

.app-header-inner {
  max-width: 1360px;
  margin: 0 auto;
  padding: 10px 24px;
  display: flex;
  align-items: center;
  gap: 24px;
}

.brand {
  font-weight: 700;
  font-size: 16px;
  color: var(--hh-text);
}

.brand:hover {
  text-decoration: none;
}

.nav {
  display: flex;
  gap: 16px;
  flex: 1;
}

.nav a {
  color: var(--hh-muted);
  font-weight: 500;
}

.nav a.router-link-active {
  color: var(--hh-accent);
}

.nav a:hover {
  text-decoration: none;
  color: var(--hh-text);
}
</style>
