// В БД время в UTC, пользователю показываем в Europe/Moscow.
const formatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const shortFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return formatter.format(date);
}

export function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return shortFormatter.format(date);
}

/** Значение для input[type=datetime-local] из UTC-строки (в московском времени). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(date)
    .replace(' ', 'T');
  return parts;
}

/** ISO из input[type=datetime-local], трактуя введённое как московское время. */
export function fromLocalInput(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}:00+03:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

/** Начало московских суток из input[type=date] в ISO UTC. */
export function dateStartIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00+03:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Конец московских суток из input[type=date] в ISO UTC. */
export function dateEndIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T23:59:59+03:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
