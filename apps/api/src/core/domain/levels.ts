export const LEVELS = ['intern', 'junior', 'middle', 'senior'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Record<Level, string> = {
  intern: 'Intern (стажер)',
  junior: 'Junior',
  middle: 'Middle',
  senior: 'Senior',
};

export function levelIndex(level: Level): number {
  return LEVELS.indexOf(level);
}

export function isLevel(value: unknown): value is Level {
  return typeof value === 'string' && (LEVELS as readonly string[]).includes(value);
}

/** Рівні від intern до target включно. */
export function levelsUpTo(target: Level): Level[] {
  return LEVELS.slice(0, levelIndex(target) + 1);
}
