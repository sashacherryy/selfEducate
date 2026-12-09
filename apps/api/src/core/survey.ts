import type { Catalog, Diagnostic, Pack } from './content/schema.js';
import { AREAS, isArea, type Area } from './domain/areas.js';
import { isLevel, levelIndex } from './domain/levels.js';
import { FORMATS, GOALS, PACES, type SelfLevel, type SurveyAnswers } from './domain/types.js';

/**
 * Кроки опитування в порядку показу. Після кожного кроку відповідь зберігається в чернетку,
 * тож перерване опитування продовжується з того ж місця.
 */
export const SURVEY_STEPS = [
  'packId',
  'goal',
  'technologies',
  'areaLevels',
  'currentLevel',
  'targetLevel',
  'pace',
  'weeklyHours',
  'formats',
  'diagnostic',
] as const;
export type SurveyStep = (typeof SURVEY_STEPS)[number];

/** Діагностика: скільки питань на область (з тих, де користувач оцінив себе від junior). */
export const DIAGNOSTIC_PER_AREA = 2;

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

/** Області, яких стосуються обрані технології (у порядку AREAS). */
export function areasFor(pack: Pack, technologies: string[]): Area[] {
  const chosen = new Set(technologies);
  const areas = new Set(pack.technologies.filter((t) => chosen.has(t.tag)).map((t) => t.area));
  return AREAS.filter((a) => areas.has(a));
}

/** Діагностичні питання для областей, де користувач вважає себе щонайменше junior. */
export function diagnosticQuestions(pack: Pack, answers: Partial<SurveyAnswers>): Diagnostic[] {
  const levels = answers.areaLevels ?? {};
  const claimed = new Set(
    (Object.entries(levels) as [Area, SelfLevel][]).filter(([, l]) => l !== 'none' && isLevel(l) && levelIndex(l) >= 1).map(([a]) => a),
  );
  const out: Diagnostic[] = [];
  for (const area of AREAS) {
    if (!claimed.has(area)) continue;
    out.push(...pack.diagnostics.filter((d) => d.area === area).slice(0, DIAGNOSTIC_PER_AREA));
  }
  return out;
}

/** Області, де діагностика виявила помилки (тут швидке повторення не пропонується). */
export function weakAreas(pack: Pack, answers: Pick<SurveyAnswers, 'diagnostic' | 'areaLevels'>): Area[] {
  if (!answers.diagnostic) return [];
  const weak = new Set<Area>();
  for (const d of diagnosticQuestions(pack, answers)) {
    const given = answers.diagnostic[d.id];
    if (given !== undefined && given !== d.answer) weak.add(d.area);
  }
  return AREAS.filter((a) => weak.has(a));
}

/**
 * Прибирає з чернетки відповіді, які стали недійсними (пакет видалили, рівні суперечать один одному,
 * технології більше немає). Так перерване або застаріле опитування безпечно продовжується.
 * Відповіді після першої недійсної теж скидаються — щоб не пропустити залежні кроки.
 */
export function sanitizeDraft(draft: Partial<SurveyAnswers>, catalog: Catalog): Partial<SurveyAnswers> {
  const clean: Partial<SurveyAnswers> = {};
  const pack = catalog.packs.find((p) => p.id === draft.packId);
  if (!pack) return clean;
  clean.packId = pack.id;

  if (!includes(GOALS, draft.goal)) return clean;
  clean.goal = draft.goal;

  if (!Array.isArray(draft.technologies)) return clean;
  const known = new Set(pack.technologies.map((t) => t.tag));
  const technologies = [...new Set(draft.technologies.filter((t) => known.has(t)))];
  if (!technologies.length) return clean;
  clean.technologies = technologies;

  if (!draft.areaLevels || typeof draft.areaLevels !== 'object') return clean;
  const relevant = areasFor(pack, technologies);
  const levels: Partial<Record<Area, SelfLevel>> = {};
  for (const area of relevant) {
    const v = (draft.areaLevels as Record<string, unknown>)[area];
    if (v === 'none' || isLevel(v)) levels[area] = v;
  }
  if (relevant.some((a) => levels[a] === undefined)) return clean;
  clean.areaLevels = levels;

  if (!isLevel(draft.currentLevel)) return clean;
  clean.currentLevel = draft.currentLevel;
  if (!isLevel(draft.targetLevel) || levelIndex(draft.targetLevel) < levelIndex(draft.currentLevel)) return clean;
  clean.targetLevel = draft.targetLevel;

  if (!includes(PACES, draft.pace)) return clean;
  clean.pace = draft.pace;

  if (!(draft.weeklyHours === null || (typeof draft.weeklyHours === 'number' && validHours(draft.weeklyHours)))) return clean;
  clean.weeklyHours = draft.weeklyHours;

  if (!Array.isArray(draft.formats)) return clean;
  clean.formats = [...new Set(draft.formats.filter((f) => includes(FORMATS, f)))];

  if (draft.diagnostic === null) {
    clean.diagnostic = null;
  } else if (draft.diagnostic && typeof draft.diagnostic === 'object') {
    const questions = diagnosticQuestions(pack, clean);
    const result: Record<string, number> = {};
    for (const q of questions) {
      const v = (draft.diagnostic as Record<string, unknown>)[q.id];
      if (Number.isInteger(v) && (v as number) >= 0 && (v as number) < q.options.length) result[q.id] = v as number;
    }
    if (questions.every((q) => result[q.id] !== undefined)) clean.diagnostic = result;
  }
  return clean;
}

/** Перший крок, на який ще немає відповіді. null — опитування завершене. */
export function nextStep(draft: Partial<SurveyAnswers>): SurveyStep | null {
  return SURVEY_STEPS.find((step) => draft[step] === undefined) ?? null;
}

export function isComplete(draft: Partial<SurveyAnswers>): draft is SurveyAnswers {
  return nextStep(draft) === null;
}

/** Порожній рядок — «пропустити» (null). Інакше ціле число 1..80. */
export function parseWeeklyHours(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = raw.trim();
  if (text === '') return { ok: true, value: null };
  const n = Number(text);
  if (!Number.isInteger(n) || !validHours(n)) return { ok: false, error: 'Введіть ціле число від 1 до 80 або залиште порожнім.' };
  return { ok: true, value: n };
}

function validHours(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 80;
}

export { isArea };
