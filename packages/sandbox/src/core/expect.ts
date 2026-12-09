/**
 * Міні-реалізація expect у стилі Vitest/Jest: ті самі назви матчерів, щоб навички
 * одразу переносились у реальні проєкти. Повідомлення — українською.
 */
import { show } from './format.js';

export class AssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssertionError';
  }
}

// ---------- mock-функції (vi.fn / jest.fn) ----------

export interface MockFn {
  (...args: unknown[]): unknown;
  mock: { calls: unknown[][]; results: { type: 'return' | 'throw'; value: unknown }[] };
  mockReturnValue(v: unknown): MockFn;
  mockReturnValueOnce(v: unknown): MockFn;
  mockResolvedValue(v: unknown): MockFn;
  mockResolvedValueOnce(v: unknown): MockFn;
  mockRejectedValue(v: unknown): MockFn;
  mockRejectedValueOnce(v: unknown): MockFn;
  mockImplementation(fn: (...args: unknown[]) => unknown): MockFn;
  mockImplementationOnce(fn: (...args: unknown[]) => unknown): MockFn;
  mockClear(): MockFn;
  mockReset(): MockFn;
  _isMock: true;
}

export function fn(impl?: (...args: unknown[]) => unknown): MockFn {
  let implementation = impl;
  const once: ((...args: unknown[]) => unknown)[] = [];
  const mock = function (this: unknown, ...args: unknown[]) {
    mock.mock.calls.push(args);
    const current = once.shift() ?? implementation;
    try {
      const value = current ? current.apply(this, args) : undefined;
      mock.mock.results.push({ type: 'return', value });
      return value;
    } catch (error) {
      mock.mock.results.push({ type: 'throw', value: error });
      throw error;
    }
  } as MockFn;
  mock._isMock = true;
  mock.mock = { calls: [], results: [] };
  mock.mockReturnValue = (v) => ((implementation = () => v), mock);
  mock.mockReturnValueOnce = (v) => (once.push(() => v), mock);
  mock.mockResolvedValue = (v) => ((implementation = () => Promise.resolve(v)), mock);
  mock.mockResolvedValueOnce = (v) => (once.push(() => Promise.resolve(v)), mock);
  mock.mockRejectedValue = (v) => ((implementation = () => Promise.reject(v)), mock);
  mock.mockRejectedValueOnce = (v) => (once.push(() => Promise.reject(v)), mock);
  mock.mockImplementation = (f) => ((implementation = f), mock);
  mock.mockImplementationOnce = (f) => (once.push(f), mock);
  mock.mockClear = () => ((mock.mock.calls = []), (mock.mock.results = []), mock);
  mock.mockReset = () => (mock.mockClear(), (implementation = undefined), (once.length = 0), mock);
  return mock;
}

export function spyOn<T extends object>(obj: T, method: keyof T): MockFn {
  const original = obj[method] as unknown as (...args: unknown[]) => unknown;
  const spy = fn(function (this: unknown, ...args: unknown[]) {
    return original.apply(this, args);
  });
  (spy as unknown as { mockRestore: () => void }).mockRestore = () => {
    obj[method] = original as T[keyof T];
  };
  obj[method] = spy as T[keyof T];
  return spy;
}

// ---------- рівність ----------

const ASYMMETRIC = Symbol('asymmetric');
interface Asymmetric {
  [ASYMMETRIC]: true;
  match(v: unknown): boolean;
  toString(): string;
}
function asymmetric(match: (v: unknown) => boolean, label: string): Asymmetric {
  return { [ASYMMETRIC]: true, match, toString: () => label };
}
function isAsymmetric(v: unknown): v is Asymmetric {
  return typeof v === 'object' && v !== null && (v as Record<symbol, unknown>)[ASYMMETRIC] === true;
}

export function equals(a: unknown, b: unknown, strict = false, seen = new Map<object, object>()): boolean {
  if (isAsymmetric(b)) return b.match(a);
  if (isAsymmetric(a)) return a.match(b);
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (seen.get(a) === b) return true;
  seen.set(a, b);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof RegExp && b instanceof RegExp) return a.toString() === b.toString();
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || !equals(v, b.get(k), strict, seen)) return false;
    return true;
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false;
    for (const v of a) if (![...b].some((w) => equals(v, w, strict, seen))) return false;
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => equals(v, b[i], strict, seen));
  }
  const keys = (o: object) => Object.keys(o).filter((k) => strict || (o as Record<string, unknown>)[k] !== undefined);
  const ka = keys(a);
  const kb = keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && equals((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], strict, seen));
}

function matchesObject(actual: unknown, expected: unknown): boolean {
  if (isAsymmetric(expected)) return expected.match(actual);
  if (typeof expected !== 'object' || expected === null) return equals(actual, expected);
  if (typeof actual !== 'object' || actual === null) return false;
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => matchesObject(actual[i], e));
  }
  return Object.entries(expected).every(([k, v]) => k in (actual as object) && matchesObject((actual as Record<string, unknown>)[k], v));
}

function typeName(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

// ---------- expect ----------

type Matchers = Record<string, (...args: never[]) => unknown> & { not: Matchers; resolves: Matchers; rejects: Matchers };

export function expect(actual: unknown, label?: string): Matchers {
  return build(actual, false, label);
}

expect.any = (ctor: unknown) =>
  asymmetric((v) => {
    if (ctor === String) return typeof v === 'string' || v instanceof String;
    if (ctor === Number) return typeof v === 'number' || v instanceof Number;
    if (ctor === Boolean) return typeof v === 'boolean';
    if (ctor === Function) return typeof v === 'function';
    if (ctor === Object) return typeof v === 'object' && v !== null;
    return v instanceof (ctor as new () => unknown);
  }, `Any<${(ctor as { name?: string }).name ?? '?'}>`);
expect.anything = () => asymmetric((v) => v !== null && v !== undefined, 'Anything');
expect.stringContaining = (s: string) => asymmetric((v) => typeof v === 'string' && v.includes(s), `StringContaining ${JSON.stringify(s)}`);
expect.stringMatching = (r: RegExp | string) => asymmetric((v) => typeof v === 'string' && new RegExp(r).test(v), `StringMatching ${String(r)}`);
expect.objectContaining = (o: object) => asymmetric((v) => matchesObject(v, o), `ObjectContaining ${show(o)}`);
expect.arrayContaining = (arr: unknown[]) =>
  asymmetric((v) => Array.isArray(v) && arr.every((e) => v.some((x) => equals(x, e))), `ArrayContaining ${show(arr)}`);
expect.assertions = (_n: number) => {};

function build(actual: unknown, negate: boolean, label?: string): Matchers {
  const prefix = label ? `${label}: ` : '';
  const assert = (pass: boolean, message: string, negMessage: string) => {
    if (pass === negate) throw new AssertionError(prefix + (negate ? negMessage : message));
  };

  const m: Record<string, (...args: never[]) => unknown> = {
    toBe: (expected: unknown) =>
      assert(Object.is(actual, expected), `очікувалось ${show(expected)}, отримано ${show(actual)}`, `очікувалось значення, відмінне від ${show(expected)}`),
    toEqual: (expected: unknown) =>
      assert(equals(actual, expected), `очікувалось (глибока рівність)\n  ${show(expected)}\nотримано\n  ${show(actual)}`, `значення не мало дорівнювати ${show(expected)}`),
    toStrictEqual: (expected: unknown) =>
      assert(equals(actual, expected, true), `очікувалось (сувора рівність)\n  ${show(expected)}\nотримано\n  ${show(actual)}`, `значення не мало дорівнювати ${show(expected)}`),
    toMatchObject: (expected: object) =>
      assert(matchesObject(actual, expected), `обʼєкт ${show(actual)} не містить ${show(expected)}`, `обʼєкт не мав містити ${show(expected)}`),
    toBeTruthy: () => assert(Boolean(actual), `очікувалось істинне значення, отримано ${show(actual)}`, `очікувалось хибне значення, отримано ${show(actual)}`),
    toBeFalsy: () => assert(!actual, `очікувалось хибне значення, отримано ${show(actual)}`, `очікувалось істинне значення, отримано ${show(actual)}`),
    toBeNull: () => assert(actual === null, `очікувалось null, отримано ${show(actual)}`, 'значення не мало бути null'),
    toBeUndefined: () => assert(actual === undefined, `очікувалось undefined, отримано ${show(actual)}`, 'значення не мало бути undefined'),
    toBeDefined: () => assert(actual !== undefined, 'значення має бути визначене, а отримано undefined', `очікувалось undefined, отримано ${show(actual)}`),
    toBeNaN: () => assert(Number.isNaN(actual), `очікувалось NaN, отримано ${show(actual)}`, 'значення не мало бути NaN'),
    toBeInstanceOf: (ctor: new (...a: unknown[]) => unknown) =>
      assert(actual instanceof ctor, `очікувався екземпляр ${ctor?.name}, отримано ${show(actual)}`, `значення не мало бути екземпляром ${ctor?.name}`),
    toBeTypeOf: (t: string) => assert(typeof actual === t, `очікувався тип ${t}, отримано ${typeName(actual)}`, `тип не мав бути ${t}`),
    toBeGreaterThan: (n: number) => assert((actual as number) > n, `очікувалось > ${n}, отримано ${show(actual)}`, `очікувалось ≤ ${n}, отримано ${show(actual)}`),
    toBeGreaterThanOrEqual: (n: number) => assert((actual as number) >= n, `очікувалось ≥ ${n}, отримано ${show(actual)}`, `очікувалось < ${n}, отримано ${show(actual)}`),
    toBeLessThan: (n: number) => assert((actual as number) < n, `очікувалось < ${n}, отримано ${show(actual)}`, `очікувалось ≥ ${n}, отримано ${show(actual)}`),
    toBeLessThanOrEqual: (n: number) => assert((actual as number) <= n, `очікувалось ≤ ${n}, отримано ${show(actual)}`, `очікувалось > ${n}, отримано ${show(actual)}`),
    toBeCloseTo: (n: number, digits = 2) =>
      assert(Math.abs((actual as number) - n) < 10 ** -digits / 2, `очікувалось ≈ ${n}, отримано ${show(actual)}`, `значення не мало бути ≈ ${n}`),
    toContain: (item: unknown) => {
      const ok = typeof actual === 'string' ? actual.includes(item as string) : Array.isArray(actual) || actual instanceof Set ? [...(actual as Iterable<unknown>)].includes(item) : false;
      assert(ok, `${show(actual)} має містити ${show(item)}`, `${show(actual)} не має містити ${show(item)}`);
    },
    toContainEqual: (item: unknown) =>
      assert(Array.isArray(actual) && actual.some((v) => equals(v, item)), `${show(actual)} має містити елемент, рівний ${show(item)}`, `масив не має містити ${show(item)}`),
    toHaveLength: (n: number) => {
      const len = (actual as { length?: number } | null)?.length;
      assert(len === n, `очікувалась довжина ${n}, отримано ${len === undefined ? 'значення без length' : len}`, `довжина не мала бути ${n}`);
    },
    toHaveProperty: (path: string | string[], value?: unknown) => {
      const parts = Array.isArray(path) ? path : path.split('.');
      let cur: unknown = actual;
      let ok = true;
      for (const p of parts) {
        if (cur !== null && cur !== undefined && p in Object(cur)) cur = (cur as Record<string, unknown>)[p];
        else {
          ok = false;
          break;
        }
      }
      if (ok && value !== undefined) ok = equals(cur, value);
      assert(ok, `очікувалась властивість ${parts.join('.')}${value !== undefined ? ` = ${show(value)}` : ''} у ${show(actual)}`, `властивості ${parts.join('.')} не мало бути`);
    },
    toMatch: (re: RegExp | string) =>
      assert(typeof actual === 'string' && (typeof re === 'string' ? actual.includes(re) : re.test(actual)), `рядок ${show(actual)} має відповідати ${String(re)}`, `рядок ${show(actual)} не має відповідати ${String(re)}`),
    toThrow: (expected?: unknown) => {
      if (typeof actual !== 'function') throw new AssertionError(`${prefix}toThrow очікує функцію, отримано ${show(actual)}`);
      let thrown: unknown;
      let didThrow = false;
      try {
        (actual as () => unknown)();
      } catch (e) {
        didThrow = true;
        thrown = e;
      }
      checkThrown(didThrow, thrown, expected, assert);
    },
    toHaveBeenCalled: () => {
      const calls = mockCalls(actual, prefix);
      assert(calls.length > 0, 'функція мала бути викликана', `функція не мала викликатись, а викликана ${calls.length} раз(и)`);
    },
    toHaveBeenCalledTimes: (n: number) => {
      const calls = mockCalls(actual, prefix);
      assert(calls.length === n, `очікувалось ${n} виклик(и), було ${calls.length}`, `кількість викликів не мала бути ${n}`);
    },
    toHaveBeenCalledWith: (...args: unknown[]) => {
      const calls = mockCalls(actual, prefix);
      assert(calls.some((c) => equals(c, args)), `очікувався виклик з ${show(args)}, були: ${show(calls)}`, `не мало бути виклику з ${show(args)}`);
    },
    toHaveBeenLastCalledWith: (...args: unknown[]) => {
      const calls = mockCalls(actual, prefix);
      assert(equals(calls.at(-1), args), `останній виклик мав бути з ${show(args)}, а був ${show(calls.at(-1))}`, `останній виклик не мав бути з ${show(args)}`);
    },
    // ----- DOM (як @testing-library/jest-dom) -----
    toBeInTheDocument: () => {
      const el = actual as Node | null;
      assert(Boolean(el && el.ownerDocument?.contains(el)), 'елемент має бути в документі', 'елемента не має бути в документі');
    },
    toHaveTextContent: (text: string | RegExp) => {
      const content = (actual as Node | null)?.textContent ?? '';
      const ok = typeof text === 'string' ? content.replace(/\s+/g, ' ').includes(text) : text.test(content);
      assert(ok, `текст елемента ${JSON.stringify(content)} має містити ${String(text)}`, `текст ${JSON.stringify(content)} не має містити ${String(text)}`);
    },
    toHaveValue: (value: unknown) => {
      const el = actual as HTMLInputElement;
      const v = el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
      assert(equals(v, value), `значення поля має бути ${show(value)}, а є ${show(v)}`, `значення поля не має бути ${show(value)}`);
    },
    toBeDisabled: () => assert(Boolean((actual as HTMLButtonElement).disabled), 'елемент має бути disabled', 'елемент не має бути disabled'),
    toBeEnabled: () => assert(!(actual as HTMLButtonElement).disabled, 'елемент має бути активним', 'елемент має бути disabled'),
    toBeChecked: () => assert(Boolean((actual as HTMLInputElement).checked), 'чекбокс має бути відмічений', 'чекбокс не має бути відмічений'),
    toHaveAttribute: (name: string, value?: string) => {
      const el = actual as Element;
      const has = el.hasAttribute(name) && (value === undefined || el.getAttribute(name) === value);
      assert(has, `елемент має мати атрибут ${name}${value !== undefined ? `="${value}"` : ''}`, `елемент не має мати атрибут ${name}`);
    },
    toHaveClass: (...names: string[]) => {
      const el = actual as Element;
      assert(names.every((n) => el.classList.contains(n)), `елемент має мати клас(и) ${names.join(' ')}, а має "${el.className}"`, `елемент не має мати клас(и) ${names.join(' ')}`);
    },
  };

  const matchers = m as Matchers;
  Object.defineProperty(matchers, 'not', { get: () => build(actual, !negate, label) });
  Object.defineProperty(matchers, 'resolves', {
    get: () => promiseMatchers(actual, negate, label, 'resolves'),
  });
  Object.defineProperty(matchers, 'rejects', {
    get: () => promiseMatchers(actual, negate, label, 'rejects'),
  });
  return matchers;
}

function promiseMatchers(actual: unknown, negate: boolean, label: string | undefined, mode: 'resolves' | 'rejects'): Matchers {
  const settle = async () => {
    const p = typeof actual === 'function' ? (actual as () => unknown)() : actual;
    let value: unknown;
    let rejected = false;
    try {
      value = await p;
    } catch (e) {
      rejected = true;
      value = e;
    }
    if (mode === 'resolves') {
      if (rejected) throw value;
      return value;
    }
    if (!rejected) throw new AssertionError(`${label ? `${label}: ` : ''}проміс мав бути відхилений, а виконався з ${show(value)}`);
    return value;
  };
  return new Proxy({} as Matchers, {
    get(_t, name: string) {
      if (name === 'not') return promiseMatchers(actual, !negate, label, mode);
      return async (...args: unknown[]) => {
        const value = await settle();
        if (mode === 'rejects' && name === 'toThrow') {
          const matchers = build(() => {
            throw value;
          }, negate, label);
          return (matchers.toThrow as (...a: unknown[]) => unknown)(...args);
        }
        const matchers = build(value, negate, label) as unknown as Record<string, (...a: unknown[]) => unknown>;
        const fnm = matchers[name];
        if (!fnm) throw new Error(`Невідомий матчер ${name}`);
        return fnm(...args);
      };
    },
  });
}

function checkThrown(didThrow: boolean, thrown: unknown, expected: unknown, assert: (p: boolean, m: string, n: string) => void) {
  if (expected === undefined) {
    assert(didThrow, 'функція мала кинути помилку, але не кинула', `функція не мала кидати помилку, а кинула ${show(thrown)}`);
    return;
  }
  if (!didThrow) {
    assert(false, `функція мала кинути помилку (${show(expected)}), але не кинула`, '');
    return;
  }
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  let ok: boolean;
  let what: string;
  if (typeof expected === 'string') {
    ok = message.includes(expected);
    what = `з повідомленням, що містить ${JSON.stringify(expected)}`;
  } else if (expected instanceof RegExp) {
    ok = expected.test(message);
    what = `з повідомленням, що відповідає ${expected}`;
  } else if (typeof expected === 'function') {
    ok = thrown instanceof (expected as new () => unknown);
    what = `типу ${(expected as { name: string }).name}`;
  } else if (expected instanceof Error) {
    ok = message === expected.message;
    what = `з повідомленням ${JSON.stringify(expected.message)}`;
  } else {
    ok = matchesObject(thrown, expected);
    what = `що відповідає ${show(expected)}`;
  }
  assert(ok, `очікувалась помилка ${what}, а кинуто ${show(thrown)}`, `не мала кидатись помилка ${what}`);
}

function mockCalls(actual: unknown, prefix: string): unknown[][] {
  if (typeof actual !== 'function' || !(actual as Partial<MockFn>)._isMock) {
    throw new AssertionError(`${prefix}очікувалась mock-функція (vi.fn()), отримано ${show(actual)}`);
  }
  return (actual as MockFn).mock.calls;
}
