import type { Language, RunReport } from '@learn/sandbox/protocol';

export type Level = 'intern' | 'junior' | 'middle' | 'senior';
export type SelfLevel = Level | 'none';
export type Area = 'fundamentals' | 'frontend' | 'backend' | 'database' | 'devops' | 'architecture';
export type Purpose = 'onboarding' | 'goal-change';
export type Goal = 'refresh' | 'interview' | 'projects' | 'career';
export type Pace = 'sprint' | 'steady' | 'deep';
export type Format = 'practice' | 'theory' | 'visual' | 'cards';

export interface SurveyAnswers {
  packId: string;
  goal: Goal;
  technologies: string[];
  areaLevels: Partial<Record<Area, SelfLevel>>;
  currentLevel: Level;
  targetLevel: Level;
  pace: Pace;
  weeklyHours: number | null;
  formats: Format[];
  diagnostic: Record<string, number> | null;
}

export interface Profile extends SurveyAnswers {
  createdAt: string;
  updatedAt: string;
}

export type TopicState = 'done' | 'in_progress' | 'available' | 'locked' | 'missing';

export interface RoadmapEntry {
  position: number;
  topicId: string;
  title: string;
  summary: string;
  level: Level;
  levelLabel: string;
  optional: boolean;
  reason: string;
  state: TopicState;
  passed: number;
  total: number;
  blockedBy: string[];
  area: Area;
  areaLabel: string;
  fastTrack: boolean;
  hours: number;
  week: number;
}

export interface AreaSummary {
  area: Area;
  label: string;
  topics: number;
  done: number;
  hours: number;
  tasksPassed: number;
  tasksTotal: number;
}

export interface RoadmapView {
  packId: string;
  packTitle: string;
  entries: RoadmapEntry[];
  next: { topicId: string; title: string; taskId: string | null; taskTitle: string | null } | null;
  doneCount: number;
  requiredCount: number;
  requiredDone: number;
  complete: boolean;
  areas: AreaSummary[];
  totalHours: number;
  totalWeeks: number;
  weeklyHours: number;
}

export interface AppState {
  profile: Profile | null;
  draft: { purpose: Purpose; answers: Partial<SurveyAnswers>; updatedAt: string } | null;
  bookmark: { topicId: string; topicTitle: string; taskId: string | null; taskTitle: string | null; taskOrder: number | null } | null;
  roadmap: RoadmapView | null;
  roadmapRebuilt: boolean;
}

export interface Technology {
  tag: string;
  label: string;
  area: Area;
  description?: string;
  topics: number;
}

export interface DiagnosticQuestion {
  id: string;
  area: Area;
  question: string;
  options: string[];
}

export interface SurveyOptions {
  packs: {
    id: string;
    title: string;
    description: string;
    technologies: Technology[];
    topics: number;
    levels: Level[];
    diagnostics: DiagnosticQuestion[];
  }[];
  levels: { id: Level; label: string }[];
  areas: { id: Area; label: string }[];
  diagnosticPerArea: number;
}

export type TaskType = 'quiz' | 'order' | 'code' | 'open';
export type TaskStatus = 'pending' | 'passed' | 'failed';

export interface Card {
  id: string;
  q: string;
  a: string;
}

export interface TopicDetail {
  id: string;
  title: string;
  summary: string;
  level: Level;
  levelLabel: string;
  area: Area;
  areaLabel: string;
  tags: string[];
  cheatsheet: string[];
  cards: Card[];
  fastTrack: boolean;
  estimatedHours: number;
  prerequisites: { id: string; title: string }[];
  theory: string;
  theoryReadAt: string | null;
  state: TopicState;
  blockedBy: string[];
  inRoadmap: boolean;
  passThreshold: number;
  progress: { passed: number; total: number; done: boolean; requiredMissing: number[] };
  nextTaskId: string | null;
  replay: {
    run: number;
    completions: number;
    bestPassed: number;
    completedAt: string | null;
    history: { run: number; attempts: number; passedTasks: number; finishedAt: string }[];
    variants: number;
  };
  tasks: {
    id: string;
    order: number;
    title: string;
    type: TaskType;
    language: Language | null;
    difficulty: number;
    required: boolean;
    status: TaskStatus;
    attempts: number;
  }[];
}

interface TaskBase {
  topicId: string;
  topicTitle: string;
  id: string;
  order: number;
  total: number;
  title: string;
  difficulty: number;
  required: boolean;
  prompt: string;
  hint: string | null;
  status: TaskStatus;
  attempts: number;
  lastAnswer: string | null;
  prevTaskId: string | null;
  nextTaskId: string | null;
  run: number;
  variant: { index: number; count: number };
}

export type CodeTaskDetail = TaskBase & {
  type: 'code';
  language: Language;
  code: string;
  starter: string;
  tests: string;
  setup: string | null;
  timeoutMs: number;
  solutionAvailable: boolean;
  solutionAfterAttempts: number;
};

export type TaskDetail =
  | (TaskBase & { type: 'quiz'; options: string[]; multiple: boolean })
  | (TaskBase & { type: 'order'; items: { id: string; text: string }[] })
  | (TaskBase & { type: 'open'; checklist: string[] })
  | CodeTaskDetail;

export interface AttemptResult {
  passed: boolean;
  feedback: {
    message: string;
    explanation?: string | null;
    hint?: string | null;
    missing?: string[];
  };
  status: TaskStatus;
  attempts: number;
  topic: { passed: number; total: number; done: boolean };
  topicJustCompleted: boolean;
  nextTaskId: string | null;
  nextTopic: { topicId: string; title: string } | null;
}

export interface GoalReport {
  keptDone: string[];
  outsideRoadmap: string[];
  newTopics: string[];
}

export type Grade = 'again' | 'hard' | 'good' | 'easy';

export interface ReviewSession {
  cards: { id: string; q: string; a: string; topicId: string; topicTitle: string; box: number; isNew: boolean }[];
  counts: { due: number; fresh: number; total: number; learned: number };
  boxes: number[];
  nextDueAt: string | null;
}

export interface VerificationTask {
  topicId: string;
  taskId: string;
  variant: number;
  title: string;
  language: Language;
  starter: string;
  solution: string;
  tests: string;
  setup: string | null;
  timeoutMs: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Сервер недоступний. Перевірте, що запущено npm run dev.', 0);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: { message?: unknown; details?: unknown } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(`Сервер повернув неочікувану відповідь (${res.status}). Перевірте, що API запущено.`, res.status);
  }
  if (!res.ok) {
    const message = data?.message ?? `Помилка ${res.status}`;
    const details = Array.isArray(data?.details) ? `: ${data.details.join('; ')}` : '';
    throw new ApiError(`${Array.isArray(message) ? message.join('; ') : String(message)}${details}`, res.status);
  }
  return data as T;
}

const t = (topicId: string, taskId?: string) =>
  `/topics/${encodeURIComponent(topicId)}${taskId ? `/tasks/${encodeURIComponent(taskId)}` : ''}`;

export const api = {
  state: () => request<AppState>('GET', '/state'),
  survey: () => request<SurveyOptions>('GET', '/survey'),
  saveDraft: (purpose: Purpose, answers: Partial<SurveyAnswers>) =>
    request<{ answers: Partial<SurveyAnswers> }>('PUT', '/survey/draft', { purpose, answers }),
  clearDraft: () => request<void>('DELETE', '/survey/draft'),
  completeSurvey: (answers: SurveyAnswers) => request<AppState>('POST', '/survey/complete', { answers }),
  changeGoal: (answers: SurveyAnswers) => request<GoalReport>('POST', '/goal', { answers }),
  topic: (id: string) => request<TopicDetail>('GET', t(id)),
  theoryRead: (id: string) => request<void>('POST', `${t(id)}/theory-read`),
  restart: (id: string) => request<{ run: number; bestPassed: number; completions: number }>('POST', `${t(id)}/restart`),
  task: (topicId: string, taskId: string) => request<TaskDetail>('GET', t(topicId, taskId)),
  saveCode: (topicId: string, taskId: string, code: string) => request<void>('PUT', `${t(topicId, taskId)}/code`, { code }),
  resetCode: (topicId: string, taskId: string) => request<{ code: string }>('DELETE', `${t(topicId, taskId)}/code`),
  solution: (topicId: string, taskId: string) => request<{ solution: string }>('GET', `${t(topicId, taskId)}/solution`),
  attempt: (
    topicId: string,
    taskId: string,
    body: { selected?: number[]; confirmed?: number[]; order?: string[]; code?: string; report?: RunReport },
  ) => request<AttemptResult>('POST', `${t(topicId, taskId)}/attempts`, body),
  bookmark: (topicId: string | null, taskId: string | null) => request<void>('PUT', '/session', { topicId, taskId }),
  review: () => request<ReviewSession>('GET', '/review'),
  grade: (cardId: string, grade: Grade) => request<{ box: number; dueAt: string }>('POST', `/review/${encodeURIComponent(cardId)}`, { grade }),
  verificationTasks: () => request<VerificationTask[]>('GET', '/dev/code-tasks'),
};

export const TASK_TYPE_LABEL: Record<TaskType, string> = { quiz: 'Тест', order: 'Порядок', code: 'Код', open: 'Практика' };

export const LANGUAGE_LABEL: Record<Language, string> = {
  js: 'JavaScript',
  ts: 'TypeScript',
  tsx: 'React (TSX)',
  sql: 'SQL',
  dockerfile: 'Dockerfile',
  yaml: 'Compose (YAML)',
  shell: 'Термінал',
  html: 'HTML',
  css: 'CSS',
  dom: 'JS у браузері (DOM)',
};

export const STATE_LABEL: Record<TopicState, string> = {
  done: 'Пройдено',
  in_progress: 'У процесі',
  available: 'Доступно',
  locked: 'Заблоковано',
  missing: 'Немає в контенті',
};

export const AREA_ORDER: Area[] = ['fundamentals', 'frontend', 'backend', 'database', 'devops', 'architecture'];

/** Короткі назви ліній для карти навчання. */
export const AREA_SHORT: Record<Area, string> = {
  fundamentals: 'Основи',
  frontend: 'Frontend',
  backend: 'Backend',
  database: 'Бази даних',
  devops: 'DevOps',
  architecture: 'Архітектура',
};
