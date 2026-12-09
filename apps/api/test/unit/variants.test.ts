import { describe, expect, it } from 'vitest';
import { checkOrder, orderItemId, shuffledItems } from '../../src/core/checkers/order.js';
import { loadCatalogStrict } from '../../src/core/content/loader.js';
import type { CodeTask, OrderTask, Task } from '../../src/core/content/schema.js';
import { applyVariant, permutation, replaceAll, taskForRun, variantCount, variantIndex } from '../../src/core/variants.js';
import { CONTENT_DIR } from '../helpers.js';

const code = (over: Partial<CodeTask> = {}): Task =>
  ({
    id: 'c', order: 1, type: 'code', title: 'Функція `sumAll`', difficulty: 1, required: false, language: 'ts',
    prompt: 'Напишіть `sumAll(values)` для таблиці products', starter: 'export function sumAll() {}',
    solution: 'export const sumAll = (v: number[]) => v.reduce((a, b) => a + b, 0);',
    tests: "import { sumAll } from './solution';\ntest('x', () => expect(sumAll([1])).toBe(1));",
    timeoutMs: 1000, variants: [{ sumAll: 'total', products: 'goods' }, { sumAll: 'addUp' }], ...over,
  }) as Task;

describe('варіанти завдань', () => {
  it('замінює ідентифікатори лише цілими словами і одночасно', () => {
    expect(replaceAll('sum sumAll mySum sum_x', { sum: 'add' })).toBe('add sumAll mySum sum_x');
    expect(replaceAll('a b', { a: 'b', b: 'a' })).toBe('b a');
    expect(replaceAll("port '8080:80'", { '8080': '3000' })).toBe("port '3000:80'");
  });

  it('варіант 0 — оригінал, інші застосовують заміни до всіх текстів, крім id', () => {
    const t = code();
    expect(applyVariant(t, 0)).toBe(t);
    const v = applyVariant(t, 1) as CodeTask;
    expect(v.id).toBe('c');
    expect(v.prompt).toBe('Напишіть `total(values)` для таблиці goods');
    expect(v.title).toBe('Функція `total`');
    expect(v.solution).toContain('export const total');
    expect(v.tests).toContain("import { total } from './solution'");
  });

  it('проходження йдуть по колу: 1 — оригінал, 2 — перший варіант, 4 — знову оригінал', () => {
    const t = code();
    expect(variantCount(t)).toBe(3);
    expect([1, 2, 3, 4].map((run) => variantIndex(t, { run, seed: 0 }))).toEqual([0, 1, 2, 0]);
    expect(variantIndex(code({ variants: undefined }), { run: 5, seed: 1 })).toBe(0);
    expect((taskForRun(t, { run: 3, seed: 7 }) as CodeTask).solution).toContain('addUp');
  });

  it('перестановка: seed 0 — тотожна, інший seed — стабільна і відмінна від оригіналу', () => {
    expect(permutation(4, 0, 'q')).toEqual([0, 1, 2, 3]);
    const p = permutation(4, 123, 'q');
    expect([...p].sort()).toEqual([0, 1, 2, 3]);
    expect(p).not.toEqual([0, 1, 2, 3]);
    expect(permutation(4, 123, 'q')).toEqual(p);
    const many = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => permutation(4, s, 'q').join()));
    expect(many.size).toBeGreaterThan(2);
  });

  it('впорядкування: id елементів залежать від seed, перевірка — теж', () => {
    const task = { id: 'o', type: 'order', items: ['a', 'b', 'c', 'd'] } as OrderTask;
    const ids = (seed: number) => task.items.map((t) => orderItemId(task, t, seed));
    expect(ids(5)).not.toEqual(ids(0));
    expect(checkOrder(task, ids(5), 5).passed).toBe(true);
    expect(checkOrder(task, ids(0), 5).passed).toBe(false);
    expect(shuffledItems(task, 5).map((i) => i.text).sort()).toEqual(task.items);
  });

  it('у контенті: більшість код-завдань мають варіанти, усі варіанти змінюють тексти', () => {
    const tasks = loadCatalogStrict(CONTENT_DIR).packs.flatMap((p) => p.topics.flatMap((t) => t.tasks));
    const codeTasks = tasks.filter((t) => t.type === 'code');
    const withVariants = codeTasks.filter((t) => (t.variants?.length ?? 0) >= 2);
    expect(withVariants.length / codeTasks.length).toBeGreaterThan(0.9);
    for (const t of withVariants) {
      for (let i = 1; i < variantCount(t); i++) expect(JSON.stringify(applyVariant(t, i)), `${t.id} #${i}`).not.toBe(JSON.stringify(t));
    }
  });
});
