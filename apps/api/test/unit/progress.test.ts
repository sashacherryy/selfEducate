import { describe, expect, it } from 'vitest';
import type { Catalog, Task, Topic } from '../../src/core/content/schema.js';
import { computeRoadmapState, nextTask, summarizeTopic } from '../../src/core/progress.js';
import type { Roadmap, TaskProgress } from '../../src/core/domain/types.js';

const task = (order: number, required = false): Task => ({
  id: `t${order}`, order, type: 'quiz', title: '', difficulty: 1, required, prompt: '', options: ['a', 'b'], answer: [0],
});
const topic = (id: string, prerequisites: string[] = [], required: number[] = []): Topic => ({
  id, prerequisites, title: id, level: 'intern', area: 'fundamentals', summary: '', tags: ['js'], estimatedHours: 1, cheatsheet: [], cards: [], theory: 't', dir: '', packId: 'p',
  tasks: Array.from({ length: 10 }, (_, i) => task(i + 1, required.includes(i + 1))),
});
const progress = (topicId: string, passed: number[], failed: number[] = []): Map<string, TaskProgress> =>
  new Map(
    [...passed.map((o) => [o, 'passed'] as const), ...failed.map((o) => [o, 'failed'] as const)].map(([o, status]) => [
      `t${o}`,
      { topicId, taskId: `t${o}`, status, attempts: 1, lastAnswer: null, updatedAt: '' },
    ]),
  );

describe('правила проходження теми', () => {
  it('6 з 10 — ще не пройдено, 7 — пройдено', () => {
    expect(summarizeTopic(topic('a'), progress('a', [1, 2, 3, 4, 5, 6])).done).toBe(false);
    expect(summarizeTopic(topic('a'), progress('a', [1, 2, 3, 4, 5, 6, 7])).done).toBe(true);
  });

  it('без обовʼязкових завдань тему не зараховано навіть при 9/10', () => {
    const s = summarizeTopic(topic('a', [], [10]), progress('a', [1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(s.done).toBe(false);
    expect(s.requiredMissing.map((t) => t.order)).toEqual([10]);
  });

  it('невдалі спроби не рахуються, але позначають тему як розпочату', () => {
    const s = summarizeTopic(topic('a'), progress('a', [], [1]));
    expect(s.passed).toBe(0);
    expect(s.attempted).toBe(true);
  });

  it('nextTask повертає перше незараховане за порядком', () => {
    expect(nextTask(topic('a'), progress('a', [1, 2, 4]))?.order).toBe(3);
    expect(nextTask(topic('a'), progress('a', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
  });
});

describe('стан роудмапи', () => {
  const a = topic('a');
  const b = topic('b', ['a']);
  const c = topic('c', ['b']);
  const catalog: Catalog = { hash: 'h', packs: [{ id: 'p', title: '', description: '', technologies: [{ tag: 'js', label: 'JS', area: 'fundamentals' }], diagnostics: [], version: '1', dir: '', topics: [a, b, c] }] };
  const roadmap = (optional: string[] = []): Roadmap => ({
    id: 1, packId: 'p', contentHash: 'h', createdAt: '', params: {
      currentLevel: 'intern', targetLevel: 'senior', technologies: ['js'], areaLevels: {}, pace: 'steady', weeklyHours: null, goal: 'refresh', weakAreas: [],
    },
    items: ['a', 'b', 'c'].map((id, i) => ({ position: i + 1, topicId: id, level: 'intern', optional: optional.includes(id), reason: '', area: 'fundamentals', fastTrack: false, hours: 1, week: 1 })),
  });
  const done = progress('a', [1, 2, 3, 4, 5, 6, 7]);

  it('блокує теми з незавершеними пререквізитами', () => {
    const state = computeRoadmapState(roadmap(), catalog, () => new Map());
    expect(state.entries.map((e) => e.state)).toEqual(['available', 'locked', 'locked']);
    expect(state.next?.item.topicId).toBe('a');
  });

  it('після проходження теми відкриває наступну', () => {
    const state = computeRoadmapState(roadmap(), catalog, (id) => (id === 'a' ? done : new Map()));
    expect(state.entries.map((e) => e.state)).toEqual(['done', 'available', 'locked']);
    expect(state.next?.item.topicId).toBe('b');
    expect(state.doneCount).toBe(1);
  });

  it('опційна тема не блокує і не є «наступною», поки є обовʼязкові', () => {
    const state = computeRoadmapState(roadmap(['a']), catalog, () => new Map());
    expect(state.entries[1]!.state).toBe('available');
    expect(state.next?.item.topicId).toBe('b');
    expect(state.requiredCount).toBe(2);
  });

  it('позначає теми, яких немає в контенті', () => {
    const r = roadmap();
    r.items.push({ position: 4, topicId: 'ghost', level: 'intern', optional: false, reason: '', area: 'fundamentals', fastTrack: false, hours: 1, week: 1 });
    expect(computeRoadmapState(r, catalog, () => new Map()).entries[3]!.state).toBe('missing');
  });

  it('complete, коли всі обовʼязкові теми пройдено', () => {
    const all = (id: string) => progress(id, [1, 2, 3, 4, 5, 6, 7]);
    const state = computeRoadmapState(roadmap(), catalog, all);
    expect(state.complete).toBe(true);
    expect(state.next).toBeNull();
  });
});
