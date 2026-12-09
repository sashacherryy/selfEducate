import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { nextTask, computeRoadmapState, type RoadmapState } from '../core/progress.js';
import { buildRoadmap, DEFAULT_WEEKLY_HOURS, RoadmapError } from '../core/roadmap.js';
import { DIAGNOSTIC_PER_AREA, isComplete, sanitizeDraft, weakAreas } from '../core/survey.js';
import { AREA_LABELS, AREAS, type Area } from '../core/domain/areas.js';
import { LEVEL_LABELS, LEVELS } from '../core/domain/levels.js';
import type { Profile, Roadmap, RoadmapParams, SurveyAnswers } from '../core/domain/types.js';
import { StoreService, type Store } from '../database/store.js';
import { ContentService } from './content.service.js';
import type { DraftBody } from './dto.js';

export interface RoadmapEntryView {
  position: number;
  topicId: string;
  title: string;
  summary: string;
  level: string;
  levelLabel: string;
  optional: boolean;
  reason: string;
  state: string;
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
  entries: RoadmapEntryView[];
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

export interface GoalChangeReport {
  keptDone: string[];
  outsideRoadmap: string[];
  newTopics: string[];
}

@Injectable()
export class LearnerService {
  constructor(
    private readonly stores: StoreService,
    private readonly content: ContentService,
  ) {}

  /** Усе, що потрібно головній сторінці: профіль, чернетка опитування, закладка, роудмапа. */
  async state() {
    const store = this.stores.store;
    const profile = await store.getProfile();
    const draft = await store.getDraft();
    let roadmap: RoadmapView | null = null;
    let rebuilt = false;
    if (profile) {
      const ensured = await this.ensureRoadmap(store, profile);
      rebuilt = ensured.rebuilt;
      roadmap = await this.roadmapView(store, ensured.roadmap);
    }
    const bookmark = await store.getBookmark();
    const topic = bookmark?.topicId ? this.content.topic(bookmark.topicId) : undefined;
    const task = topic && bookmark?.taskId ? topic.tasks.find((t) => t.id === bookmark.taskId) : undefined;
    return {
      profile,
      draft: draft && { ...draft, answers: sanitizeDraft(draft.answers, this.content.catalog) },
      bookmark: topic
        ? { topicId: topic.id, topicTitle: topic.title, taskId: task?.id ?? null, taskTitle: task?.title ?? null, taskOrder: task?.order ?? null }
        : null,
      roadmap,
      roadmapRebuilt: rebuilt,
    };
  }

  surveyOptions() {
    return {
      packs: this.content.catalog.packs.map((p) => ({
        id: p.id,
        title: p.title,
        description: p.description,
        technologies: p.technologies.map((t) => ({
          ...t,
          topics: p.topics.filter((topic) => topic.tags.includes(t.tag)).length,
        })),
        topics: p.topics.length,
        levels: [...new Set(p.topics.map((t) => t.level))],
        // Без правильних відповідей: перевіряє сервер.
        diagnostics: p.diagnostics.map(({ answer: _answer, ...q }) => q),
      })),
      levels: LEVELS.map((id) => ({ id, label: LEVEL_LABELS[id] })),
      areas: AREAS.map((id) => ({ id, label: AREA_LABELS[id] })),
      diagnosticPerArea: DIAGNOSTIC_PER_AREA,
    };
  }

  /** Зберігає відповіді після кожного кроку. Недійсні відповіді відкидаються, а не ламають чернетку. */
  async saveDraft(body: DraftBody) {
    const answers = sanitizeDraft(body.answers as Partial<SurveyAnswers>, this.content.catalog);
    await this.stores.store.saveDraft(body.purpose, answers);
    return { purpose: body.purpose, answers };
  }

  async clearDraft() {
    await this.stores.store.clearDraft();
  }

  /** Завершення першого опитування: профіль + роудмапа + видалення чернетки — однією транзакцією. */
  async completeOnboarding(answers: SurveyAnswers) {
    this.assertValidAnswers(answers);
    await this.stores.tx(async (store) => {
      if (await store.getProfile()) throw new ConflictException('Профіль уже створено. Щоб змінити ціль, скористайтеся сторінкою «Змінити ціль».');
      const profile = await store.saveProfile(answers);
      await this.rebuildRoadmap(store, profile);
      await store.clearDraft();
    });
    return this.state();
  }

  /** Зміна цілі: нова роудмапа, пройдені теми лишаються пройденими (прогрес привʼязаний до id теми). */
  async changeGoal(answers: SurveyAnswers): Promise<GoalChangeReport> {
    this.assertValidAnswers(answers);
    return this.stores.tx(async (store) => {
      const before = await store.getActiveRoadmap();
      if (!(await store.getProfile())) throw new ConflictException('Спершу пройдіть опитування.');
      const profile = await store.saveProfile(answers);
      const roadmap = await this.rebuildRoadmap(store, profile);
      await store.clearDraft();
      const done = new Set((await store.allTopicProgress()).filter((t) => t.completedAt).map((t) => t.topicId));
      const inNew = new Set(roadmap.items.map((i) => i.topicId));
      const inOld = new Set(before?.items.map((i) => i.topicId) ?? []);
      return {
        keptDone: [...done].filter((id) => inNew.has(id)),
        outsideRoadmap: [...done].filter((id) => !inNew.has(id)),
        newTopics: [...inNew].filter((id) => !inOld.has(id)),
      };
    });
  }

  async roadmap() {
    const store = this.stores.store;
    const profile = await store.getProfile();
    if (!profile) return null;
    return this.roadmapView(store, (await this.ensureRoadmap(store, profile)).roadmap);
  }

  async setBookmark(topicId: string | null, taskId: string | null) {
    if (topicId) {
      const topic = this.content.requireTopic(topicId);
      if (taskId && !topic.tasks.some((t) => t.id === taskId)) throw new BadRequestException('Невідоме завдання');
    }
    await this.stores.store.setBookmark(topicId, topicId ? taskId : null);
  }

  // ---------- внутрішнє ----------

  private assertValidAnswers(answers: SurveyAnswers) {
    const clean = sanitizeDraft(answers, this.content.catalog);
    if (!isComplete(clean) || clean.technologies.length !== answers.technologies.length || clean.targetLevel !== answers.targetLevel) {
      throw new BadRequestException('Відповіді опитування неповні або суперечливі: перевірте технології, рівні та діагностику.');
    }
  }

  roadmapParams(profile: Profile): RoadmapParams {
    const pack = this.content.pack(profile.packId);
    return {
      currentLevel: profile.currentLevel,
      targetLevel: profile.targetLevel,
      technologies: [...profile.technologies],
      areaLevels: profile.areaLevels,
      pace: profile.pace,
      weeklyHours: profile.weeklyHours,
      goal: profile.goal,
      weakAreas: pack ? weakAreas(pack, profile) : [],
    };
  }

  async rebuildRoadmap(store: Store, profile: Profile): Promise<Roadmap> {
    const pack = this.content.pack(profile.packId);
    if (!pack) throw new ConflictException(`Напрям «${profile.packId}» більше не існує. Змініть ціль навчання.`);
    const params = this.roadmapParams(profile);
    try {
      return await store.replaceRoadmap(pack.id, this.content.catalog.hash, params, buildRoadmap(pack, params));
    } catch (error) {
      if (error instanceof RoadmapError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  /** Перебудовує роудмапу, якщо її немає, змінились параметри або оновився контент. Прогрес не губиться. */
  async ensureRoadmap(store: Store, profile: Profile): Promise<{ roadmap: Roadmap; rebuilt: boolean }> {
    const current = await store.getActiveRoadmap();
    const same =
      current &&
      current.packId === profile.packId &&
      stableJson(current.params) === stableJson(this.roadmapParams(profile)) &&
      current.contentHash === this.content.catalog.hash;
    if (current && same) return { roadmap: current, rebuilt: false };
    const roadmap = await this.stores.tx((tx) => this.rebuildRoadmap(tx, profile));
    return { roadmap, rebuilt: Boolean(current) };
  }

  async computeState(store: Store, roadmap: Roadmap): Promise<RoadmapState> {
    const progress = await store.taskProgressByTopic();
    const topics = await store.allTopicProgress();
    const started = new Set(topics.filter((t) => t.startedAt).map((t) => t.topicId));
    const completed = new Set(topics.filter((t) => t.completedAt).map((t) => t.topicId));
    return computeRoadmapState(roadmap, this.content.catalog, (id) => progress.get(id) ?? new Map(), started, completed);
  }

  async roadmapView(store: Store, roadmap: Roadmap): Promise<RoadmapView> {
    const state = await this.computeState(store, roadmap);
    const progress = await store.taskProgressByTopic();
    const nextTopic = state.next?.topic;
    const upcoming = nextTopic ? nextTask(nextTopic, progress.get(nextTopic.id) ?? new Map()) : null;
    return {
      packId: roadmap.packId,
      packTitle: this.content.pack(roadmap.packId)?.title ?? roadmap.packId,
      entries: state.entries.map((e) => ({
        position: e.item.position,
        topicId: e.item.topicId,
        title: e.topic?.title ?? e.item.topicId,
        summary: e.topic?.summary ?? '',
        level: e.item.level,
        levelLabel: LEVEL_LABELS[e.item.level],
        optional: e.item.optional,
        reason: e.item.reason,
        state: e.state,
        passed: e.summary?.passed ?? 0,
        total: e.summary?.total ?? 0,
        blockedBy: e.blockedBy.map((id) => this.content.topic(id)?.title ?? id),
        area: e.item.area,
        areaLabel: AREA_LABELS[e.item.area],
        fastTrack: e.item.fastTrack,
        hours: e.item.hours,
        week: e.item.week,
      })),
      next: nextTopic
        ? { topicId: nextTopic.id, title: nextTopic.title, taskId: upcoming?.id ?? null, taskTitle: upcoming?.title ?? null }
        : null,
      doneCount: state.doneCount,
      requiredCount: state.requiredCount,
      requiredDone: state.entries.filter((e) => !e.item.optional && e.state === 'done').length,
      complete: state.complete,
      areas: AREAS.map((area) => {
        const list = state.entries.filter((e) => e.item.area === area);
        return {
          area,
          label: AREA_LABELS[area],
          topics: list.length,
          done: list.filter((e) => e.state === 'done').length,
          hours: Math.round(list.reduce((n, e) => n + e.item.hours, 0) * 10) / 10,
          tasksPassed: list.reduce((n, e) => n + (e.summary?.passed ?? 0), 0),
          tasksTotal: list.reduce((n, e) => n + (e.summary?.total ?? 0), 0),
        };
      }).filter((a) => a.topics > 0),
      totalHours: Math.round(roadmap.items.reduce((n, i) => n + i.hours, 0) * 10) / 10,
      totalWeeks: roadmap.items.at(-1)?.week ?? 0,
      weeklyHours: roadmap.params.weeklyHours ?? DEFAULT_WEEKLY_HOURS,
    };
  }
}

/** JSON із відсортованими ключами — для порівняння параметрів роудмапи. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v,
  );
}
