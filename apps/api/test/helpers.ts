import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import { inject } from 'vitest';

export const API_ROOT = resolve(import.meta.dirname, '..');
export const CONTENT_DIR = resolve(API_ROOT, '..', '..', 'content', 'packs');
export const SOLUTIONS_DIR = join(API_ROOT, 'test', 'fixtures', 'solutions');

declare module 'vitest' {
  export interface ProvidedContext {
    adminDatabaseUrl: string;
  }
}

export function tempDir(prefix = 'learn-test-'): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Створює окрему порожню базу в спільному тестовому Postgres і повертає її URL. */
export async function createTestDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const admin = inject('adminDatabaseUrl');
  const name = `learn_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const client = new pg.Client({ connectionString: admin });
  await client.connect();
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  const url = new URL(admin);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: async () => {
      const c = new pg.Client({ connectionString: admin });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

/** Піднімає справжній Nest-застосунок на окремій базі (з міграціями). */
export async function createTestApp(env: Record<string, string> = {}): Promise<{
  app: INestApplication;
  databaseUrl: string;
  close: () => Promise<void>;
}> {
  const db = await createTestDatabase();
  Object.assign(process.env, { DATABASE_URL: db.url, LEARN_CONTENT_DIR: CONTENT_DIR }, env);
  const { createApp } = await import('../src/bootstrap.js');
  const app = await createApp();
  app.useLogger(false);
  await app.init();
  return {
    app,
    databaseUrl: db.url,
    close: async () => {
      await app.close();
      await db.drop();
    },
  };
}
