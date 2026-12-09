#!/usr/bin/env node
/**
 * Збирає пісочницю в apps/web/public/sandbox/:
 *  - worker.js і frame.js (ESM, спільні чанки, ліниві бібліотеки);
 *  - typescript.js (мініфікований компілятор для браузера);
 *  - pglite.wasm, initdb.wasm, pglite.data (PostgreSQL у WebAssembly).
 * Усе локальне — жодних CDN. Повторний запуск без змін у src нічого не робить (кеш за хешем).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build, transform } from 'esbuild';

const here = import.meta.dirname;
const root = resolve(here, '..', '..');
const out = join(root, 'apps', 'web', 'public', 'sandbox');
const require = createRequire(import.meta.url);
const force = process.argv.includes('--force');

function hashTree(dir, hash = createHash('sha256')) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) hashTree(full, hash);
    else hash.update(name).update(readFileSync(full));
  }
  return hash;
}

const lockFile = join(root, 'package-lock.json');
const stamp = hashTree(join(here, 'src'))
  .update(readFileSync(join(here, 'build.mjs')))
  .update(existsSync(lockFile) ? readFileSync(lockFile) : '')
  .digest('hex')
  .slice(0, 16);
const stampFile = join(out, '.stamp');
if (!force && existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) {
  console.log('Пісочниця: актуальна, збірка не потрібна.');
  process.exit(0);
}

const started = Date.now();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: { worker: join(here, 'src', 'worker.ts'), frame: join(here, 'src', 'frame.ts') },
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  chunkNames: 'chunk-[hash]',
  conditions: ['browser', 'worker'],
  // Development-збірки React/Redux: працює act() для Testing Library і видно корисні попередження (key, мутації стану).
  define: { 'process.env.NODE_ENV': '"development"', global: 'globalThis' },
  banner: { js: 'var process = globalThis.process ?? { env: { NODE_ENV: "development" }, platform: "browser", version: "", versions: {}, cwd: () => "/" };' },
  keepNames: true,
  external: ['node:*', 'fs', 'path', 'crypto', 'module', 'url', 'worker_threads'],
  logLevel: 'warning',
  legalComments: 'none',
  tsconfig: join(here, 'tsconfig.json'),
});

// TypeScript як звичайний скрипт: мініфікуємо, не чіпаючи глобальну змінну `ts`.
const tsSource = readFileSync(require.resolve('typescript/lib/typescript.js'), 'utf8');
const tsMin = await transform(tsSource, { minify: true, legalComments: 'none', target: 'es2022' });
writeFileSync(join(out, 'typescript.js'), tsMin.code);

const pgliteDist = dirname(require.resolve('@electric-sql/pglite'));
for (const file of ['pglite.wasm', 'initdb.wasm', 'pglite.data']) copyFileSync(join(pgliteDist, file), join(out, file));

writeFileSync(stampFile, stamp);
const size = readdirSync(out).reduce((n, f) => n + statSync(join(out, f)).size, 0);
console.log(`Пісочниця: зібрано за ${((Date.now() - started) / 1000).toFixed(1)} с, ${(size / 1024 / 1024).toFixed(1)} МБ → apps/web/public/sandbox`);
