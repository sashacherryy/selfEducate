import { createHash } from 'node:crypto';
import type { Card, Topic } from './content/schema.js';

/**
 * Інтервальне повторення за системою Лейтнера: картка переходить у вищу «коробку» при успіху
 * і повертається в першу при помилці. Чим вища коробка — тим довший інтервал до наступного показу.
 */
export const BOX_INTERVAL_DAYS = [0, 1, 2, 4, 8, 16, 32] as const;
export const MAX_BOX = BOX_INTERVAL_DAYS.length - 1;
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type Grade = (typeof GRADES)[number];

export interface CardState {
  cardId: string;
  topicId: string;
  box: number;
  dueAt: string;
  reviews: number;
  lapses: number;
}

export function cardId(topicId: string, card: Card): string {
  return `${topicId}:${createHash('sha1').update(card.q).digest('hex').slice(0, 10)}`;
}

export function topicCards(topic: Topic): { id: string; q: string; a: string }[] {
  return topic.cards.map((c) => ({ id: cardId(topic.id, c), q: c.q, a: c.a }));
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Новий стан картки після відповіді. «Ще раз» — показати знову за 10 хвилин. */
export function schedule(prev: Pick<CardState, 'box' | 'reviews' | 'lapses'> | null, grade: Grade, now = new Date()): { box: number; dueAt: Date; reviews: number; lapses: number } {
  const box = prev?.box ?? 0;
  const reviews = (prev?.reviews ?? 0) + 1;
  let lapses = prev?.lapses ?? 0;
  let nextBox: number;
  let delay: number;
  switch (grade) {
    case 'again':
      nextBox = 1;
      lapses += prev ? 1 : 0;
      delay = 10 * MINUTE;
      break;
    case 'hard':
      nextBox = Math.max(1, box);
      delay = Math.max(MINUTE * 60 * 12, (BOX_INTERVAL_DAYS[nextBox]! * DAY) / 2);
      break;
    case 'good':
      nextBox = Math.min(MAX_BOX, box + 1);
      delay = BOX_INTERVAL_DAYS[nextBox]! * DAY;
      break;
    case 'easy':
      nextBox = Math.min(MAX_BOX, box + 2);
      delay = BOX_INTERVAL_DAYS[nextBox]! * DAY;
      break;
  }
  return { box: nextBox, dueAt: new Date(now.getTime() + delay), reviews, lapses };
}
