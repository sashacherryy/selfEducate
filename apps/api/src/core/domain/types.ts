import type { Area } from './areas.js';
import type { Level } from './levels.js';

/** Навіщо вчиться користувач — впливає на пояснення в роудмапі й акценти. */
export const GOALS = ['refresh', 'interview', 'projects', 'career'] as const;
export type Goal = (typeof GOALS)[number];

/** Темп: швидке повторення, рівний, глибокий (множник до оцінки годин). */
export const PACES = ['sprint', 'steady', 'deep'] as const;
export type Pace = (typeof PACES)[number];

/** Що допомагає запамʼятовувати. */
export const FORMATS = ['practice', 'theory', 'visual', 'cards'] as const;
export type Format = (typeof FORMATS)[number];

/** Самооцінка по області: 'none' — не працював із цим. */
export type SelfLevel = Level | 'none';

export interface SurveyAnswers {
  packId: string;
  goal: Goal;
  /** Обрані технології (теги з pack.yaml). */
  technologies: string[];
  /** Самооцінка по кожній області, що стосується обраних технологій. */
  areaLevels: Partial<Record<Area, SelfLevel>>;
  /** З якого рівня будувати план (intern — «з самого початку»). */
  currentLevel: Level;
  targetLevel: Level;
  pace: Pace;
  weeklyHours: number | null;
  formats: Format[];
  /** Відповіді на діагностичні питання: id → індекс; null — пропущено. */
  diagnostic: Record<string, number> | null;
}

export interface Profile extends SurveyAnswers {
  createdAt: string;
  updatedAt: string;
}

export type SurveyPurpose = 'onboarding' | 'goal-change';

export interface SurveyDraft {
  purpose: SurveyPurpose;
  answers: Partial<SurveyAnswers>;
  updatedAt: string;
}

export interface RoadmapItem {
  position: number;
  topicId: string;
  level: Level;
  /** Тема нижче поточного рівня користувача: можна пропустити, але вона лишається в плані. */
  optional: boolean;
  /** Людське пояснення, чому тема тут. */
  reason: string;
  area: Area;
  /** Користувач уже знає область на цьому рівні: швидке повторення (шпаргалка + обовʼязкові + картки). */
  fastTrack: boolean;
  /** Оцінка годин з урахуванням темпу і швидкого повторення. */
  hours: number;
  /** Номер тижня в плані (з 1) за вказаною кількістю годин на тиждень. */
  week: number;
}

export interface RoadmapParams {
  currentLevel: Level;
  targetLevel: Level;
  technologies: string[];
  areaLevels: Partial<Record<Area, SelfLevel>>;
  pace: Pace;
  weeklyHours: number | null;
  goal: Goal;
  /** Області, де діагностика показала прогалини (швидке повторення там не пропонується). */
  weakAreas: Area[];
}

export interface Roadmap {
  id: number;
  packId: string;
  contentHash: string;
  params: RoadmapParams;
  items: RoadmapItem[];
  createdAt: string;
}

export type TaskStatus = 'pending' | 'passed' | 'failed';

export interface TaskProgress {
  topicId: string;
  taskId: string;
  status: TaskStatus;
  attempts: number;
  lastAnswer: string | null;
  updatedAt: string;
}

export interface TopicProgressRow {
  topicId: string;
  theoryReadAt: string | null;
  startedAt: string | null;
  /** Коли тему вперше пройдено. Не скидається при повторному проходженні. */
  completedAt: string | null;
  /** Номер поточного проходження (1 — перше). */
  run: number;
  /** Seed поточного проходження: перемішування відповідей. 0 — порядок за замовчуванням. */
  seed: number;
  /** Найкращий результат (зараховані завдання) серед завершених проходжень. */
  bestPassed: number;
  /** Скільки разів тему пройдено повністю (≥ 7 з 10 з обовʼязковими). */
  completions: number;
}

export interface Bookmark {
  topicId: string | null;
  taskId: string | null;
  updatedAt: string;
}
