#!/usr/bin/env node
/**
 * Одна команда для локального запуску:
 *   npm run dev          — режим розробки (hot reload)
 *   npm start            — збірка і запуск у production-режимі
 * Піднімає Postgres (див. scripts/postgres.mjs), застосовує міграції, запускає API і веб.
 */
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ensurePostgres, ROOT } from './postgres.mjs';

const prod = process.argv.includes('--prod');
const API_PORT = process.env.API_PORT || '4000';
const WEB_PORT = process.env.WEB_PORT || '3000';
const children = [];
let db;
let stopping = false;

function run(cmd, args, cwd, env) {
  const result = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`Команда завершилась з помилкою: ${cmd} ${args.join(' ')}`);
}

function start(name, cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (chunk) =>
    chunk
      .toString()
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => `[${name}] ${l}`)
      .join('\n');
  child.stdout.on('data', (c) => console.log(prefix(c)));
  child.stderr.on('data', (c) => console.error(prefix(c)));
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`[${name}] завершився з кодом ${code}`);
      void shutdown(1);
    }
  });
  children.push(child);
  return child;
}

async function waitForApi() {
  for (let i = 0; i < 240; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${API_PORT}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('API не стартував за 2 хвилини');
}

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  await db?.stop().catch(() => {});
  process.exit(code);
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

try {
  db = await ensurePostgres();
  // У режимі розробки вмикаємо інструменти автора контенту (/verify, еталони без обмежень).
  const devTools = process.env.LEARN_DEV_TOOLS ?? (prod ? '0' : '1');
  const env = { ...process.env, DATABASE_URL: db.url, API_PORT, WEB_PORT, API_URL: `http://127.0.0.1:${API_PORT}`, LEARN_DEV_TOOLS: devTools };
  const apiDir = join(ROOT, 'apps', 'api');
  const webDir = join(ROOT, 'apps', 'web');
  const bin = (dir, name) => join(ROOT, 'node_modules', '.bin', name);

  console.log('Пісочниця для задач у браузері: збірка…');
  run(process.execPath, ['build.mjs'], join(ROOT, 'packages', 'sandbox'), env);
  console.log('API: збірка…');
  run(bin(apiDir, 'nest'), ['build'], apiDir, env);
  console.log('БД: міграції…');
  run(process.execPath, ['dist/src/database/migrate.js'], apiDir, env);

  if (prod) {
    console.log('Web: збірка…');
    run(bin(webDir, 'next'), ['build'], webDir, env);
    start('api', process.execPath, ['dist/src/main.js'], apiDir, env);
    await waitForApi();
    start('web', bin(webDir, 'next'), ['start', '--port', WEB_PORT, '--hostname', '127.0.0.1'], webDir, env);
  } else {
    start('api', bin(apiDir, 'nest'), ['start', '--watch', '--preserveWatchOutput'], apiDir, env);
    await waitForApi();
    start('web', bin(webDir, 'next'), ['dev', '--port', WEB_PORT, '--hostname', '127.0.0.1'], webDir, env);
  }
  console.log(`\n  Відкрийте в браузері: http://127.0.0.1:${WEB_PORT}\n  (Ctrl+C — зупинити все)\n`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  await shutdown(1);
}
