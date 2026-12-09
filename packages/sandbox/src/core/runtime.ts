/**
 * Виконання завдання: компіляція рішення і тестів, підвантаження потрібних бібліотек,
 * запуск тестів і звіт. Однаково працює у Web Worker і в iframe (для DOM).
 */
import 'reflect-metadata';
import type { Language, PreviewJob, RunJob, RunReport, TestResult } from '../protocol.js';
import { solutionFileName, WEB_LANGUAGES } from '../protocol.js';
import { compile, CompileError, loadTypeScript } from './compile.js';
import { expect, fn, spyOn } from './expect.js';
import { formatLog } from './format.js';
import { errorText, Harness } from './harness.js';
import { isKnownModule, knownModules, loaded, preload } from './modules.js';

const SOURCE_LANGS: Language[] = ['js', 'ts', 'tsx', 'dom'];

export class TimeLimitError extends Error {
  constructor(ms: number) {
    super(`Перевищено ліміт часу ${ms} мс — схоже на нескінченний цикл`);
    this.name = 'TimeLimitError';
  }
}

interface Scope {
  logs: string[];
  harness: Harness;
  timeoutMs: number;
}

function makeConsole(logs: string[]) {
  const push = (level: string) => (...args: unknown[]) => {
    if (logs.length < 500) logs.push(level ? `${level} ${formatLog(args)}` : formatLog(args));
  };
  return { log: push(''), info: push(''), debug: push(''), warn: push('⚠'), error: push('✖'), table: push(''), dir: push('') };
}

function resolveSpecifier(spec: string): string {
  if (/^\.\.?\/(.*\/)?solution(\.\w+)?$/.test(spec) || ['./Dockerfile', './compose.yaml', './index.html', './styles.css'].includes(spec)) return './solution';
  return spec;
}

function vitestApi(harness: Harness) {
  const vi = { fn, spyOn, restoreAllMocks: () => {}, clearAllMocks: () => {} };
  return { ...harness.api, expect, vi, jest: vi };
}

/** Виконує CommonJS-модуль у власній області видимості з нашими require/console/test-API. */
function evaluate(code: string, scope: Scope, modules: Map<string, unknown>, fileName: string): Record<string, unknown> {
  const module = { exports: {} as Record<string, unknown> };
  const deadline = Date.now() + scope.timeoutMs;
  let counter = 0;
  const lp = () => {
    if ((++counter & 1023) === 0 && Date.now() > Math.min(deadline, scope.harness.deadline)) throw new TimeLimitError(scope.timeoutMs);
  };
  const require = (spec: string) => {
    const name = resolveSpecifier(spec);
    if (modules.has(name)) return modules.get(name);
    const lib = loaded(name);
    if (lib !== undefined) return lib;
    throw new Error(
      isKnownModule(name)
        ? `Модуль "${spec}" не підвантажено`
        : `Модуль "${spec}" недоступний у пісочниці. Доступні: ${knownModules().filter((m) => !m.startsWith('learn:')).join(', ')}`,
    );
  };
  const api = vitestApi(scope.harness);
  const names = ['require', 'module', 'exports', 'console', '__lp', ...Object.keys(api)];
  const values = [require, module, module.exports, makeConsole(scope.logs), lp, ...Object.values(api)];
  try {
    new Function(...names, `${code}\n//# sourceURL=${fileName}`)(...values);
  } catch (error) {
    if (error instanceof TimeLimitError) throw error;
    throw error;
  }
  return module.exports;
}

async function prepareText(job: { language: Language; solution: string; setup?: string }) {
  const text = await import('../libs/text.js');
  text.setSource(job.solution);
  if (job.language === 'sql') {
    const sql = await import('../libs/sql.js');
    const { ensurePgliteAssets } = await import('../libs/pglite.js');
    await ensurePgliteAssets();
    sql.configureSql({ setup: job.setup, solution: job.solution });
    await sql.freshDb(job.setup ?? '');
  }
  return { default: job.solution, source: job.solution, __esModule: true };
}

/** Модулі, які треба підвантажити заздалегідь (require синхронний). */
async function preloadFor(imports: string[], language: Language): Promise<void> {
  const names = new Set(imports.map(resolveSpecifier).filter((n) => n !== './solution'));
  if (language === 'sql') names.add('learn:sql');
  if (language === 'dockerfile' || language === 'yaml') names.add('learn:docker');
  if (language === 'shell') names.add('learn:shell');
  if (names.has('@electric-sql/pglite') || names.has('drizzle-orm/pglite') || names.has('learn:sql')) {
    usesPglite = true;
    const { ensurePgliteAssets } = await import('../libs/pglite.js');
    await ensurePgliteAssets();
  }
  await preload([...names].filter(isKnownModule));
}

export interface RunHooks {
  /** Викликається, коли компіляція і завантаження бібліотек завершені — далі йде лише виконання. */
  onStarted?: () => void;
  /** Додаткова підготовка (наприклад, контейнер для DOM). */
  beforeTests?: (harness: Harness) => Promise<void> | void;
}

/** На час запуску перехоплює глобальний console: так у вивід потрапляють і логи бібліотек (Nest Logger тощо). */
function captureConsole(logs: string[]): () => void {
  const c = globalThis.console as unknown as Record<string, unknown>;
  const fake = makeConsole(logs) as Record<string, unknown>;
  const saved = Object.fromEntries(Object.keys(fake).map((k) => [k, c[k]]));
  for (const k of Object.keys(fake)) c[k] = fake[k];
  return () => {
    for (const [k, v] of Object.entries(saved)) c[k] = v;
  };
}

/** Чи підвантажувався PGlite: тоді після запуску бази повертаються в пул або закриваються. */
let usesPglite = false;

export async function runJob(job: RunJob, hooks: RunHooks = {}): Promise<RunReport> {
  const logs: string[] = [];
  const restore = captureConsole(logs);
  try {
    return await runJobInner(job, hooks, logs);
  } finally {
    restore();
    if (usesPglite) await (await import('../libs/pglite.js')).releaseRunInstances();
  }
}

async function runJobInner(job: RunJob, hooks: RunHooks, logs: string[]): Promise<RunReport> {
  const started = performance.now();
  const harness = new Harness();
  const scope: Scope = { logs, harness, timeoutMs: job.timeoutMs };
  const finish = (partial: Partial<RunReport> & { tests: TestResult[] }): RunReport => ({
    passed: !partial.error && partial.tests.length > 0 && partial.tests.every((t) => t.passed),
    logs,
    durationMs: Math.round(performance.now() - started),
    ...partial,
  });

  try {
    await resetLibraries();
    const isSource = SOURCE_LANGS.includes(job.language);
    const testsCompiled = await compile(job.tests, 'solution.test.tsx');
    let solutionCompiled: { code: string; imports: string[] } | null = null;
    if (isSource) {
      try {
        solutionCompiled = await compile(job.solution, solutionFileName(job.language));
      } catch (error) {
        if (error instanceof CompileError) return finish({ tests: [], error: `Помилка синтаксису у вашому коді:\n${error.message}` });
        throw error;
      }
    }
    await preloadFor([...testsCompiled.imports, ...(solutionCompiled?.imports ?? [])], job.language);

    const web = WEB_LANGUAGES.includes(job.language);
    const modules = new Map<string, unknown>();
    if (!isSource && !web) modules.set('./solution', await prepareText(job));
    hooks.onStarted?.();
    harness.deadline = Date.now() + job.timeoutMs;
    await hooks.beforeTests?.(harness);
    if (web) {
      if (typeof document === 'undefined') return finish({ tests: [], error: 'Завдання з HTML, CSS і DOM виконуються лише в iframe пісочниці' });
      const { mountPage, resetStorages } = await import('../libs/web.js');
      resetStorages();
      const page = mountPage(job, document.getElementById('root') ?? document.body);
      if (!isSource) modules.set('./solution', page);
    }

    if (solutionCompiled) {
      try {
        modules.set('./solution', evaluate(solutionCompiled.code, scope, modules, solutionFileName(job.language)));
      } catch (error) {
        return finish({ tests: [], error: `Помилка під час виконання вашого коду: ${errorText(error)}`, timedOut: error instanceof TimeLimitError });
      }
    }
    evaluate(testsCompiled.code, scope, modules, 'solution.test.tsx');
    const tests = await harness.run();
    if (tests.length === 0) return finish({ tests, error: 'У файлі тестів немає жодного тесту' });
    const timedOut = tests.some((t) => t.error?.startsWith('TimeLimitError'));
    return finish({ tests, timedOut });
  } catch (error) {
    if (error instanceof CompileError) return finish({ tests: [], error: `Помилка у тестах завдання (повідомте автора контенту):\n${error.message}` });
    return finish({ tests: [], error: errorText(error), timedOut: error instanceof TimeLimitError });
  }
}

async function resetLibraries(): Promise<void> {
  const next = loaded('learn:next') ? await import('../libs/next/state.js') : null;
  next?.resetNextState();
}

/** Виконує фрагмент коду з теорії («Запустити») і повертає вивід console. */
export async function evalSnippet(language: Language, code: string, timeoutMs = 5000): Promise<{ logs: string[]; error?: string; value?: string }> {
  const logs: string[] = [];
  const harness = new Harness();
  const scope: Scope = { logs, harness, timeoutMs };
  try {
    if (language === 'sql') {
      await prepareText({ language, solution: code });
      const sql = await import('../libs/sql.js');
      const results = await sql.exec(code);
      for (const r of results) {
        if (r.fields.length) logs.push(formatTable(r.fields.map((f) => f.name), r.rows as Record<string, unknown>[]));
        else if (r.affectedRows !== undefined) logs.push(`OK (${r.affectedRows} рядків)`);
      }
      return { logs };
    }
    const compiled = await compile(wrapTopLevelAwait(code), language === 'tsx' ? 'snippet.tsx' : 'snippet.ts');
    await preloadFor(compiled.imports, language);
    harness.deadline = Date.now() + timeoutMs;
    const exports = evaluate(compiled.code, scope, new Map(), 'snippet.ts');
    const main = exports.main ?? exports.default;
    if (typeof main === 'function') {
      const value = await (main as () => unknown)();
      if (value !== undefined) logs.push(`→ ${formatLog([value])}`);
    }
    // Даємо відпрацювати таймерам і промісам із прикладу.
    await new Promise((r) => setTimeout(r, 50));
    return { logs };
  } catch (error) {
    return { logs, error: errorText(error) };
  }
}

/**
 * Приклади в теорії пишуться як у REPL — з `await` на верхньому рівні. Модулі CommonJS цього не вміють,
 * тож загортаємо тіло в `export async function main()`, лишаючи імпорти зверху.
 */
export function wrapTopLevelAwait(code: string): string {
  if (!/\bawait\b/.test(code) || /^\s*export\s/m.test(code)) return code;
  const lines = code.split('\n');
  const imports = lines.filter((l) => /^\s*import\s/.test(l));
  const body = lines.filter((l) => !/^\s*import\s/.test(l));
  return [...imports, 'export async function main() {', ...body, '}'].join('\n');
}

function formatTable(columns: string[], rows: Record<string, unknown>[]): string {
  const cell = (v: unknown) => (v === null ? 'NULL' : v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ') : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const data = rows.slice(0, 50).map((r) => columns.map((c) => cell(r[c])));
  const widths = columns.map((c, i) => Math.min(40, Math.max(c.length, ...data.map((row) => row[i]!.length))));
  const line = (cells: string[]) => cells.map((c, i) => c.slice(0, 40).padEnd(widths[i]!)).join(' │ ');
  const out = [line(columns), widths.map((w) => '─'.repeat(w)).join('─┼─'), ...data.map(line)];
  out.push(`(${rows.length} ${rows.length === 1 ? 'рядок' : 'рядків'})`);
  return out.join('\n');
}

/** Компілює рішення для живого превʼю (React-компонент). */
export async function compilePreview(job: PreviewJob): Promise<{ exports: Record<string, unknown>; logs: string[] }> {
  const logs: string[] = [];
  const harness = new Harness();
  const compiled = await compile(job.solution, solutionFileName(job.language));
  await preloadFor([...compiled.imports, 'react', 'react-dom/client'], job.language);
  harness.deadline = Date.now() + 3000;
  const exports = evaluate(compiled.code, { logs, harness, timeoutMs: 3000 }, new Map(), solutionFileName(job.language));
  return { exports, logs };
}

export { loadTypeScript, loaded, preload };
