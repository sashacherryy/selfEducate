/** Області фулстек-розробки: для самооцінки в опитуванні, групування тем і графіків прогресу. */
export const AREAS = ['fundamentals', 'frontend', 'backend', 'database', 'devops', 'architecture'] as const;
export type Area = (typeof AREAS)[number];

export const AREA_LABELS: Record<Area, string> = {
  fundamentals: 'Основи (TS, HTTP, Git, тести)',
  frontend: 'Frontend',
  backend: 'Backend',
  database: 'Бази даних',
  devops: 'DevOps',
  architecture: 'Архітектура',
};

export function isArea(value: unknown): value is Area {
  return typeof value === 'string' && (AREAS as readonly string[]).includes(value);
}
