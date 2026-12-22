export const VACANCY_STATUSES = [
  'new',
  'read',
  'applied',
  'invited',
  'rejected',
  'not_interested',
] as const;

export type VacancyStatus = (typeof VACANCY_STATUSES)[number];

export const DEFAULT_VACANCY_STATUS: VacancyStatus = 'new';

export const STATUS_LABELS: Record<VacancyStatus, string> = {
  new: 'Новая',
  read: 'Прочитана',
  applied: 'Отклик отправлен',
  invited: 'Приглашение',
  rejected: 'Отказ',
  not_interested: 'Неинтересно',
};

export function isVacancyStatus(value: unknown): value is VacancyStatus {
  return typeof value === 'string' && (VACANCY_STATUSES as readonly string[]).includes(value);
}

export const RUN_STATUSES = ['ok', 'error', 'blocked'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const PARSER_STATUSES = ['ok', 'error', 'blocked'] as const;
export type ParserStatus = (typeof PARSER_STATUSES)[number];
