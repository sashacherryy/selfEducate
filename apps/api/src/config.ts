import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Корінь монорепозиторію (apps/api/src → ../../..; з dist/src так само на рівень вище). */
function findRepoRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const apiRoot = here.includes(`${join('dist', 'src')}`) ? resolve(here, '..', '..') : resolve(here, '..');
  return resolve(apiRoot, '..', '..');
}

export const REPO_ROOT = findRepoRoot();

export interface AppConfig {
  databaseUrl: string;
  contentDir: string;
  port: number;
  /** Максимальний розмір коду, який приймається на перевірку. */
  maxCodeBytes: number;
  /** Інструменти розробника контенту: еталони всіх завдань для автоматичної перевірки (/verify). */
  devTools: boolean;
}

export const DEFAULT_DATABASE_URL = 'postgres://learn:learn@127.0.0.1:5433/learn';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    databaseUrl: env.DATABASE_URL || DEFAULT_DATABASE_URL,
    contentDir: resolve(env.LEARN_CONTENT_DIR || join(REPO_ROOT, 'content', 'packs')),
    port: Number(env.API_PORT || 4000),
    maxCodeBytes: 100_000,
    devTools: env.LEARN_DEV_TOOLS === '1',
  };
}
