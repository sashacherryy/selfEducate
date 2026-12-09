import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import pg from 'pg';

export const ROOT = resolve(import.meta.dirname, '..');
const DB_PORT = Number(process.env.DB_PORT || 5433);
export const DEFAULT_URL = `postgres://learn:learn@127.0.0.1:${DB_PORT}/learn`;

async function canConnect(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

function hasDocker() {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

async function waitFor(url, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await canConnect(url)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Postgres не відповідає за адресою ${url.replace(/:[^:@/]+@/, ':***@')}`);
}

/**
 * Забезпечує робочий PostgreSQL і повертає { url, stop }:
 *  1. DATABASE_URL, якщо задано і доступний;
 *  2. Postgres з docker-compose.yml, якщо є Docker;
 *  3. інакше — локальний Postgres з npm-пакета embedded-postgres (дані в .data/postgres).
 */
export async function ensurePostgres(log = console.log) {
  if (process.env.DATABASE_URL) {
    await waitFor(process.env.DATABASE_URL, 15);
    log('БД: DATABASE_URL');
    return { url: process.env.DATABASE_URL, stop: async () => {} };
  }
  if (await canConnect(DEFAULT_URL)) {
    log(`БД: уже запущений Postgres на порту ${DB_PORT}`);
    return { url: DEFAULT_URL, stop: async () => {} };
  }
  if (hasDocker()) {
    log('БД: запускаю Postgres через docker compose…');
    execFileSync('docker', ['compose', 'up', '-d', 'postgres'], { cwd: ROOT, stdio: 'inherit' });
    await waitFor(DEFAULT_URL);
    return { url: DEFAULT_URL, stop: async () => {} };
  }

  log('БД: Docker не знайдено — запускаю локальний Postgres (embedded-postgres)…');
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dataDir = process.env.LEARN_PG_DIR || join(ROOT, '.data', 'postgres');
  // LEARN_PG_EPHEMERAL=1 — тимчасова база (для e2e): створюється з нуля і видаляється при зупинці.
  const ephemeral = process.env.LEARN_PG_EPHEMERAL === '1';
  if (ephemeral) rmSync(dataDir, { recursive: true, force: true });
  const fresh = !existsSync(join(dataDir, 'PG_VERSION'));
  mkdirSync(dirname(dataDir), { recursive: true });
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'learn',
    password: 'learn',
    port: DB_PORT,
    persistent: !ephemeral,
    onLog: () => {},
    onError: (e) => process.env.DEBUG_PG && console.error(String(e)),
  });
  if (fresh) await server.initialise();
  await server.start();
  const admin = server.getPgClient('postgres', '127.0.0.1');
  await admin.connect();
  const exists = await admin.query(`SELECT 1 FROM pg_database WHERE datname = 'learn'`);
  if (!exists.rowCount) await admin.query('CREATE DATABASE learn');
  await admin.end();
  await waitFor(DEFAULT_URL);
  return {
    url: DEFAULT_URL,
    stop: async () => {
      await server.stop();
      if (ephemeral) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
