import type { OpenTask } from '../content/schema.js';

export interface OpenResult {
  passed: boolean;
  missing: string[];
}

/** Відкрите завдання зараховується, коли користувач підтвердив усі пункти самоперевірки. */
export function checkOpen(task: OpenTask, confirmedIndices: number[]): OpenResult {
  const confirmed = new Set(confirmedIndices);
  const missing = task.checklist.filter((_, i) => !confirmed.has(i));
  return { passed: missing.length === 0, missing };
}
