<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import InputNumber from 'primevue/inputnumber';
import InputText from 'primevue/inputtext';
import Textarea from 'primevue/textarea';
import type { AppSettings } from '@hh/shared';
import { api, errorMessage } from '../api';

const form = reactive<AppSettings>({
  intervalMinutes: 5,
  collectionEnabled: true,
  delayMinSec: 2,
  delayMaxSec: 5,
  userAgent: '',
  proxyUrl: '',
  telegramEnabled: false,
});

const loading = ref(true);
const saving = ref(false);
const error = ref('');
const saved = ref(false);

function apply(settings: AppSettings): void {
  form.intervalMinutes = settings.intervalMinutes;
  form.collectionEnabled = settings.collectionEnabled;
  form.delayMinSec = settings.delayMinSec;
  form.delayMaxSec = settings.delayMaxSec;
  form.userAgent = settings.userAgent;
  form.proxyUrl = settings.proxyUrl;
  form.telegramEnabled = settings.telegramEnabled;
}

onMounted(async () => {
  try {
    const response = await api.get<{ item: AppSettings }>('/api/settings');
    apply(response.item);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

async function save(): Promise<void> {
  error.value = '';
  saved.value = false;
  saving.value = true;
  try {
    const response = await api.put<{ item: AppSettings }>('/api/settings', { ...form });
    apply(response.item);
    saved.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <h1 class="page-title">Настройки</h1>

    <p v-if="loading" class="muted">Загрузка…</p>

    <form v-else class="panel settings-form" @submit.prevent="save">
      <div class="form-row">
        <div class="form-field">
          <label for="set-interval">Интервал сбора, минут (1–720)</label>
          <InputNumber id="set-interval" v-model="form.intervalMinutes" :min="1" :max="720" />
          <span class="hint">Как часто планировщик запускает сбор по всем включённым парсерам.</span>
        </div>
        <div class="form-field">
          <label>Автосбор по расписанию</label>
          <div class="row-actions" style="min-height: 36px">
            <Checkbox v-model="form.collectionEnabled" input-id="set-enabled" binary />
            <label for="set-enabled">включён</label>
          </div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-field">
          <label for="set-delay-min">Минимальная пауза между запросами, сек (0–120)</label>
          <InputNumber id="set-delay-min" v-model="form.delayMinSec" :min="0" :max="120" />
        </div>
        <div class="form-field">
          <label for="set-delay-max">Максимальная пауза, сек (0–120)</label>
          <InputNumber id="set-delay-max" v-model="form.delayMaxSec" :min="0" :max="120" />
        </div>
      </div>

      <div class="form-field">
        <label for="set-ua">User-Agent</label>
        <Textarea id="set-ua" v-model="form.userAgent" rows="2" auto-resize />
      </div>

      <div class="form-field">
        <label for="set-proxy">Прокси (http://host:port), можно пусто</label>
        <InputText id="set-proxy" v-model="form.proxyUrl" placeholder="http://user:pass@host:port" />
      </div>

      <div class="form-field">
        <label>Уведомления в Telegram</label>
        <div class="row-actions" style="min-height: 36px">
          <Checkbox v-model="form.telegramEnabled" input-id="set-tg" binary />
          <label for="set-tg">включить (токен и чат задаются в .env)</label>
        </div>
      </div>

      <p v-if="error" class="error-text">{{ error }}</p>
      <p v-if="saved" class="saved-text">Настройки сохранены</p>

      <div class="row-actions">
        <Button type="submit" label="Сохранить" :loading="saving" />
      </div>
    </form>
  </div>
</template>

<style scoped>
.settings-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 760px;
}

.saved-text {
  color: #15803d;
  margin: 0;
}
</style>
