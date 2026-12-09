/**
 * Протокол між сторінкою (host) і пісочницею (Web Worker або ізольований iframe).
 * Цей файл імпортує і веб-застосунок, і сама пісочниця — тож формат повідомлень один.
 */

/** Мова файлу рішення. Визначає, як компілюється код і який редактор показати. */
export type Language = 'js' | 'ts' | 'tsx' | 'sql' | 'dockerfile' | 'yaml' | 'shell' | 'html' | 'css' | 'dom';

/** worker — без DOM, можна примусово зупинити; dom — iframe з DOM для React, HTML/CSS і браузерного JS. */
export type Runtime = 'worker' | 'dom';

export const LANGUAGES: readonly Language[] = ['js', 'ts', 'tsx', 'sql', 'dockerfile', 'yaml', 'shell', 'html', 'css', 'dom'];

/**
 * Мови, що працюють зі сторінкою:
 *  - html — розмітка сторінки; монтується в документ, тести перевіряють DOM;
 *  - css — стилі до HTML-фікстури з `setup`; тести читають обчислені стилі;
 *  - dom — TypeScript у браузері з DOM і Web API; `setup` (необовʼязково) — початкова розмітка.
 */
export const WEB_LANGUAGES: readonly Language[] = ['html', 'css', 'dom'];

export function runtimeFor(language: Language): Runtime {
  return language === 'tsx' || WEB_LANGUAGES.includes(language) ? 'dom' : 'worker';
}

/**
 * Чи є в завдання живе превʼю (React-компонент або сторінка HTML/CSS).
 * Для TSX — лише коли код експортує компонент (default або Preview): у завданнях, де студент пише
 * тести для готового компонента, превʼю показувати нічого.
 */
export function hasPreview(language: Language, source?: string): boolean {
  if (language === 'tsx') return source === undefined || /export\s+default\b|export\s+(?:function|const)\s+Preview\b/.test(source);
  return language === 'html' || language === 'css';
}

/** Ім'я файлу рішення в пісочниці: тести імпортують його як './solution'. */
export function solutionFileName(language: Language): string {
  switch (language) {
    case 'js':
      return 'solution.js';
    case 'ts':
      return 'solution.ts';
    case 'tsx':
      return 'solution.tsx';
    case 'sql':
      return 'solution.sql';
    case 'dockerfile':
      return 'Dockerfile';
    case 'yaml':
      return 'compose.yaml';
    case 'shell':
      return 'commands.sh';
    case 'html':
      return 'index.html';
    case 'css':
      return 'styles.css';
    case 'dom':
      return 'solution.ts';
  }
}

export interface RunJob {
  id: string;
  language: Language;
  /** Код користувача (або еталон під час перевірки контенту). */
  solution: string;
  /** Тести (TypeScript, API як у Vitest/Jest: test, describe, expect). */
  tests: string;
  /** Для SQL: схема й дані у свіжій базі. Для css і dom: HTML-розмітка сторінки, змонтована перед тестами. */
  setup?: string;
  timeoutMs: number;
}

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  durationMs: number;
}

export interface RunReport {
  passed: boolean;
  tests: TestResult[];
  /** console.log з коду користувача і тестів. */
  logs: string[];
  /** Помилка компіляції чи виконання поза тестами. */
  error?: string;
  timedOut?: boolean;
  durationMs: number;
}

export interface PreviewJob {
  language: Language;
  solution: string;
  setup?: string;
}

/** Розмір iframe для тестів за замовчуванням. */
export const DEFAULT_VIEWPORT = { width: 800, height: 600 } as const;

export type HostMessage =
  | { type: 'run'; job: RunJob }
  | { type: 'preview'; job: PreviewJob }
  | { type: 'eval'; id: string; language: Language; code: string };

export type SandboxMessage =
  | { type: 'ready' }
  | { type: 'started'; id: string }
  | { type: 'result'; id: string; report: RunReport }
  | { type: 'preview-error'; error: string }
  /** Тест просить змінити розмір iframe пісочниці (page.at(ширина) для media queries). */
  | { type: 'viewport'; width: number; height: number }
  | { type: 'eval-result'; id: string; logs: string[]; error?: string; value?: string };
