import { z } from 'zod';
import { AREAS } from '../domain/areas.js';
import { LEVELS } from '../domain/levels.js';

/** Скільки практичних завдань має бути в кожній темі. Інваріант продукту. */
export const TASKS_PER_TOPIC = 10;
/** Мінімум карток для інтервального повторення в темі. */
export const MIN_CARDS_PER_TOPIC = 5;
/** Обовʼязковий розділ теорії: як перенести тему в реальний проєкт. */
export const PROJECT_SECTION = '## Як застосувати в проєкті';

/** Мови код-завдань; виконуються в браузерній пісочниці (див. packages/sandbox). */
export const CODE_LANGUAGES = ['js', 'ts', 'tsx', 'sql', 'dockerfile', 'yaml', 'shell', 'html', 'css', 'dom'] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'id: лише малі латинські літери, цифри та дефіс');

const base = {
  id,
  order: z.number().int(),
  title: z.string().min(1),
  difficulty: z.number().int().min(1).max(5),
  required: z.boolean().default(false),
  prompt: z.string().min(1),
  hint: z.string().optional(),
  /**
   * Варіанти для повторного проходження: кожен — словник замін «було → стало» (імена функцій, таблиць,
   * колонок, значень), що застосовується до всіх текстів завдання. Оригінал — нульовий варіант.
   */
  variants: z.array(z.record(z.string().min(1), z.string())).max(5).optional(),
};

export const QuizTaskSchema = z.object({
  ...base,
  type: z.literal('quiz'),
  options: z.array(z.string().min(1)).min(2),
  /** Індекси правильних варіантів (з нуля). Більше одного — множинний вибір. */
  answer: z.array(z.number().int().min(0)).min(1),
  explanation: z.string().optional(),
});

/** Розставити кроки в правильному порядку (життєвий цикл запиту, етапи збірки образу…). */
export const OrderTaskSchema = z.object({
  ...base,
  type: z.literal('order'),
  /** Елементи у ПРАВИЛЬНОМУ порядку; користувачу показуються перемішаними. */
  items: z.array(z.string().min(1)).min(3).max(10),
  explanation: z.string().optional(),
});

export const CodeTaskSchema = z.object({
  ...base,
  type: z.literal('code'),
  language: z.enum(CODE_LANGUAGES),
  /** Стартовий код у редакторі. Не має проходити тести. */
  starter: z.string(),
  /** Еталонне рішення: має проходити всі тести (перевіряється автоматично). */
  solution: z.string().min(1),
  /** Тести у стилі Vitest (test/expect), TypeScript. Імпортують рішення як './solution'. */
  tests: z.string().min(1),
  /**
   * Для SQL: схема і дані, що створюються перед перевіркою.
   * Для css (обовʼязково) і dom (необовʼязково): HTML-розмітка, яку пісочниця монтує перед тестами.
   */
  setup: z.string().optional(),
  timeoutMs: z.number().int().positive().max(60_000).default(5_000),
});

export const OpenTaskSchema = z.object({
  ...base,
  type: z.literal('open'),
  /** Пункти самоперевірки; завдання зараховується, коли всі підтверджено. */
  checklist: z.array(z.string().min(1)).min(1),
});

export const TaskSchema = z.discriminatedUnion('type', [QuizTaskSchema, OrderTaskSchema, CodeTaskSchema, OpenTaskSchema]);

export const CardSchema = z.object({
  q: z.string().min(1),
  a: z.string().min(1),
});

export const TopicSchema = z.object({
  id,
  title: z.string().min(1),
  level: z.enum(LEVELS),
  area: z.enum(AREAS),
  summary: z.string().min(1),
  prerequisites: z.array(id).default([]),
  /** Технології (теги з pack.yaml → technologies), до яких належить тема. */
  tags: z.array(z.string().min(1)).min(1),
  estimatedHours: z.number().positive(),
  /** Файл теорії (markdown) відносно теки теми. */
  theory: z.string().default('theory.md'),
  /** 3–8 ключових ідей: шпаргалка для швидкого повторення. */
  cheatsheet: z.array(z.string().min(1)).min(3).max(8),
  /** Картки для інтервального повторення. */
  cards: z.array(CardSchema),
  tasks: z.array(TaskSchema),
});

export const TechnologySchema = z.object({
  tag: z.string().min(1),
  label: z.string().min(1),
  area: z.enum(AREAS),
  description: z.string().optional(),
});

export const DiagnosticSchema = z.object({
  id,
  area: z.enum(AREAS),
  question: z.string().min(1),
  options: z.array(z.string().min(1)).min(2),
  answer: z.number().int().min(0),
});

export const PackSchema = z.object({
  id,
  title: z.string().min(1),
  description: z.string().min(1),
  technologies: z.array(TechnologySchema).min(1),
  /** Короткі діагностичні питання для опитування (необовʼязкові для користувача). */
  diagnostics: z.array(DiagnosticSchema).default([]),
  version: z.string().default('1'),
});

export type QuizTask = z.infer<typeof QuizTaskSchema>;
export type OrderTask = z.infer<typeof OrderTaskSchema>;
export type CodeTask = z.infer<typeof CodeTaskSchema>;
export type OpenTask = z.infer<typeof OpenTaskSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type Card = z.infer<typeof CardSchema>;
export type TopicFile = z.infer<typeof TopicSchema>;
export type PackFile = z.infer<typeof PackSchema>;
export type Technology = z.infer<typeof TechnologySchema>;
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

export interface Topic extends TopicFile {
  /** Абсолютний шлях до теки теми. */
  dir: string;
  packId: string;
}

export interface Pack extends PackFile {
  dir: string;
  topics: Topic[];
}

export interface Catalog {
  packs: Pack[];
  /** Хеш вмісту каталогу — щоб помітити, що контент змінився після побудови роудмапи. */
  hash: string;
}
