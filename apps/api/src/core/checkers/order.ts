import { createHash } from 'node:crypto';
import type { OrderTask } from '../content/schema.js';

export interface OrderItem {
  id: string;
  text: string;
}

/** Непрозорий id елемента: з нього не видно правильну позицію. */
export function orderItemId(task: OrderTask, text: string, seed = 0): string {
  const salt = seed ? `\u0000${seed}` : '';
  return createHash('sha1').update(`${task.id}\u0000${text}${salt}`).digest('hex').slice(0, 10);
}

/**
 * Елементи в детермінованому перемішаному порядку (однаковому між перезавантаженнями),
 * який гарантовано відрізняється від правильного.
 */
export function shuffledItems(task: OrderTask, seed = 0): OrderItem[] {
  const items = task.items.map((text) => ({ id: orderItemId(task, text, seed), text }));
  const shuffled = [...items].sort((a, b) => a.id.localeCompare(b.id));
  if (shuffled.every((item, i) => item.id === items[i]!.id)) shuffled.push(shuffled.shift()!);
  return shuffled;
}

export interface OrderResult {
  passed: boolean;
  /** Скільки елементів стоїть на своєму місці. */
  correctPositions: number;
  total: number;
}

export function checkOrder(task: OrderTask, ids: string[], seed = 0): OrderResult {
  const correct = task.items.map((text) => orderItemId(task, text, seed));
  const correctPositions = correct.filter((id, i) => ids[i] === id).length;
  return { passed: ids.length === correct.length && correctPositions === correct.length, correctPositions, total: correct.length };
}
