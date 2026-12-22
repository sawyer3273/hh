import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api } from '../api';

export const useAuthStore = defineStore('auth', () => {
  const authenticated = ref<boolean | null>(null);

  async function fetchMe(): Promise<boolean> {
    try {
      const result = await api.get<{ authenticated: boolean }>('/api/auth/me');
      authenticated.value = result.authenticated;
    } catch {
      authenticated.value = false;
    }
    return Boolean(authenticated.value);
  }

  async function login(password: string): Promise<void> {
    await api.post<{ ok: true }>('/api/auth/login', { password });
    authenticated.value = true;
  }

  async function logout(): Promise<void> {
    try {
      await api.post<{ ok: true }>('/api/auth/logout');
    } finally {
      authenticated.value = false;
    }
  }

  function markUnauthenticated(): void {
    authenticated.value = false;
  }

  return { authenticated, fetchMe, login, logout, markUnauthenticated };
});
