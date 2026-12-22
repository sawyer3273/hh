<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Password from 'primevue/password';
import { errorMessage } from '../api';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const password = ref('');
const error = ref('');
const submitting = ref(false);

async function submit(): Promise<void> {
  if (!password.value) {
    error.value = 'Введите пароль';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    await auth.login(password.value);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.replace(redirect);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="login-wrap">
    <form class="panel login-card" @submit.prevent="submit">
      <h1 class="page-title">HH Vacancy Tracker</h1>
      <div class="form-field">
        <label for="password">Пароль</label>
        <Password
          v-model="password"
          input-id="password"
          :feedback="false"
          toggle-mask
          autocomplete="current-password"
          autofocus
          fluid
        />
      </div>
      <p v-if="error" class="error-text">{{ error }}</p>
      <Button type="submit" label="Войти" :loading="submitting" />
    </form>
  </div>
</template>

<style scoped>
.login-wrap {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.login-card {
  width: 100%;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
</style>
