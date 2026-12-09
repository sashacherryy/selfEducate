import type { QuizTask } from '../content/schema.js';

export interface QuizResult {
  passed: boolean;
  correct: number[];
  selected: number[];
}

/** Зараховано лише при точному збігу множини обраних варіантів із правильними. */
export function checkQuiz(task: QuizTask, selected: number[]): QuizResult {
  const sel = [...new Set(selected)].sort((a, b) => a - b);
  const correct = [...task.answer].sort((a, b) => a - b);
  return { passed: sel.length === correct.length && sel.every((v, i) => v === correct[i]), correct, selected: sel };
}

export function isMultiple(task: QuizTask): boolean {
  return task.answer.length > 1;
}
