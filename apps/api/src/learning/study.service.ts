import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { topicCards } from '../core/cards.js';
import { checkOpen } from '../core/checkers/open.js';
import { checkOrder, shuffledItems } from '../core/checkers/order.js';
import { checkQuiz, isMultiple } from '../core/checkers/quiz.js';
import { readTheory } from '../core/content/loader.js';
import type { Task, Topic } from '../core/content/schema.js';
import { AREA_LABELS } from '../core/domain/areas.js';
import { LEVEL_LABELS } from '../core/domain/levels.js';
import { nextTask, PASS_THRESHOLD, summarizeTopic } from '../core/progress.js';
import { applyVariant, newSeed, permutation, taskForRun, variantCount, variantIndex, type RunContext } from '../core/variants.js';
import { StoreService, type Store } from '../database/store.js';
import { ContentService } from './content.service.js';
import type { AttemptBody } from './dto.js';

/** Після скількох невдалих спроб можна підглянути еталон (або одразу після зарахування). */
export const SOLUTION_AFTER_ATTEMPTS = 2;
import { LearnerService } from './learner.service.js';

@Injectable()
export class StudyService {
  constructor(
    private readonly stores: StoreService,
    private readonly content: ContentService,
    private readonly learner: LearnerService,
  ) {}

  async topic(topicId: string) {
    const topic = this.content.requireTopic(topicId);
    const store = this.stores.store;
    const progress = await store.getTaskProgress(topic.id);
    const topicProgress = await store.getTopicProgress(topic.id);
    const summary = summarizeTopic(topic, progress);

    let roadmapEntry = null;
    const profile = await store.getProfile();
    if (profile) {
      const view = await this.learner.roadmapView(store, (await this.learner.ensureRoadmap(store, profile)).roadmap);
      roadmapEntry = view.entries.find((e) => e.topicId === topic.id) ?? null;
    }
    const upcoming = nextTask(topic, progress);
    const ctx: RunContext = topicProgress;
    return {
      id: topic.id,
      title: topic.title,
      summary: topic.summary,
      level: topic.level,
      levelLabel: LEVEL_LABELS[topic.level],
      area: topic.area,
      areaLabel: AREA_LABELS[topic.area],
      tags: topic.tags,
      cheatsheet: topic.cheatsheet,
      cards: topicCards(topic),
      fastTrack: roadmapEntry?.fastTrack ?? false,
      estimatedHours: topic.estimatedHours,
      prerequisites: topic.prerequisites.map((id) => ({ id, title: this.content.topic(id)?.title ?? id })),
      theory: readTheory(topic),
      theoryReadAt: topicProgress.theoryReadAt,
      state: roadmapEntry?.state ?? (summary.done || topicProgress.completedAt ? 'done' : 'available'),
      blockedBy: roadmapEntry?.blockedBy ?? [],
      inRoadmap: Boolean(roadmapEntry),
      passThreshold: PASS_THRESHOLD,
      progress: { passed: summary.passed, total: summary.total, done: summary.done, requiredMissing: summary.requiredMissing.map((t) => t.order) },
      nextTaskId: upcoming?.id ?? null,
      replay: {
        run: topicProgress.run,
        completions: topicProgress.completions,
        bestPassed: Math.max(topicProgress.bestPassed, summary.passed),
        completedAt: topicProgress.completedAt,
        history: await store.runHistory(topic.id),
        variants: Math.max(...topic.tasks.map(variantCount)),
      },
      tasks: [...topic.tasks]
        .sort((a, b) => a.order - b.order)
        .map((t) => ({
          id: t.id,
          order: t.order,
          title: taskForRun(t, ctx).title,
          type: t.type,
          language: t.type === 'code' ? t.language : null,
          difficulty: t.difficulty,
          required: t.required,
          status: progress.get(t.id)?.status ?? 'pending',
          attempts: progress.get(t.id)?.attempts ?? 0,
        })),
    };
  }

  async markTheoryRead(topicId: string) {
    this.content.requireTopic(topicId);
    await this.stores.store.markTheoryRead(topicId);
  }

  /** Публічне представлення завдання: без правильних відповідей квізу. */
  async task(topicId: string, taskId: string) {
    const { topic, task: original } = this.content.requireTask(topicId, taskId);
    const store = this.stores.store;
    const ctx = await store.getTopicProgress(topic.id);
    const task = taskForRun(original, ctx);
    const progress = await store.getTaskProgress(topic.id);
    const sorted = [...topic.tasks].sort((a, b) => a.order - b.order);
    const index = sorted.findIndex((t) => t.id === task.id);
    const base = {
      topicId: topic.id,
      topicTitle: topic.title,
      id: task.id,
      order: task.order,
      total: topic.tasks.length,
      title: task.title,
      type: task.type,
      difficulty: task.difficulty,
      required: task.required,
      prompt: task.prompt,
      hint: task.hint ?? null,
      status: progress.get(task.id)?.status ?? 'pending',
      attempts: progress.get(task.id)?.attempts ?? 0,
      lastAnswer: progress.get(task.id)?.lastAnswer ?? null,
      prevTaskId: sorted[index - 1]?.id ?? null,
      nextTaskId: sorted[index + 1]?.id ?? null,
      run: ctx.run,
      variant: { index: variantIndex(original, ctx), count: variantCount(original) },
    };
    const p = progress.get(task.id);
    const solutionAvailable = p?.status === 'passed' || (p?.attempts ?? 0) >= SOLUTION_AFTER_ATTEMPTS;
    switch (task.type) {
      case 'quiz': {
        // Варіанти відповідей перемішуються для кожного проходження; клієнт бачить і надсилає індекси в показаному порядку.
        const perm = permutation(task.options.length, ctx.seed, task.id);
        const shown = (original: number) => perm.indexOf(original);
        const last = base.lastAnswer ? (JSON.parse(base.lastAnswer) as number[]).map(shown) : null;
        return { ...base, lastAnswer: last ? JSON.stringify(last) : null, options: perm.map((i) => task.options[i]!), multiple: isMultiple(task) };
      }
      case 'order':
        return { ...base, items: shuffledItems(task, ctx.seed) };
      case 'open':
        return { ...base, checklist: task.checklist };
      case 'code':
        return {
          ...base,
          language: task.language,
          code: (await store.getCode(topic.id, task.id)) ?? task.starter,
          starter: task.starter,
          tests: task.tests,
          setup: task.setup ?? null,
          timeoutMs: task.timeoutMs,
          solutionAvailable,
          solutionAfterAttempts: SOLUTION_AFTER_ATTEMPTS,
        };
    }
  }

  /** Еталонне рішення: після зарахування або кількох спроб (щоб спершу спробувати самому). */
  async solution(topicId: string, taskId: string, devTools = false) {
    const { topic, task } = this.content.requireTask(topicId, taskId);
    if (task.type !== 'code') throw new BadRequestException('Еталон є лише в код-завдань');
    const variant = taskForRun(task, await this.stores.store.getTopicProgress(topic.id));
    if (variant.type !== 'code') throw new BadRequestException('Еталон є лише в код-завдань');
    if (!devTools) {
      const p = (await this.stores.store.getTaskProgress(topic.id)).get(task.id);
      if (!(p?.status === 'passed' || (p?.attempts ?? 0) >= SOLUTION_AFTER_ATTEMPTS)) {
        throw new ForbiddenException(`Еталон відкриється після ${SOLUTION_AFTER_ATTEMPTS} спроб або після зарахування`);
      }
    }
    return { solution: variant.solution };
  }

  /** Усі код-завдання з еталонами — для автоматичної перевірки контенту в браузері (лише LEARN_DEV_TOOLS=1). */
  codeTasksForVerification() {
    return this.content.catalog.packs.flatMap((pack) =>
      pack.topics.flatMap((topic) =>
        topic.tasks
          .filter((t) => t.type === 'code')
          .flatMap((t) =>
            Array.from({ length: variantCount(t) }, (_, variant) => {
              const v = applyVariant(t, variant);
              if (v.type !== 'code') throw new Error('unreachable');
              return {
                topicId: topic.id,
                taskId: t.id,
                variant,
                title: v.title,
                language: v.language,
                starter: v.starter,
                solution: v.solution,
                tests: v.tests,
                setup: v.setup ?? null,
                timeoutMs: v.timeoutMs,
              };
            }),
          ),
      ),
    );
  }

  async saveCode(topicId: string, taskId: string, code: string) {
    const { topic, task } = this.content.requireTask(topicId, taskId);
    if (task.type !== 'code') throw new BadRequestException('Це не код-завдання');
    await this.stores.store.saveCode(topic.id, task.id, code);
  }

  async resetCode(topicId: string, taskId: string) {
    const { topic, task } = this.content.requireTask(topicId, taskId);
    if (task.type !== 'code') throw new BadRequestException('Це не код-завдання');
    await this.stores.store.deleteCode(topic.id, task.id);
    const variant = taskForRun(task, await this.stores.store.getTopicProgress(topic.id));
    return { code: variant.type === 'code' ? variant.starter : '' };
  }

  /** «Пройти заново»: нове проходження з іншими варіантами завдань і перемішаними відповідями. */
  async restart(topicId: string) {
    const topic = this.content.requireTopic(topicId);
    const row = await this.stores.tx((store: Store) => store.restartTopic(topic.id, newSeed()));
    return { run: row.run, bestPassed: row.bestPassed, completions: row.completions };
  }

  /** Перевіряє відповідь, записує спробу і повідомляє, чи тема щойно стала пройденою. */
  async attempt(topicId: string, taskId: string, body: AttemptBody) {
    const { topic, task: original } = this.content.requireTask(topicId, taskId);
    const ctx = await this.stores.store.getTopicProgress(topic.id);
    const task = taskForRun(original, ctx);
    const verdict = await this.evaluate(topic, task, body, ctx);

    const result = await this.stores.tx(async (store) => {
      const wasDone = summarizeTopic(topic, await store.getTaskProgress(topic.id)).done;
      if (task.type === 'code' && body.code !== undefined) await store.saveCode(topic.id, task.id, body.code);
      const progress = await store.recordAttempt(topic.id, task.id, verdict.passed, verdict.answer, verdict.details, ctx.run);
      const all = await store.getTaskProgress(topic.id);
      const summary = summarizeTopic(topic, all);
      await store.updateBest(topic.id, summary.passed);
      if (summary.done && !wasDone) await store.setTopicCompleted(topic.id);
      return { progress, summary, topicJustCompleted: summary.done && !wasDone, upcoming: nextTask(topic, all) };
    });

    let nextTopic = null;
    if (result.topicJustCompleted) {
      const roadmap = await this.learner.roadmap();
      if (roadmap?.next && roadmap.next.topicId !== topic.id) nextTopic = roadmap.next;
    }
    return {
      passed: verdict.passed,
      feedback: verdict.feedback,
      status: result.progress.status,
      attempts: result.progress.attempts,
      topic: { passed: result.summary.passed, total: result.summary.total, done: result.summary.done },
      topicJustCompleted: result.topicJustCompleted,
      nextTaskId: result.upcoming?.id ?? null,
      nextTopic,
    };
  }

  private async evaluate(topic: Topic, task: Task, body: AttemptBody, ctx: RunContext) {
    switch (task.type) {
      case 'quiz': {
        if (!body.selected?.length) throw new BadRequestException('Оберіть хоча б один варіант');
        const perm = permutation(task.options.length, ctx.seed, task.id);
        // Клієнт надсилає індекси в показаному порядку — переводимо їх в оригінальні.
        const r = checkQuiz(task, body.selected.map((i) => perm[i] ?? -1));
        return {
          passed: r.passed,
          answer: JSON.stringify(r.selected),
          details: undefined,
          feedback: r.passed
            ? { message: 'Правильно!', explanation: task.explanation ?? null }
            : { message: 'Не зовсім. Спробуйте ще раз.', hint: task.hint ?? null },
        };
      }
      case 'order': {
        if (!body.order?.length) throw new BadRequestException('Розставте елементи в порядку');
        const r = checkOrder(task, body.order, ctx.seed);
        return {
          passed: r.passed,
          answer: JSON.stringify(body.order),
          details: undefined,
          feedback: r.passed
            ? { message: 'Правильний порядок!', explanation: task.explanation ?? null }
            : { message: `На своєму місці ${r.correctPositions} з ${r.total}. Спробуйте ще раз.`, hint: task.hint ?? null },
        };
      }
      case 'open': {
        const r = checkOpen(task, body.confirmed ?? []);
        return {
          passed: r.passed,
          answer: JSON.stringify(body.confirmed ?? []),
          details: undefined,
          feedback: r.passed ? { message: 'Зараховано. Чудова робота!' } : { message: 'Ще не всі пункти виконано.', missing: r.missing },
        };
      }
      case 'code': {
        // Код виконується в браузерній пісочниці; сервер зберігає код і результат її тестів.
        if (body.code === undefined || !body.report) throw new BadRequestException('Надішліть код і звіт перевірки');
        const r = body.report;
        const failed = r.tests.filter((t) => !t.passed).length;
        return {
          passed: r.passed && !r.error && r.tests.length > 0 && failed === 0,
          answer: null,
          details: r.timedOut ? 'timeout' : `${r.tests.length - failed}/${r.tests.length}`,
          feedback: {
            message: r.passed
              ? `Усі тести пройдено (${r.tests.length}).`
              : r.timedOut
                ? `Перевищено ліміт часу (${task.timeoutMs} мс). Можливо, нескінченний цикл?`
                : r.error
                  ? 'Код не вдалося виконати.'
                  : `Не пройшло тестів: ${failed} з ${r.tests.length}.`,
          },
        };
      }
    }
  }
}
