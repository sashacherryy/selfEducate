import type { Catalog, Task, Topic } from './content/schema.js';
import { findTopic } from './content/loader.js';
import type { Roadmap, RoadmapItem, TaskProgress } from './domain/types.js';

/** Скільки завдань із 10 треба зарахувати, щоб тема вважалась пройденою. */
export const PASS_THRESHOLD = 7;

export interface TopicSummary {
  passed: number;
  total: number;
  requiredMissing: Task[];
  done: boolean;
  attempted: boolean;
}

/** Тема пройдена, коли зараховано ≥ 7 з 10 завдань і всі обовʼязкові (required). */
export function summarizeTopic(topic: Topic, progress: Map<string, TaskProgress>): TopicSummary {
  let passed = 0;
  let attempted = false;
  const requiredMissing: Task[] = [];
  for (const task of topic.tasks) {
    const p = progress.get(task.id);
    if (p) attempted = true;
    if (p?.status === 'passed') passed++;
    else if (task.required) requiredMissing.push(task);
  }
  return {
    passed,
    total: topic.tasks.length,
    requiredMissing,
    done: passed >= PASS_THRESHOLD && requiredMissing.length === 0,
    attempted,
  };
}

export type TopicState = 'done' | 'in_progress' | 'available' | 'locked' | 'missing';

export interface RoadmapEntry {
  item: RoadmapItem;
  topic: Topic | undefined;
  state: TopicState;
  summary: TopicSummary | null;
  /** Незавершені пререквізити, через які тема заблокована. */
  blockedBy: string[];
}

export interface RoadmapState {
  entries: RoadmapEntry[];
  next: RoadmapEntry | null;
  doneCount: number;
  requiredCount: number;
  complete: boolean;
}

export function computeRoadmapState(
  roadmap: Roadmap,
  catalog: Catalog,
  progressOf: (topicId: string) => Map<string, TaskProgress>,
  startedTopics: ReadonlySet<string> = new Set(),
  /** Теми, пройдені хоча б раз: лишаються пройденими, навіть коли їх почали проходити заново. */
  completedTopics: ReadonlySet<string> = new Set(),
): RoadmapState {
  const summaries = new Map<string, TopicSummary>();
  for (const item of roadmap.items) {
    const topic = findTopic(catalog, item.topicId);
    if (topic) summaries.set(item.topicId, summarizeTopic(topic, progressOf(item.topicId)));
  }
  const optional = new Set(roadmap.items.filter((i) => i.optional).map((i) => i.topicId));
  // Пререквізит не блокує, якщо він пройдений або нижче рівня користувача.
  const isDone = (id: string) => summaries.get(id)?.done === true || completedTopics.has(id);
  const satisfied = (id: string) => optional.has(id) || isDone(id);

  const entries: RoadmapEntry[] = roadmap.items.map((item) => {
    const topic = findTopic(catalog, item.topicId);
    const summary = summaries.get(item.topicId) ?? null;
    if (!topic || !summary) return { item, topic, state: 'missing', summary: null, blockedBy: [] };
    const blockedBy = topic.prerequisites.filter((p) => roadmap.items.some((i) => i.topicId === p) && !satisfied(p));
    let state: TopicState;
    if (isDone(item.topicId)) state = 'done';
    else if (blockedBy.length) state = 'locked';
    else if (summary.attempted || startedTopics.has(topic.id)) state = 'in_progress';
    else state = 'available';
    return { item, topic, state, summary, blockedBy };
  });

  const actionable = (e: RoadmapEntry) => e.state === 'in_progress' || e.state === 'available';
  const next =
    entries.find((e) => !e.item.optional && actionable(e)) ?? entries.find((e) => actionable(e)) ?? null;
  const mandatory = entries.filter((e) => !e.item.optional);
  const doneCount = entries.filter((e) => e.state === 'done').length;
  return {
    entries,
    next,
    doneCount,
    requiredCount: mandatory.length,
    complete: mandatory.every((e) => e.state === 'done'),
  };
}

/** Наступне завдання теми: перше за порядком незараховане. */
export function nextTask(topic: Topic, progress: Map<string, TaskProgress>): Task | null {
  return [...topic.tasks].sort((a, b) => a.order - b.order).find((t) => progress.get(t.id)?.status !== 'passed') ?? null;
}
