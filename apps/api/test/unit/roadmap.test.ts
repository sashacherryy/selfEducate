import { describe, expect, it } from 'vitest';
import type { Pack, Topic } from '../../src/core/content/schema.js';
import type { Area } from '../../src/core/domain/areas.js';
import type { Level } from '../../src/core/domain/levels.js';
import type { RoadmapParams } from '../../src/core/domain/types.js';
import { buildRoadmap, RoadmapError } from '../../src/core/roadmap.js';

const t = (id: string, level: Level, area: Area, tags: string[], prerequisites: string[] = [], estimatedHours = 2): Topic => ({
  id, level, area, tags, prerequisites, estimatedHours,
  title: id, summary: '', theory: 'theory.md', cheatsheet: [], cards: [], tasks: [], dir: '', packId: 'p',
});
const pack = (topics: Topic[]): Pack => ({
  id: 'p', title: 'P', description: '', version: '1', dir: '', diagnostics: [], topics,
  technologies: [
    { tag: 'js', label: 'JS', area: 'fundamentals' },
    { tag: 'git', label: 'Git', area: 'fundamentals' },
    { tag: 'react', label: 'React', area: 'frontend' },
    { tag: 'nest', label: 'Nest', area: 'backend' },
    { tag: 'sql', label: 'SQL', area: 'database' },
  ],
});

const sample = pack([
  t('js', 'intern', 'fundamentals', ['js']),
  t('git', 'intern', 'fundamentals', ['git']),
  t('react', 'intern', 'frontend', ['react'], ['js']),
  t('sql', 'intern', 'database', ['sql']),
  t('nest', 'junior', 'backend', ['nest'], ['js']),
  t('joins', 'junior', 'database', ['sql'], ['sql']),
  t('nest-testing', 'middle', 'backend', ['nest'], ['nest']),
  t('arch', 'senior', 'backend', ['nest'], ['nest-testing', 'joins']),
]);

const ALL = ['js', 'git', 'react', 'nest', 'sql'];
const params = (over: Partial<RoadmapParams> = {}): RoadmapParams => ({
  currentLevel: 'intern', targetLevel: 'senior', technologies: ALL, areaLevels: {}, pace: 'steady',
  weeklyHours: 6, goal: 'refresh', weakAreas: [], ...over,
});
const ids = (p: Pack, over: Partial<RoadmapParams> = {}) => buildRoadmap(p, params(over)).map((i) => i.topicId);

describe('побудова роудмапи', () => {
  it('пререквізити раніше; далі рівень, область (основи → frontend → backend → БД), id', () => {
    expect(ids(sample)).toEqual(['git', 'js', 'react', 'sql', 'nest', 'joins', 'nest-testing', 'arch']);
  });

  it('обрізає теми вище цільового рівня', () => {
    expect(ids(sample, { targetLevel: 'junior' })).toEqual(['git', 'js', 'react', 'sql', 'nest', 'joins']);
  });

  it('бере лише обрані технології, але додає їхні пререквізити як основу', () => {
    const items = buildRoadmap(sample, params({ technologies: ['react'], targetLevel: 'intern' }));
    expect(items.map((i) => i.topicId)).toEqual(['js', 'react']);
    expect(items[0]!.reason).toContain('потрібна як основа');
    expect(items[1]!.reason).not.toContain('потрібна як основа');
  });

  it('теми нижче поточного рівня — опційні, але лишаються в плані', () => {
    const items = buildRoadmap(sample, params({ currentLevel: 'junior', targetLevel: 'middle' }));
    expect(items.filter((i) => i.optional).map((i) => i.topicId)).toEqual(['git', 'js', 'react', 'sql']);
    expect(items.map((i) => i.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(items.every((i) => i.reason.length > 0)).toBe(true);
  });

  it('швидке повторення для знайомих областей, якщо діагностика не виявила прогалин', () => {
    const items = buildRoadmap(sample, params({ targetLevel: 'junior', areaLevels: { fundamentals: 'middle', backend: 'intern', database: 'none' } }));
    const fast = Object.fromEntries(items.map((i) => [i.topicId, i.fastTrack]));
    expect(fast).toEqual({ git: true, js: true, react: false, sql: false, nest: false, joins: false });

    const weak = buildRoadmap(sample, params({ targetLevel: 'junior', areaLevels: { fundamentals: 'middle' }, weakAreas: ['fundamentals'] }));
    expect(weak.some((i) => i.fastTrack)).toBe(false);
    expect(weak[0]!.reason).toContain('прогалини');
  });

  it('години враховують темп і швидке повторення; тижні рахуються з годин на тиждень', () => {
    const steady = buildRoadmap(sample, params({ targetLevel: 'intern' }));
    expect(steady.map((i) => i.hours)).toEqual([2, 2, 2, 2]);
    const sprint = buildRoadmap(sample, params({ targetLevel: 'intern', pace: 'sprint', areaLevels: { fundamentals: 'junior' } }));
    expect(sprint.map((i) => i.hours)).toEqual([0.6, 0.6, 1.2, 1.2]);
    const deep = buildRoadmap(sample, params({ targetLevel: 'intern', pace: 'deep', weeklyHours: 4 }));
    expect(deep.map((i) => i.hours)).toEqual([3, 3, 3, 3]);
    expect(deep.map((i) => i.week)).toEqual([1, 1, 2, 3]);
    // без годин на тиждень — 6 годин за замовчуванням
    expect(buildRoadmap(sample, params({ weeklyHours: null })).map((i) => i.week)).toEqual([1, 1, 1, 2, 2, 2, 3, 3]);
  });

  it('детермінована: порядок файлів не впливає на результат', () => {
    const shuffled = pack([...sample.topics].reverse());
    expect(ids(shuffled)).toEqual(ids(sample));
  });

  it('відхиляє ціль нижчу за поточний рівень, порожній результат і цикли', () => {
    expect(() => ids(sample, { currentLevel: 'middle', targetLevel: 'junior' })).toThrow(RoadmapError);
    expect(() => ids(sample, { technologies: ['ghost'] })).toThrow(/немає тем/);
    const cyclic = pack([t('a', 'intern', 'fundamentals', ['js'], ['b']), t('b', 'intern', 'fundamentals', ['js'], ['a'])]);
    expect(() => ids(cyclic)).toThrow(/циклічні/);
  });
});
