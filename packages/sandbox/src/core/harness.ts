/** Реєстр і запуск тестів: test, it, describe, beforeEach, afterEach — як у Vitest. */
import type { TestResult } from '../protocol.js';
import { formatLog } from './format.js';

type Fn = () => unknown | Promise<unknown>;

interface Suite {
  name: string;
  tests: { name: string; fn: Fn; timeout: number; only: boolean; skip: boolean }[];
  beforeEach: Fn[];
  afterEach: Fn[];
  beforeAll: Fn[];
  afterAll: Fn[];
}

export const DEFAULT_TEST_TIMEOUT = 5000;

export class Harness {
  private suites: Suite[] = [];
  private stack: string[] = [];

  constructor() {
    this.newSuite('');
  }
  /** Глобальний дедлайн для захисту від нескінченних циклів (__lp). */
  deadline = Infinity;

  private newSuite(name: string): Suite {
    const s: Suite = { name, tests: [], beforeEach: [], afterEach: [], beforeAll: [], afterAll: [] };
    this.suites.push(s);
    return s;
  }

  private current(): Suite {
    const name = this.stack.join(' › ');
    return this.suites.find((s) => s.name === name) ?? this.newSuite(name);
  }

  readonly api = (() => {
    const test = (name: string, fn: Fn, timeout = DEFAULT_TEST_TIMEOUT) => {
      this.current().tests.push({ name, fn, timeout, only: false, skip: false });
    };
    test.only = (name: string, fn: Fn, timeout = DEFAULT_TEST_TIMEOUT) => {
      this.current().tests.push({ name, fn, timeout, only: true, skip: false });
    };
    test.skip = (name: string, fn: Fn) => {
      this.current().tests.push({ name, fn, timeout: 0, only: false, skip: true });
    };
    test.each =
      (rows: unknown[]) =>
      (name: string, fn: (...args: unknown[]) => unknown, timeout?: number) => {
        rows.forEach((row, i) => {
          const args = Array.isArray(row) ? [...row] : [row];
          const title = name.replace(/%[sdifjo#]/g, (token) => (token === '%#' ? String(i) : formatLog([args.shift?.() ?? row])));
          test(title, () => fn(...(Array.isArray(row) ? row : [row])), timeout);
        });
      };
    const describe = (name: string, fn: () => void) => {
      this.stack.push(name);
      try {
        this.current();
        fn();
      } finally {
        this.stack.pop();
      }
    };
    return {
      test,
      it: test,
      describe,
      beforeEach: (fn: Fn) => void this.current().beforeEach.push(fn),
      afterEach: (fn: Fn) => void this.current().afterEach.push(fn),
      beforeAll: (fn: Fn) => void this.current().beforeAll.push(fn),
      afterAll: (fn: Fn) => void this.current().afterAll.push(fn),
    };
  })();

  /** Хук, що викликається після кожного тесту (наприклад, cleanup() для React Testing Library). */
  afterEachGlobal: Fn[] = [];

  async run(): Promise<TestResult[]> {
    const results: TestResult[] = [];
    const hasOnly = this.suites.some((s) => s.tests.some((t) => t.only));
    for (const suite of this.suites) {
      const tests = suite.tests.filter((t) => !t.skip && (!hasOnly || t.only));
      if (!tests.length) continue;
      const chain = this.suites.filter((s) => s.name === '' || s.name === suite.name || suite.name.startsWith(`${s.name} › `));
      try {
        for (const hook of suite.beforeAll) await hook();
      } catch (error) {
        for (const t of tests) results.push({ name: title(suite, t.name), passed: false, error: `beforeAll: ${errorText(error)}`, durationMs: 0 });
        continue;
      }
      for (const t of tests) {
        const started = performance.now();
        let error: unknown;
        try {
          for (const s of chain) for (const hook of s.beforeEach) await hook();
          await withTimeout(Promise.resolve().then(t.fn), t.timeout);
        } catch (e) {
          error = e;
        }
        try {
          for (const s of [...chain].reverse()) for (const hook of s.afterEach) await hook();
          for (const hook of this.afterEachGlobal) await hook();
        } catch (e) {
          error ??= e;
        }
        results.push({
          name: title(suite, t.name),
          passed: error === undefined,
          error: error === undefined ? undefined : errorText(error),
          durationMs: Math.round(performance.now() - started),
        });
      }
      for (const hook of suite.afterAll) {
        try {
          await hook();
        } catch {
          // помилки afterAll не впливають на результати тестів
        }
      }
    }
    return results;
  }
}

function title(suite: Suite, name: string): string {
  return suite.name ? `${suite.name} › ${name}` : name;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Тест не завершився за ${ms} мс (зависла асинхронна операція або забули await/resolve?)`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export function errorText(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name === 'AssertionError' || error.name === 'Error' ? '' : `${error.name}: `;
    return `${name}${error.message}`;
  }
  return formatLog([error]);
}
