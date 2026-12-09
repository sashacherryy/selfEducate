import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '..');
const WEB_PORT = 3100;
const API_PORT = 4100;

/**
 * E2E проганяє справжній стек: окремий порожній Postgres у тимчасовій теці (видаляється після прогону),
 * зібрані API і веб (production-режим), браузер Google Chrome.
 */
export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    channel: process.env.PW_CHANNEL ?? 'chrome',
    trace: 'off',
    locale: 'uk-UA',
  },
  webServer: {
    command: 'node scripts/dev.mjs --prod',
    cwd: ROOT,
    url: `http://127.0.0.1:${WEB_PORT}`,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
    env: {
      API_PORT: String(API_PORT),
      WEB_PORT: String(WEB_PORT),
      DB_PORT: '5544',
      LEARN_PG_DIR: join(tmpdir(), 'learn-e2e-postgres'),
      LEARN_PG_EPHEMERAL: '1',
      LEARN_DEV_TOOLS: '1',
    },
  },
});
