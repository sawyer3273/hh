import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dotEnvCandidates, loadDotEnvIfExists } from '../src/config.js';

describe('config', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.HH_TEST_ENV_ONLY_FILE;
    delete process.env.HH_TEST_ENV_FROM_SHELL;
  });

  it('ищет .env не только в cwd, но и в корне репозитория', () => {
    // npm запускает серверные скрипты с cwd=packages/server, а .env лежит двумя уровнями выше
    const serverDir = path.resolve(import.meta.dirname, '..');
    const candidates = dotEnvCandidates(serverDir);

    expect(candidates[0]).toBe(path.join(serverDir, '.env'));
    expect(candidates[1]).toBe(path.resolve(serverDir, '../../.env'));
  });

  it('loadDotEnvIfExists читает файл и не перетирает переменные из окружения', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-env-'));
    tmpDirs.push(dir);
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, 'HH_TEST_ENV_ONLY_FILE=fromfile\nHH_TEST_ENV_FROM_SHELL=fromfile\n');
    process.env.HH_TEST_ENV_FROM_SHELL = 'fromshell';

    loadDotEnvIfExists(file);

    expect(process.env.HH_TEST_ENV_ONLY_FILE).toBe('fromfile');
    expect(process.env.HH_TEST_ENV_FROM_SHELL).toBe('fromshell');
  });
});
