import { describe, expect, it } from 'vitest';
import { BOX_INTERVAL_DAYS, cardId, schedule, topicCards } from '../../src/core/cards.js';
import { checkOpen } from '../../src/core/checkers/open.js';
import { checkOrder, orderItemId, shuffledItems } from '../../src/core/checkers/order.js';
import { checkQuiz } from '../../src/core/checkers/quiz.js';
import { loadCatalogStrict } from '../../src/core/content/loader.js';
import type { OpenTask, OrderTask, QuizTask } from '../../src/core/content/schema.js';
import { SURVEY_STEPS, areasFor, diagnosticQuestions, isComplete, nextStep, parseWeeklyHours, sanitizeDraft, weakAreas } from '../../src/core/survey.js';
import type { SurveyAnswers } from '../../src/core/domain/types.js';
import { CONTENT_DIR } from '../helpers.js';

const catalog = loadCatalogStrict(CONTENT_DIR);
const pack = catalog.packs.find((p) => p.id === 'fullstack')!;

const FULL: SurveyAnswers = {
  packId: 'fullstack',
  goal: 'refresh',
  technologies: ['javascript', 'react', 'nestjs'],
  areaLevels: { fundamentals: 'middle', frontend: 'junior', backend: 'none' },
  currentLevel: 'intern',
  targetLevel: 'middle',
  pace: 'sprint',
  weeklyHours: 8,
  formats: ['practice', 'cards'],
  diagnostic: null,
};

describe('опитування', () => {
  it('nextStep іде по кроках у фіксованому порядку і вважає null відповіддю', () => {
    expect(nextStep({})).toBe('packId');
    expect(nextStep({ packId: 'fullstack', goal: 'refresh' })).toBe('technologies');
    const { diagnostic: _d, ...almost } = FULL;
    expect(nextStep(almost)).toBe('diagnostic');
    expect(nextStep(FULL)).toBeNull();
    expect(isComplete(FULL)).toBe(true);
    expect(SURVEY_STEPS).toHaveLength(10);
  });

  it('areasFor повертає області обраних технологій у порядку AREAS', () => {
    expect(areasFor(pack, ['nestjs', 'javascript', 'react'])).toEqual(['fundamentals', 'frontend', 'backend']);
    expect(areasFor(pack, ['ghost'])).toEqual([]);
  });

  it('sanitizeDraft зберігає коректну чернетку повністю', () => {
    expect(sanitizeDraft(FULL, catalog)).toEqual(FULL);
  });

  it('sanitizeDraft відкидає невідомий пакет і скидає все після першої недійсної відповіді', () => {
    expect(sanitizeDraft({ ...FULL, packId: 'deleted-pack' }, catalog)).toEqual({});
    // невідома технологія просто відфільтровується
    expect(sanitizeDraft({ ...FULL, technologies: ['javascript', 'react', 'nestjs', 'ghost'] }, catalog).technologies).toEqual(['javascript', 'react', 'nestjs']);
    // ціль нижча за старт — далі нічого не зберігається
    expect(sanitizeDraft({ ...FULL, currentLevel: 'middle', targetLevel: 'junior' }, catalog)).toEqual({
      packId: 'fullstack',
      goal: 'refresh',
      technologies: FULL.technologies,
      areaLevels: FULL.areaLevels,
      currentLevel: 'middle',
    });
    // для обраної області бракує самооцінки — крок areaLevels не зараховано
    expect(sanitizeDraft({ ...FULL, areaLevels: { fundamentals: 'middle' } }, catalog)).toEqual({
      packId: 'fullstack',
      goal: 'refresh',
      technologies: FULL.technologies,
    });
    expect(sanitizeDraft({ ...FULL, weeklyHours: 500 }, catalog).weeklyHours).toBeUndefined();
    expect(sanitizeDraft({ ...FULL, goal: 'fun' as never }, catalog)).toEqual({ packId: 'fullstack' });
  });

  it('діагностика: по 2 питання на область, де рівень від junior; помилки дають слабкі області', () => {
    const questions = diagnosticQuestions(pack, FULL);
    expect(questions.map((q) => q.area)).toEqual(['fundamentals', 'fundamentals', 'frontend', 'frontend']);
    const right = Object.fromEntries(pack.diagnostics.map((d) => [d.id, d.answer]));
    expect(weakAreas(pack, { ...FULL, diagnostic: right })).toEqual([]);
    const wrongFront = { ...right, [questions[2]!.id]: (questions[2]!.answer + 1) % questions[2]!.options.length };
    expect(weakAreas(pack, { ...FULL, diagnostic: wrongFront })).toEqual(['frontend']);
    expect(weakAreas(pack, FULL)).toEqual([]);
    // неповні відповіді діагностики не зберігаються
    expect(sanitizeDraft({ ...FULL, diagnostic: { [questions[0]!.id]: 1 } }, catalog).diagnostic).toBeUndefined();
    expect(sanitizeDraft({ ...FULL, diagnostic: right }, catalog).diagnostic).toEqual(
      Object.fromEntries(questions.map((q) => [q.id, q.answer])),
    );
  });

  it('parseWeeklyHours: порожньо — пропуск, інакше ціле 1..80', () => {
    expect(parseWeeklyHours('')).toEqual({ ok: true, value: null });
    expect(parseWeeklyHours(' 6 ')).toEqual({ ok: true, value: 6 });
    expect(parseWeeklyHours('0').ok).toBe(false);
    expect(parseWeeklyHours('81').ok).toBe(false);
    expect(parseWeeklyHours('2.5').ok).toBe(false);
    expect(parseWeeklyHours('багато').ok).toBe(false);
  });
});

describe('перевірка завдань', () => {
  const quiz = { type: 'quiz', options: ['a', 'b', 'c', 'd'], answer: [1, 3] } as QuizTask;

  it('квіз зараховується лише при точному збігу множини', () => {
    expect(checkQuiz(quiz, [3, 1]).passed).toBe(true);
    expect(checkQuiz(quiz, [1]).passed).toBe(false);
    expect(checkQuiz(quiz, [1, 2, 3]).passed).toBe(false);
    expect(checkQuiz(quiz, [1, 1, 3]).passed).toBe(true);
  });

  it('відкрите завдання потребує всіх пунктів чекліста', () => {
    const open = { type: 'open', checklist: ['x', 'y', 'z'] } as OpenTask;
    expect(checkOpen(open, [0, 2])).toEqual({ passed: false, missing: ['y'] });
    expect(checkOpen(open, [2, 1, 0]).passed).toBe(true);
  });

  it('впорядкування: перемішано детерміновано, правильний порядок зараховується', () => {
    const task = { id: 'ord', type: 'order', items: ['a', 'b', 'c', 'd'] } as OrderTask;
    const shuffled = shuffledItems(task);
    expect(shuffled.map((i) => i.text)).not.toEqual(task.items);
    expect(shuffledItems(task)).toEqual(shuffled);
    const correct = task.items.map((t) => orderItemId(task, t));
    expect(checkOrder(task, correct)).toEqual({ passed: true, correctPositions: 4, total: 4 });
    const swapped = [correct[1]!, correct[0]!, correct[2]!, correct[3]!];
    expect(checkOrder(task, swapped)).toMatchObject({ passed: false, correctPositions: 2 });
    expect(checkOrder(task, correct.slice(0, 3)).passed).toBe(false);
  });
});

describe('картки (система Лейтнера)', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const day = 24 * 3600 * 1000;

  it('id картки стабільний і привʼязаний до теми', () => {
    const topic = pack.topics.find((t) => t.id === 'js-essentials')!;
    const cards = topicCards(topic);
    expect(cards.length).toBeGreaterThanOrEqual(5);
    expect(cards[0]!.id).toBe(cardId(topic.id, topic.cards[0]!));
    expect(cards[0]!.id.startsWith('js-essentials:')).toBe(true);
  });

  it('good піднімає на одну коробку, easy — на дві, again повертає в першу', () => {
    const first = schedule(null, 'good', now);
    expect(first).toMatchObject({ box: 1, reviews: 1, lapses: 0 });
    expect(first.dueAt.getTime() - now.getTime()).toBe(BOX_INTERVAL_DAYS[1] * day);
    const easy = schedule({ box: 2, reviews: 3, lapses: 0 }, 'easy', now);
    expect(easy.box).toBe(4);
    expect(easy.dueAt.getTime() - now.getTime()).toBe(BOX_INTERVAL_DAYS[4] * day);
    const again = schedule({ box: 5, reviews: 6, lapses: 1 }, 'again', now);
    expect(again).toMatchObject({ box: 1, lapses: 2 });
    expect(again.dueAt.getTime() - now.getTime()).toBe(10 * 60_000);
    expect(schedule({ box: 6, reviews: 9, lapses: 0 }, 'easy', now).box).toBe(6);
  });

  it('hard лишає коробку (мінімум 1) і дає щонайменше 12 годин', () => {
    const hard = schedule({ box: 3, reviews: 3, lapses: 0 }, 'hard', now);
    expect(hard.box).toBe(3);
    expect(hard.dueAt.getTime() - now.getTime()).toBe((BOX_INTERVAL_DAYS[3] * day) / 2);
    const fresh = schedule(null, 'hard', now);
    expect(fresh.box).toBe(1);
    expect(fresh.dueAt.getTime() - now.getTime()).toBe(12 * 3600 * 1000);
  });
});
