import { request } from 'undici';
import type { Logger } from 'pino';

export interface TelegramOptions {
  token: string | null;
  chatId: string | null;
  log: Logger;
}

export async function sendTelegramMessage(
  options: TelegramOptions,
  text: string,
): Promise<void> {
  if (!options.token || !options.chatId) return;
  try {
    await request(`https://api.telegram.org/bot${options.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: options.chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    options.log.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Не удалось отправить уведомление в Telegram',
    );
  }
}
