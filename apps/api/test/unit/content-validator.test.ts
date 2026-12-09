import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { loadCatalog } from '../../src/core/content/loader.js';
import { CONTENT_DIR, tempDir } from '../helpers.js';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function quiz(order: number, difficulty: number, extra: Record<string, unknown> = {}) {
  return { id: `q${order}`, order, type: 'quiz', title: `Q${order}`, difficulty, prompt: `Питання ${order}`, options: ['a', 'b'], answer: [0], ...extra };
}
const tenTasks = (): Record<string, unknown>[] => [1, 1, 2, 2, 3, 3, 4, 4, 5, 5].map((d, i) => quiz(i + 1, d));

/** Створює пакет з однією чи кількома темами в тимчасовій теці. */
function makePack(topics: Record<string, unknown>[], theory = '# T\n\n## Як застосувати в проєкті\n\nТак.'): string {
  const { dir, cleanup } = tempDir();
  cleanups.push(cleanup);
  const packDir = join(dir, 'demo');
  mkdirSync(join(packDir, 'topics'), { recursive: true });
  writeFileSync(join(packDir, 'pack.yaml'), stringify({ id: 'demo', title: 'Demo', description: 'd', technologies: [{ tag: 'js', label: 'JS', area: 'fundamentals' }] }));
  for (const topic of topics) {
    const tdir = join(packDir, 'topics', String(topic.id));
    mkdirSync(tdir, { recursive: true });
    writeFileSync(join(tdir, 'topic.yaml'), stringify(topic));
    writeFileSync(join(tdir, 'theory.md'), theory);
  }
  return dir;
}

const topic = (overrides: Record<string, unknown> = {}) => ({
  id: 'alpha',
  title: 'Alpha',
  level: 'intern',
  area: 'fundamentals',
  tags: ['js'],
  estimatedHours: 2,
  summary: 's',
  cheatsheet: ['a', 'b', 'c'],
  cards: [1, 2, 3, 4, 5].map((i) => ({ q: `q${i}`, a: `a${i}` })),
  tasks: tenTasks(),
  ...overrides,
});

const messages = (dir: string) => loadCatalog(dir).issues.map((i) => i.message).join('\n');

describe('валідатор контенту', () => {
  it('демо-контент коректний: кожна тема має рівно 10 завдань', () => {
    const { catalog, issues } = loadCatalog(CONTENT_DIR);
    expect(issues).toEqual([]);
    const topics = catalog.packs.flatMap((p) => p.topics);
    expect(topics.length).toBeGreaterThanOrEqual(20);
    for (const t of topics) expect(t.tasks).toHaveLength(10);
  });

  it('приймає мінімальну коректну тему', () => {
    expect(loadCatalog(makePack([topic()])).issues).toEqual([]);
  });

  it('відхиляє тему з 9 або 11 завданнями', () => {
    expect(messages(makePack([topic({ tasks: tenTasks().slice(0, 9) })]))).toContain('рівно 10 завдань');
    expect(messages(makePack([topic({ tasks: [...tenTasks(), quiz(11, 5)] })]))).toContain('рівно 10 завдань');
  });

  it('вимагає order 1..10 без пропусків і повторів', () => {
    const tasks = tenTasks();
    tasks[9] = quiz(9, 5, { id: 'dup' });
    expect(messages(makePack([topic({ tasks })]))).toContain('послідовність 1..10');
  });

  it('забороняє спадання складності', () => {
    const tasks = tenTasks();
    tasks[5] = quiz(6, 1);
    expect(messages(makePack([topic({ tasks })]))).toContain('складність не може спадати');
  });

  it('вимагає різну складність (≥ 3 рівні)', () => {
    const tasks = tenTasks().map((t, i) => ({ ...t, difficulty: i < 5 ? 1 : 2 }));
    expect(messages(makePack([topic({ tasks })]))).toContain('різної складності');
  });

  it('ловить повторні id завдань і некоректні індекси відповіді', () => {
    const tasks = tenTasks();
    tasks[1] = { ...tasks[1]!, id: 'q1' };
    tasks[2] = { ...tasks[2]!, answer: [5] };
    const text = messages(makePack([topic({ tasks })]));
    expect(text).toContain('повторюється id');
    expect(text).toContain('поза межами варіантів');
  });

  it('код-завдання: стартовий код ≠ еталон, у тестах є test(), SQL має setup', () => {
    const code = (over: Record<string, unknown>) => ({
      id: 'c1', order: 1, type: 'code', title: 'Код 1', difficulty: 1, prompt: 'Напишіть x', language: 'js',
      starter: 'export const x = 0;', solution: 'export const x = 1;', tests: "test('x', () => {})", ...over,
    });
    const ok = tenTasks();
    ok[0] = code({});
    expect(loadCatalog(makePack([topic({ tasks: ok })])).issues).toEqual([]);

    const tasks = tenTasks();
    tasks[0] = code({ starter: 'export const x = 1;', tests: 'expect(1).toBe(1)' });
    tasks[1] = code({ id: 'c2', order: 2, title: 'Код 2', prompt: 'Запит', language: 'sql', starter: 'SELECT 0', solution: 'SELECT 1', tests: "test('q', () => {})" });
    const text = messages(makePack([topic({ tasks })]));
    expect(text).toContain('стартовий код збігається з еталоном');
    expect(text).toContain('немає жодного test(...)');
    expect(text).toContain('SQL-завдання без setup');
  });

  it('веб-завдання: css потребує HTML-розмітки в setup, а setup є лише в sql, css і dom', () => {
    const code = (over: Record<string, unknown>) => ({
      id: 'w1', order: 1, type: 'code', title: 'Веб 1', difficulty: 1, prompt: 'Стилі', language: 'css',
      starter: '.a {}', solution: '.a { color: red; }', tests: "test('a', () => {})", ...over,
    });
    const ok = tenTasks();
    ok[0] = code({ setup: '<p class="a">Текст</p>' });
    ok[1] = code({ id: 'w2', order: 2, title: 'Веб 2', prompt: 'Розмітка', language: 'html', starter: '<div></div>', solution: '<main></main>' });
    ok[2] = code({ id: 'w3', order: 3, title: 'Веб 3', prompt: 'DOM', language: 'dom', starter: 'export const f = () => 0;', solution: 'export const f = () => 1;', setup: '<ul></ul>' });
    expect(loadCatalog(makePack([topic({ tasks: ok })])).issues).toEqual([]);

    const tasks = tenTasks();
    tasks[0] = code({});
    tasks[1] = code({ id: 'w2', order: 2, title: 'Веб 2', prompt: 'TS', language: 'ts', starter: 'export const x = 0;', solution: 'export const x = 1;', setup: '<p></p>' });
    const text = messages(makePack([topic({ tasks })]));
    expect(text).toContain('CSS-завдання без setup');
    expect(text).toContain('setup не використовується для мови ts');
  });

  it('вимагає розділ «Як застосувати в проєкті», картки й шпаргалку', () => {
    expect(messages(makePack([topic()], '# Лише теорія'))).toContain('Як застосувати в проєкті');
    expect(messages(makePack([topic({ cards: [{ q: 'a', a: 'b' }] })]))).toContain('карток');
    const dup = [1, 2, 3, 4].map((i) => ({ q: `q${i}`, a: 'a' }));
    expect(messages(makePack([topic({ cards: [...dup, { q: 'q1', a: 'x' }] })]))).toContain('картка повторюється');
    const bad = loadCatalog(makePack([topic({ cheatsheet: ['одна'] })])).issues;
    expect(bad.some((i) => i.where.includes('cheatsheet'))).toBe(true);
  });

  it('завдання теми унікальні; варіанти мають реально щось змінювати', () => {
    const tasks = tenTasks();
    tasks[1] = { ...tasks[1]!, title: 'Q1', prompt: 'Питання 1' };
    tasks[2] = { ...tasks[2]!, variants: [{ ghost: 'x' }] };
    const text = messages(makePack([topic({ tasks })]));
    expect(text).toContain('назва повторює завдання "q1"');
    expect(text).toContain('умова повторює завдання');
    expect(text).toContain('заміни не знайдено в тексті завдання: ghost');
  });

  it('тег теми має бути оголошений у technologies пакета', () => {
    expect(messages(makePack([topic({ tags: ['ghost'] })]))).toContain('тег "ghost" не оголошено');
  });

  it('ловить невідомі та циклічні пререквізити й пререквізит вищого рівня', () => {
    expect(messages(makePack([topic({ prerequisites: ['ghost'] })]))).toContain('невідомий пререквізит');
    const cyc = messages(makePack([topic({ id: 'a', prerequisites: ['b'] }), topic({ id: 'b', prerequisites: ['a'] })]));
    expect(cyc).toContain('циклічні пререквізити');
    const lvl = messages(makePack([topic({ id: 'a', prerequisites: ['b'] }), topic({ id: 'b', level: 'senior' })]));
    expect(lvl).toContain('складніший за саму тему');
  });

  it('повідомляє про некоректну схему і YAML, не падаючи', () => {
    const bad = loadCatalog(makePack([topic({ level: 'guru' })])).issues;
    expect(bad.some((i) => i.where.includes('[level]'))).toBe(true);
    const dir = makePack([topic()]);
    writeFileSync(join(dir, 'demo', 'topics', 'alpha', 'topic.yaml'), 'id: [unclosed');
    expect(messages(dir)).toContain('некоректний YAML');
  });
});
