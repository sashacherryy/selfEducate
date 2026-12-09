import type { Pack, Topic } from './content/schema.js';
import { AREA_LABELS, AREAS, type Area } from './domain/areas.js';
import { LEVEL_LABELS, levelIndex } from './domain/levels.js';
import type { Pace, RoadmapItem, RoadmapParams } from './domain/types.js';

export class RoadmapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoadmapError';
  }
}

/** Множник годин за темпом. */
export const PACE_FACTOR: Record<Pace, number> = { sprint: 0.6, steady: 1, deep: 1.5 };
/** Швидке повторення знайомої теми займає приблизно половину часу. */
export const FAST_TRACK_FACTOR = 0.5;
/** Якщо користувач не вказав години, план розраховується на 6 годин на тиждень. */
export const DEFAULT_WEEKLY_HOURS = 6;

/**
 * Детерміновано будує роудмапу з тем пакета:
 *  - беремо теми до цільового рівня, що стосуються обраних технологій,
 *    плюс їхні пререквізити (навіть з інших технологій — як фундамент);
 *  - порядок: пререквізити раніше (алгоритм Кана), далі нижчий рівень, далі області
 *    в порядку «основи → frontend → backend → БД → DevOps → архітектура», далі за id;
 *  - теми нижче стартового рівня — optional (повторення, не блокують);
 *  - fastTrack: область, у якій користувач уже має рівень теми і діагностика не виявила прогалин;
 *  - для кожної теми — оцінка годин з урахуванням темпу та номер тижня.
 */
export function buildRoadmap(pack: Pack, params: RoadmapParams): RoadmapItem[] {
  if (levelIndex(params.targetLevel) < levelIndex(params.currentLevel)) {
    throw new RoadmapError('Цільовий рівень не може бути нижчим за стартовий.');
  }
  const target = levelIndex(params.targetLevel);
  const chosen = new Set(params.technologies);
  const byId = new Map(pack.topics.map((t) => [t.id, t]));

  const selected = new Set<string>();
  const viaPrereq = new Set<string>();
  const include = (topic: Topic, asPrereq: boolean) => {
    if (selected.has(topic.id)) return;
    selected.add(topic.id);
    if (asPrereq) viaPrereq.add(topic.id);
    for (const pre of topic.prerequisites) {
      const dep = byId.get(pre);
      if (dep) include(dep, !chosenTopic(dep));
    }
  };
  const chosenTopic = (t: Topic) => levelIndex(t.level) <= target && t.tags.some((tag) => chosen.has(tag));
  for (const topic of pack.topics) if (chosenTopic(topic)) include(topic, false);

  const candidates = pack.topics.filter((t) => selected.has(t.id));
  if (candidates.length === 0) {
    throw new RoadmapError(`Для обраних технологій немає тем до рівня ${LEVEL_LABELS[params.targetLevel]}. Оберіть інші технології або вищий рівень.`);
  }

  const remainingDeps = new Map(candidates.map((t) => [t.id, new Set(t.prerequisites.filter((p) => selected.has(p)))]));
  const dependents = new Map<string, string[]>();
  for (const t of candidates) {
    for (const p of remainingDeps.get(t.id)!) dependents.set(p, [...(dependents.get(p) ?? []), t.id]);
  }
  const areaRank = (a: Area) => AREAS.indexOf(a);
  const compare = (a: Topic, b: Topic) =>
    levelIndex(a.level) - levelIndex(b.level) || areaRank(a.area) - areaRank(b.area) || a.id.localeCompare(b.id);

  const ready = candidates.filter((t) => remainingDeps.get(t.id)!.size === 0);
  const ordered: Topic[] = [];
  while (ready.length) {
    ready.sort(compare);
    const next = ready.shift()!;
    ordered.push(next);
    for (const depId of dependents.get(next.id) ?? []) {
      const deps = remainingDeps.get(depId)!;
      deps.delete(next.id);
      if (deps.size === 0) ready.push(byId.get(depId)!);
    }
  }
  if (ordered.length !== candidates.length) {
    throw new RoadmapError('Не вдалося впорядкувати теми: циклічні пререквізити в контенті.');
  }

  const current = levelIndex(params.currentLevel);
  const weak = new Set(params.weakAreas);
  const weekly = params.weeklyHours ?? DEFAULT_WEEKLY_HOURS;
  let elapsed = 0;

  return ordered.map((topic, i) => {
    const optional = levelIndex(topic.level) < current;
    const self = params.areaLevels[topic.area];
    const knows = self !== undefined && self !== 'none' && levelIndex(self) >= levelIndex(topic.level);
    const fastTrack = knows && !weak.has(topic.area);
    const hours = round1(topic.estimatedHours * PACE_FACTOR[params.pace] * (fastTrack ? FAST_TRACK_FACTOR : 1));
    const week = Math.floor(elapsed / weekly) + 1;
    elapsed += hours;

    const reasons = [`${AREA_LABELS[topic.area]}, рівень ${LEVEL_LABELS[topic.level]}`];
    if (viaPrereq.has(topic.id)) reasons.push('потрібна як основа для обраних тем');
    if (fastTrack) reasons.push('ви це вже знаєте — швидке повторення: шпаргалка, обовʼязкові завдання, картки');
    else if (knows && weak.has(topic.area)) reasons.push('діагностика показала прогалини — варто пройти уважно');
    if (optional) reasons.push('нижче стартового рівня — можна пропустити');
    if (topic.prerequisites.length) reasons.push(`після: ${topic.prerequisites.map((p) => byId.get(p)?.title ?? p).join(', ')}`);

    return { position: i + 1, topicId: topic.id, level: topic.level, area: topic.area, optional, fastTrack, hours, week, reason: reasons.join('; ') };
  });
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
