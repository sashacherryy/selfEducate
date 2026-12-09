import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { CardState, Grade } from '../core/cards.js';
import { isLevel } from '../core/domain/levels.js';
import type {
  Bookmark,
  Profile,
  Roadmap,
  RoadmapItem,
  RoadmapParams,
  SurveyAnswers,
  SurveyDraft,
  SurveyPurpose,
  TaskProgress,
  TopicProgressRow,
} from '../core/domain/types.js';
import {
  AttemptEntity,
  CardReviewEntity,
  CodeDraftEntity,
  ProfileEntity,
  RoadmapEntity,
  RoadmapItemEntity,
  SessionEntity,
  SurveyDraftEntity,
  TaskProgressEntity,
  TopicProgressEntity,
} from './entities.js';

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

/**
 * Доступ до даних користувача поверх одного EntityManager.
 * Через StoreService.tx() усі виклики всередині колбека йдуть в одній транзакції.
 */
export class Store {
  constructor(readonly m: EntityManager) {}

  // ---------- профіль ----------

  async getProfile(): Promise<Profile | null> {
    const row = await this.m.findOneBy(ProfileEntity, { id: 1 });
    if (!row || !isLevel(row.currentLevel) || !isLevel(row.targetLevel)) return null;
    const d = row.details ?? {};
    if (!d.goal || !d.pace || !d.areaLevels || !d.formats || d.diagnostic === undefined) return null;
    return {
      packId: row.packId,
      currentLevel: row.currentLevel,
      targetLevel: row.targetLevel,
      technologies: row.technologies,
      weeklyHours: row.weeklyHours,
      goal: d.goal,
      areaLevels: d.areaLevels,
      pace: d.pace,
      formats: d.formats,
      diagnostic: d.diagnostic,
      createdAt: iso(row.createdAt)!,
      updatedAt: iso(row.updatedAt)!,
    };
  }

  async saveProfile(a: SurveyAnswers): Promise<Profile> {
    const details = { goal: a.goal, areaLevels: a.areaLevels, pace: a.pace, formats: a.formats, diagnostic: a.diagnostic };
    await this.m.query(
      `INSERT INTO profile (id, pack_id, current_level, target_level, technologies, weekly_hours, details)
       VALUES (1, $1, $2, $3, $4::jsonb, $5, $6::jsonb)
       ON CONFLICT (id) DO UPDATE SET pack_id = EXCLUDED.pack_id, current_level = EXCLUDED.current_level,
         target_level = EXCLUDED.target_level, technologies = EXCLUDED.technologies,
         weekly_hours = EXCLUDED.weekly_hours, details = EXCLUDED.details, updated_at = now()`,
      [a.packId, a.currentLevel, a.targetLevel, JSON.stringify(a.technologies), a.weeklyHours, JSON.stringify(details)],
    );
    return (await this.getProfile())!;
  }

  // ---------- чернетка опитування ----------

  async getDraft(): Promise<SurveyDraft | null> {
    const row = await this.m.findOneBy(SurveyDraftEntity, { id: 1 });
    return row ? { purpose: row.purpose, answers: row.answers, updatedAt: iso(row.updatedAt)! } : null;
  }

  async saveDraft(purpose: SurveyPurpose, answers: Partial<SurveyAnswers>): Promise<void> {
    await this.m.query(
      `INSERT INTO survey_draft (id, purpose, answers) VALUES (1, $1, $2::jsonb)
       ON CONFLICT (id) DO UPDATE SET purpose = EXCLUDED.purpose, answers = EXCLUDED.answers, updated_at = now()`,
      [purpose, JSON.stringify(answers)],
    );
  }

  async clearDraft(): Promise<void> {
    await this.m.delete(SurveyDraftEntity, { id: 1 });
  }

  // ---------- роудмапа ----------

  async getActiveRoadmap(): Promise<Roadmap | null> {
    const row = await this.m.findOne(RoadmapEntity, { where: { active: true }, order: { id: 'DESC' } });
    if (!row) return null;
    const items = await this.m.find(RoadmapItemEntity, { where: { roadmapId: row.id }, order: { position: 'ASC' } });
    return {
      id: row.id,
      packId: row.packId,
      contentHash: row.contentHash,
      params: row.params,
      createdAt: iso(row.createdAt)!,
      items: items.map((i): RoadmapItem => ({
        position: i.position,
        topicId: i.topicId,
        level: i.level,
        optional: i.optional,
        reason: i.reason,
        area: i.area,
        fastTrack: i.fastTrack,
        hours: i.hours,
        week: i.week,
      })),
    };
  }

  /** Деактивує попередню роудмапу і зберігає нову. Прогрес тем при цьому не чіпається. */
  async replaceRoadmap(packId: string, contentHash: string, params: RoadmapParams, items: RoadmapItem[]): Promise<Roadmap> {
    await this.m.update(RoadmapEntity, { active: true }, { active: false });
    const saved = await this.m.save(RoadmapEntity, this.m.create(RoadmapEntity, { packId, contentHash, params, active: true }));
    if (items.length) {
      await this.m.insert(
        RoadmapItemEntity,
        items.map((i) => ({
          roadmapId: saved.id,
          position: i.position,
          topicId: i.topicId,
          level: i.level,
          optional: i.optional,
          reason: i.reason,
          area: i.area,
          fastTrack: i.fastTrack,
          hours: i.hours,
          week: i.week,
        })),
      );
    }
    return (await this.getActiveRoadmap())!;
  }

  // ---------- прогрес ----------

  async getTopicProgress(topicId: string): Promise<TopicProgressRow> {
    const row = await this.m.findOneBy(TopicProgressEntity, { topicId });
    return toTopicProgress(topicId, row);
  }

  async allTopicProgress(): Promise<TopicProgressRow[]> {
    const rows = await this.m.find(TopicProgressEntity, { order: { topicId: 'ASC' } });
    return rows.map((r) => toTopicProgress(r.topicId, r));
  }

  /**
   * Нове проходження теми: завдання й чернетки коду поточного проходження скидаються,
   * найкращий результат, кількість проходжень, дата першого проходження й історія спроб лишаються.
   */
  async restartTopic(topicId: string, seed: number): Promise<TopicProgressRow> {
    await this.markTopicStarted(topicId);
    await this.m.query(
      `UPDATE topic_progress SET run = run + 1, seed = $2,
         best_passed = GREATEST(best_passed, (SELECT count(*) FROM task_progress WHERE topic_id = $1 AND status = 'passed'))
       WHERE topic_id = $1`,
      [topicId, seed],
    );
    await this.m.query(`DELETE FROM task_progress WHERE topic_id = $1`, [topicId]);
    await this.m.query(`DELETE FROM code_draft WHERE topic_id = $1`, [topicId]);
    return this.getTopicProgress(topicId);
  }

  async updateBest(topicId: string, passed: number): Promise<void> {
    await this.m.query(`UPDATE topic_progress SET best_passed = GREATEST(best_passed, $2) WHERE topic_id = $1`, [topicId, passed]);
  }

  /** Історія: скільки спроб і зарахованих завдань у кожному проходженні теми. */
  async runHistory(topicId: string): Promise<{ run: number; attempts: number; passedTasks: number; finishedAt: string }[]> {
    const rows: { run: number; attempts: string; passed_tasks: string; finished_at: Date }[] = await this.m.query(
      `SELECT run, count(*) AS attempts, count(DISTINCT task_id) FILTER (WHERE passed) AS passed_tasks, max(created_at) AS finished_at
       FROM attempt WHERE topic_id = $1 GROUP BY run ORDER BY run`,
      [topicId],
    );
    return rows.map((r) => ({ run: r.run, attempts: Number(r.attempts), passedTasks: Number(r.passed_tasks), finishedAt: iso(r.finished_at)! }));
  }

  async markTopicStarted(topicId: string): Promise<void> {
    await this.m.query(
      `INSERT INTO topic_progress (topic_id, started_at) VALUES ($1, now())
       ON CONFLICT (topic_id) DO UPDATE SET started_at = COALESCE(topic_progress.started_at, EXCLUDED.started_at)`,
      [topicId],
    );
  }

  async markTheoryRead(topicId: string): Promise<void> {
    await this.markTopicStarted(topicId);
    await this.m.query(`UPDATE topic_progress SET theory_read_at = COALESCE(theory_read_at, now()) WHERE topic_id = $1`, [topicId]);
  }

  /** Тему пройдено в поточному проходженні: перша дата лишається, лічильник проходжень зростає. */
  async setTopicCompleted(topicId: string): Promise<void> {
    await this.markTopicStarted(topicId);
    await this.m.query(`UPDATE topic_progress SET completed_at = COALESCE(completed_at, now()), completions = completions + 1 WHERE topic_id = $1`, [topicId]);
  }

  async getTaskProgress(topicId: string): Promise<Map<string, TaskProgress>> {
    const rows = await this.m.findBy(TaskProgressEntity, { topicId });
    return new Map(rows.map((r) => [r.taskId, toTaskProgress(r)]));
  }

  async allTaskProgress(): Promise<TaskProgress[]> {
    const rows = await this.m.find(TaskProgressEntity, { order: { topicId: 'ASC', taskId: 'ASC' } });
    return rows.map(toTaskProgress);
  }

  /** Прогрес усіх тем одним запитом — для побудови стану роудмапи. */
  async taskProgressByTopic(): Promise<Map<string, Map<string, TaskProgress>>> {
    const result = new Map<string, Map<string, TaskProgress>>();
    for (const p of await this.allTaskProgress()) {
      if (!result.has(p.topicId)) result.set(p.topicId, new Map());
      result.get(p.topicId)!.set(p.taskId, p);
    }
    return result;
  }

  /** Записує спробу. Зарахований результат не скасовується наступною невдалою спробою. */
  async recordAttempt(topicId: string, taskId: string, passed: boolean, answer: string | null, details?: string, run = 1): Promise<TaskProgress> {
    await this.markTopicStarted(topicId);
    await this.m.insert(AttemptEntity, { topicId, taskId, passed, details: details ?? null, run });
    await this.m.query(
      `INSERT INTO task_progress (topic_id, task_id, status, attempts, last_answer)
       VALUES ($1, $2, $3, 1, $4)
       ON CONFLICT (topic_id, task_id) DO UPDATE SET
         status = CASE WHEN task_progress.status = 'passed' THEN 'passed' ELSE EXCLUDED.status END,
         attempts = task_progress.attempts + 1,
         last_answer = EXCLUDED.last_answer,
         updated_at = now()`,
      [topicId, taskId, passed ? 'passed' : 'failed', answer],
    );
    return toTaskProgress((await this.m.findOneBy(TaskProgressEntity, { topicId, taskId }))!);
  }

  async attemptCount(): Promise<number> {
    return this.m.count(AttemptEntity);
  }

  // ---------- код із редактора ----------

  async getCode(topicId: string, taskId: string): Promise<string | null> {
    return (await this.m.findOneBy(CodeDraftEntity, { topicId, taskId }))?.code ?? null;
  }

  async saveCode(topicId: string, taskId: string, code: string): Promise<void> {
    await this.m.query(
      `INSERT INTO code_draft (topic_id, task_id, code) VALUES ($1, $2, $3)
       ON CONFLICT (topic_id, task_id) DO UPDATE SET code = EXCLUDED.code, updated_at = now()`,
      [topicId, taskId, code],
    );
  }

  async deleteCode(topicId: string, taskId: string): Promise<void> {
    await this.m.delete(CodeDraftEntity, { topicId, taskId });
  }

  // ---------- картки ----------

  async cardStates(): Promise<Map<string, CardState>> {
    const rows = await this.m.find(CardReviewEntity);
    return new Map(
      rows.map((r) => [r.cardId, { cardId: r.cardId, topicId: r.topicId, box: r.box, dueAt: iso(r.dueAt)!, reviews: r.reviews, lapses: r.lapses }]),
    );
  }

  async saveCardReview(cardId: string, topicId: string, next: { box: number; dueAt: Date; reviews: number; lapses: number }, grade: Grade): Promise<void> {
    await this.m.query(
      `INSERT INTO card_review (card_id, topic_id, box, due_at, reviews, lapses, last_grade) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (card_id) DO UPDATE SET box = EXCLUDED.box, due_at = EXCLUDED.due_at, reviews = EXCLUDED.reviews,
         lapses = EXCLUDED.lapses, last_grade = EXCLUDED.last_grade, updated_at = now()`,
      [cardId, topicId, next.box, next.dueAt, next.reviews, next.lapses, grade],
    );
  }

  // ---------- закладка ----------

  async getBookmark(): Promise<Bookmark | null> {
    const row = await this.m.findOneBy(SessionEntity, { id: 1 });
    return row ? { topicId: row.topicId, taskId: row.taskId, updatedAt: iso(row.updatedAt)! } : null;
  }

  async setBookmark(topicId: string | null, taskId: string | null): Promise<void> {
    await this.m.query(
      `INSERT INTO session (id, topic_id, task_id) VALUES (1, $1, $2)
       ON CONFLICT (id) DO UPDATE SET topic_id = EXCLUDED.topic_id, task_id = EXCLUDED.task_id, updated_at = now()`,
      [topicId, taskId],
    );
  }

  // ---------- імпорт / скидання ----------

  async resetAll(): Promise<void> {
    await this.m.query(
      'TRUNCATE profile, survey_draft, roadmap_item, roadmap, topic_progress, task_progress, attempt, code_draft, session, card_review RESTART IDENTITY',
    );
  }

  async importProgress(topics: (Omit<TopicProgressRow, 'completions'> & { completions?: number })[], tasks: TaskProgress[]): Promise<void> {
    for (const t of topics) {
      await this.m.insert(TopicProgressEntity, {
        topicId: t.topicId,
        theoryReadAt: t.theoryReadAt ? new Date(t.theoryReadAt) : null,
        startedAt: t.startedAt ? new Date(t.startedAt) : null,
        completedAt: t.completedAt ? new Date(t.completedAt) : null,
        run: t.run ?? 1,
        seed: t.seed ?? 0,
        bestPassed: t.bestPassed ?? 0,
        completions: t.completions ?? (t.completedAt ? 1 : 0),
      });
    }
    for (const t of tasks) {
      await this.m.query(
        `INSERT INTO task_progress (topic_id, task_id, status, attempts, last_answer, updated_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [t.topicId, t.taskId, t.status, t.attempts, t.lastAnswer, t.updatedAt],
      );
    }
  }
}

function toTopicProgress(topicId: string, row: TopicProgressEntity | null | undefined): TopicProgressRow {
  return {
    topicId,
    theoryReadAt: iso(row?.theoryReadAt),
    startedAt: iso(row?.startedAt),
    completedAt: iso(row?.completedAt),
    run: row?.run ?? 1,
    seed: row?.seed ?? 0,
    bestPassed: row?.bestPassed ?? 0,
    completions: row?.completions ?? 0,
  };
}

function toTaskProgress(r: TaskProgressEntity): TaskProgress {
  return {
    topicId: r.topicId,
    taskId: r.taskId,
    status: r.status,
    attempts: r.attempts,
    lastAnswer: r.lastAnswer,
    updatedAt: iso(r.updatedAt)!,
  };
}

@Injectable()
export class StoreService {
  constructor(private readonly dataSource: DataSource) {}

  get store(): Store {
    return new Store(this.dataSource.manager);
  }

  tx<T>(fn: (store: Store) => Promise<T>): Promise<T> {
    return this.dataSource.transaction((m) => fn(new Store(m)));
  }
}
