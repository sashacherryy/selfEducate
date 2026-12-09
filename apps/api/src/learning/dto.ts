import { z } from 'zod';
import { GRADES } from '../core/cards.js';
import { AREAS } from '../core/domain/areas.js';
import { LEVELS } from '../core/domain/levels.js';
import { FORMATS, GOALS, PACES } from '../core/domain/types.js';

const level = z.enum(LEVELS);
const selfLevel = z.union([level, z.literal('none')]);

export const SurveyAnswersSchema = z.object({
  packId: z.string().min(1),
  goal: z.enum(GOALS),
  technologies: z.array(z.string()).min(1, 'Оберіть хоча б одну технологію'),
  areaLevels: z.partialRecord(z.enum(AREAS), selfLevel),
  currentLevel: level,
  targetLevel: level,
  pace: z.enum(PACES),
  weeklyHours: z.number().int().min(1).max(80).nullable(),
  formats: z.array(z.enum(FORMATS)),
  diagnostic: z.record(z.string(), z.number().int().min(0)).nullable(),
});

export const DraftBodySchema = z.object({
  purpose: z.enum(['onboarding', 'goal-change']),
  answers: z
    .object({
      packId: z.string(),
      goal: z.string(),
      technologies: z.array(z.string()),
      areaLevels: z.record(z.string(), z.string()),
      currentLevel: level,
      targetLevel: level,
      pace: z.string(),
      weeklyHours: z.number().int().nullable(),
      formats: z.array(z.string()),
      diagnostic: z.record(z.string(), z.number().int()).nullable(),
    })
    .partial(),
});

export const CompleteBodySchema = z.object({ answers: SurveyAnswersSchema });

/** Звіт пісочниці про виконання тестів (код виконується в браузері користувача). */
export const RunReportSchema = z.object({
  passed: z.boolean(),
  tests: z
    .array(z.object({ name: z.string().max(500), passed: z.boolean(), error: z.string().max(5000).optional(), durationMs: z.number().optional() }))
    .max(200),
  error: z.string().max(10_000).optional(),
  timedOut: z.boolean().optional(),
  durationMs: z.number().optional(),
  logs: z.array(z.string().max(5000)).max(500).optional(),
});

export const AttemptBodySchema = z.object({
  selected: z.array(z.number().int().min(0)).max(20).optional(),
  confirmed: z.array(z.number().int().min(0)).max(50).optional(),
  order: z.array(z.string().max(40)).max(20).optional(),
  code: z.string().max(100_000, 'Код задовгий (максимум 100 КБ)').optional(),
  report: RunReportSchema.optional(),
});

export const CodeBodySchema = z.object({ code: z.string().max(100_000, 'Код задовгий (максимум 100 КБ)') });

export const BookmarkBodySchema = z.object({ topicId: z.string().nullable(), taskId: z.string().nullable() });

export const ReviewBodySchema = z.object({ grade: z.enum(GRADES) });

export type DraftBody = z.infer<typeof DraftBodySchema>;
export type AttemptBody = z.infer<typeof AttemptBodySchema>;
export type RunReportBody = z.infer<typeof RunReportSchema>;
