import { createHash } from 'node:crypto';
import type { Task } from './content/schema.js';

/**
 * Повторне проходження теми: кожен прогін має номер (run) і seed.
 *  - Варіант завдання: 0 — оригінал, далі — заміни з поля `variants` у topic.yaml
 *    (перейменування функцій, таблиць, колонок, даних). Прогони йдуть по колу: 1-й — оригінал, 2-й — перший варіант…
 *  - Seed перемішує варіанти відповідей у квізах і кроки у впорядкуванні. Seed 0 — порядок за замовчуванням.
 */
export interface RunContext {
  run: number;
  seed: number;
}

export const FIRST_RUN: RunContext = { run: 1, seed: 0 };

export function variantCount(task: Task): number {
  return (task.variants?.length ?? 0) + 1;
}

export function variantIndex(task: Task, ctx: RunContext): number {
  return (Math.max(1, ctx.run) - 1) % variantCount(task);
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Одночасна заміна за словником: ідентифікатори — цілими словами, решта — як є. Довші ключі мають пріоритет. */
export function replaceAll(text: string, map: Record<string, string>): string {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  if (!keys.length) return text;
  const pattern = new RegExp(keys.map((k) => (IDENT.test(k) ? `(?<![\\w$])${escape(k)}(?![\\w$])` : escape(k))).join('|'), 'g');
  return text.replace(pattern, (m) => map[m] ?? m);
}

function deepReplace<T>(value: T, map: Record<string, string>): T {
  if (typeof value === 'string') return replaceAll(value, map) as T;
  if (Array.isArray(value)) return value.map((v) => deepReplace(v, map)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'id' || k === 'variants' ? v : deepReplace(v, map)])) as T;
  }
  return value;
}

/** Завдання в обраному варіанті (0 — без змін). */
export function applyVariant(task: Task, index: number): Task {
  const map = index === 0 ? null : task.variants?.[index - 1];
  return map ? deepReplace(task, map) : task;
}

export function taskForRun(task: Task, ctx: RunContext): Task {
  return applyVariant(task, variantIndex(task, ctx));
}

/** Детермінована перестановка 0..n-1 для (seed, salt). Seed 0 — тотожна. */
export function permutation(n: number, seed: number, salt: string): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  if (!seed) return idx;
  const key = (i: number) => createHash('sha1').update(`${seed}\u0000${salt}\u0000${i}`).digest('hex');
  const shuffled = [...idx].sort((a, b) => key(a).localeCompare(key(b)));
  // Щоб повторне проходження справді виглядало інакше, перестановка не має збігатися з оригіналом.
  if (n > 1 && shuffled.every((v, i) => v === i)) shuffled.push(shuffled.shift()!);
  return shuffled;
}

/** Новий seed для наступного прогону (1..2^31-1). */
export function newSeed(): number {
  return 1 + Math.floor(Math.random() * 0x7ffffffe);
}
