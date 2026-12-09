import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderItemId } from '../../src/core/checkers/order.js';
import { loadCatalogStrict } from '../../src/core/content/loader.js';
import type { Task } from '../../src/core/content/schema.js';
import { CONTENT_DIR, createTestApp } from '../helpers.js';

let app: INestApplication;
let close: () => Promise<void>;
const api = () => request(app.getHttpServer());

const ANSWERS = {
  packId: 'fullstack',
  goal: 'refresh',
  technologies: ['javascript', 'react'],
  areaLevels: { fundamentals: 'middle', frontend: 'junior' },
  currentLevel: 'intern',
  targetLevel: 'intern',
  pace: 'sprint',
  weeklyHours: 5,
  formats: ['practice', 'visual', 'cards'],
  diagnostic: null,
};

// Правильні відповіді читаємо з контенту напряму (API їх не віддає).
const tasks = new Map<string, Task>();
for (const topic of loadCatalogStrict(CONTENT_DIR).packs.flatMap((p) => p.topics)) {
  for (const task of topic.tasks) tasks.set(`${topic.id}/${task.id}`, task);
}

/** Тіло правильної відповіді: для коду — звіт пісочниці, у якому всі тести пройшли. */
function correctBody(topicId: string, taskId: string): Record<string, unknown> {
  const task = tasks.get(`${topicId}/${taskId}`)!;
  switch (task.type) {
    case 'quiz':
      return { selected: task.answer };
    case 'order':
      return { order: task.items.map((t) => orderItemId(task, t)) };
    case 'open':
      return { confirmed: task.checklist.map((_, i) => i) };
    case 'code':
      return { code: task.solution, report: { passed: true, tests: [{ name: 'ok', passed: true }], durationMs: 5, logs: [] } };
  }
}

/** Зараховує перші n завдань теми через справжні запити до API. */
async function passTasks(topicId: string, n = 10) {
  const topic = (await api().get(`/api/topics/${topicId}`).expect(200)).body;
  for (const t of topic.tasks.slice(0, n)) {
    const res = await api().post(`/api/topics/${topicId}/tasks/${t.id}/attempts`).send(correctBody(topicId, t.id)).expect(200);
    expect(res.body.passed, `${topicId}/${t.id}`).toBe(true);
  }
}

beforeAll(async () => {
  delete process.env.LEARN_DEV_TOOLS;
  ({ app, close } = await createTestApp());
});
afterAll(async () => close?.());

describe('API з реальним Postgres', () => {
  it('health і doctor', async () => {
    expect((await api().get('/api/health').expect(200)).body).toEqual({ ok: true });
    const checks = (await api().get('/api/doctor').expect(200)).body as { name: string; status: string }[];
    expect(checks.find((c) => c.name === 'PostgreSQL')?.status).toBe('ok');
    expect(checks.find((c) => c.name === 'Міграції')?.status).toBe('ok');
    expect(checks.find((c) => c.name === 'Контент')?.status).toBe('ok');
  });

  it('новий користувач: профілю немає; опитування віддає технології, області й діагностику без відповідей', async () => {
    const state = (await api().get('/api/state').expect(200)).body;
    expect(state.profile).toBeNull();
    expect(state.roadmap).toBeNull();
    const survey = (await api().get('/api/survey').expect(200)).body;
    const pack = survey.packs.find((p: { id: string }) => p.id === 'fullstack');
    expect(pack.topics).toBeGreaterThanOrEqual(25);
    expect(pack.technologies.map((t: { tag: string }) => t.tag)).toEqual(
      expect.arrayContaining(['nextjs', 'nestjs', 'drizzle', 'redux', 'zustand', 'postgresql', 'docker', 'ddd']),
    );
    expect(pack.diagnostics.length).toBeGreaterThan(0);
    expect(pack.diagnostics[0]).not.toHaveProperty('answer');
    expect(survey.levels.map((l: { id: string }) => l.id)).toEqual(['intern', 'junior', 'middle', 'senior']);
    expect(survey.areas).toHaveLength(6);
  });

  it('чернетка опитування зберігається по кроках і очищується від недійсних відповідей', async () => {
    const partial = { packId: 'fullstack', goal: 'refresh', technologies: ['javascript', 'ghost'] };
    const saved = await api().put('/api/survey/draft').send({ purpose: 'onboarding', answers: partial }).expect(200);
    expect(saved.body.answers).toEqual({ packId: 'fullstack', goal: 'refresh', technologies: ['javascript'] });
    const state = (await api().get('/api/state').expect(200)).body;
    expect(state.draft.answers).toEqual(saved.body.answers);
    await api().delete('/api/survey/draft').expect(204);
    expect((await api().get('/api/state').expect(200)).body.draft).toBeNull();
  });

  it('відхиляє некоректні відповіді опитування', async () => {
    await api().post('/api/survey/complete').send({ answers: { ...ANSWERS, targetLevel: 'guru' } }).expect(400);
    await api().post('/api/survey/complete').send({ answers: { ...ANSWERS, currentLevel: 'senior', targetLevel: 'intern' } }).expect(400);
    await api().post('/api/survey/complete').send({ answers: { ...ANSWERS, packId: 'nope' } }).expect(400);
    await api().post('/api/survey/complete').send({ answers: { ...ANSWERS, technologies: [] } }).expect(400);
  });

  it('завершення опитування створює профіль і роудмапу з годинами й областями', async () => {
    await api().put('/api/survey/draft').send({ purpose: 'onboarding', answers: { packId: 'fullstack' } }).expect(200);
    const state = (await api().post('/api/survey/complete').send({ answers: ANSWERS }).expect(201)).body;
    expect(state.profile).toMatchObject(ANSWERS);
    expect(state.draft).toBeNull();
    const entries = state.roadmap.entries as { topicId: string; state: string; area: string; fastTrack: boolean; hours: number }[];
    expect(entries.map((e) => e.topicId)).toEqual(['js-essentials', 'react-basics']);
    expect(entries.map((e) => e.state)).toEqual(['available', 'locked']);
    // основи — швидке повторення (рівень middle), frontend — повністю; темп sprint = ×0.6
    expect(entries.map((e) => e.fastTrack)).toEqual([true, true]);
    expect(entries[0]!.hours).toBe(0.9);
    expect(state.roadmap.next).toMatchObject({ topicId: 'js-essentials', taskId: 'const-let' });
    expect(state.roadmap.weeklyHours).toBe(5);
    expect(state.roadmap.areas.map((a: { area: string }) => a.area)).toEqual(expect.arrayContaining(['fundamentals', 'frontend']));
    await api().post('/api/survey/complete').send({ answers: ANSWERS }).expect(409);
  });

  it('тема і завдання: теорія з розділом про проєкт, шпаргалка, 10 завдань без правильних відповідей', async () => {
    const topic = (await api().get('/api/topics/js-essentials').expect(200)).body;
    expect(topic.tasks).toHaveLength(10);
    expect(topic.theory).toContain('## Як застосувати в проєкті');
    const quiz = (await api().get('/api/topics/js-essentials/tasks/const-let').expect(200)).body;
    expect(quiz.options.length).toBeGreaterThanOrEqual(2);
    expect(quiz).not.toHaveProperty('answer');
    const order = (await api().get('/api/topics/js-essentials/tasks/event-loop-order').expect(200)).body;
    expect(order.items.length).toBeGreaterThanOrEqual(3);
    expect(order).not.toHaveProperty('answer');
    await api().get('/api/topics/nope').expect(404);
    await api().get('/api/topics/js-essentials/tasks/nope').expect(404);
  });

  it('спроби: невдала, потім правильна; зарахування не скасовується', async () => {
    const path = '/api/topics/js-essentials/tasks/const-let/attempts';
    const right = correctBody('js-essentials', 'const-let').selected as number[];
    const wrongIndex = [0, 1, 2, 3].find((i) => !right.includes(i))!;
    const wrong = await api().post(path).send({ selected: [wrongIndex] }).expect(200);
    expect(wrong.body).toMatchObject({ passed: false, status: 'failed', attempts: 1 });
    const ok = await api().post(path).send({ selected: right }).expect(200);
    expect(ok.body).toMatchObject({ passed: true, status: 'passed', attempts: 2, nextTaskId: 'event-loop-order' });
    const again = await api().post(path).send({ selected: [wrongIndex] }).expect(200);
    expect(again.body.status).toBe('passed');
    await api().post(path).send({}).expect(400);
  });

  it('код-завдання: чернетка зберігається, звіт пісочниці визначає результат, еталон відкривається після зарахування', async () => {
    const path = '/api/topics/js-essentials/tasks/make-counter';
    const task = (await api().get(path).expect(200)).body;
    expect(task.language).toBe('js');
    expect(task.tests).toContain('./solution');
    expect(task.solutionAvailable).toBe(false);
    expect(task).not.toHaveProperty('solution');
    await api().get(`${path}/solution`).expect(403);

    await api().put(`${path}/code`).send({ code: '// чернетка' }).expect(204);
    expect((await api().get(path).expect(200)).body.code).toBe('// чернетка');

    await api().post(`${path}/attempts`).send({ code: task.starter }).expect(400);
    const fail = await api()
      .post(`${path}/attempts`)
      .send({ code: task.starter, report: { passed: false, tests: [{ name: 'a', passed: true }, { name: 'b', passed: false, error: 'x' }] } })
      .expect(200);
    expect(fail.body).toMatchObject({ passed: false, status: 'failed' });
    expect(fail.body.feedback.message).toContain('1 з 2');

    // звіт «passed» без жодного тесту не зараховується
    const empty = await api().post(`${path}/attempts`).send({ code: 'x', report: { passed: true, tests: [] } }).expect(200);
    expect(empty.body.passed).toBe(false);

    const timeout = await api().post(`${path}/attempts`).send({ code: 'while(true){}', report: { passed: false, tests: [], timedOut: true } }).expect(200);
    expect(timeout.body.feedback.message).toContain('ліміт часу');

    const ok = await api().post(`${path}/attempts`).send(correctBody('js-essentials', 'make-counter')).expect(200);
    expect(ok.body.passed).toBe(true);
    expect((await api().get(path).expect(200)).body.solutionAvailable).toBe(true);
    expect((await api().get(`${path}/solution`).expect(200)).body.solution).toContain('export');

    const reset = await api().delete(`${path}/code`).expect(200);
    expect(reset.body.code).toBe(task.starter);
  });

  it('сторінка перевірки контенту недоступна без LEARN_DEV_TOOLS', async () => {
    await api().get('/api/dev/code-tasks').expect(404);
  });

  it('закладка зберігається і повертається в стані', async () => {
    await api().put('/api/session').send({ topicId: 'js-essentials', taskId: 'event-loop-order' }).expect(204);
    const state = (await api().get('/api/state').expect(200)).body;
    expect(state.bookmark).toMatchObject({ topicId: 'js-essentials', taskId: 'event-loop-order', taskOrder: 2 });
    await api().put('/api/session').send({ topicId: 'ghost', taskId: null }).expect(404);
  });

  it('тема зараховується при 7/10 з обовʼязковими і відкриває наступну', async () => {
    await passTasks('js-essentials', 7);
    const topic = (await api().get('/api/topics/js-essentials').expect(200)).body;
    expect(topic.progress).toMatchObject({ passed: 7, done: true });
    const roadmap = (await api().get('/api/roadmap').expect(200)).body;
    expect(roadmap.entries.map((e: { state: string }) => e.state)).toEqual(['done', 'available']);
    expect(roadmap.next.topicId).toBe('react-basics');
  }, 60_000);

  it('картки: зʼявляються після початку теми, оцінка переносить картку на потім', async () => {
    const due = (await api().get('/api/review').expect(200)).body;
    expect(due.cards.length).toBeGreaterThanOrEqual(5);
    expect(due.cards.every((c: { topicId: string }) => c.topicId === 'js-essentials')).toBe(true);
    expect(due.counts.fresh).toBe(due.cards.length);
    const card = due.cards[0];
    const graded = (await api().post(`/api/review/${card.id}`).send({ grade: 'good' }).expect(200)).body;
    expect(graded.box).toBe(1);
    expect(new Date(graded.dueAt).getTime()).toBeGreaterThan(Date.now());
    const after = (await api().get('/api/review').expect(200)).body;
    expect(after.cards.map((c: { id: string }) => c.id)).not.toContain(card.id);
    expect(after.boxes[1]).toBe(1);
    await api().post(`/api/review/${card.id}`).send({ grade: 'super' }).expect(400);
    await api().post('/api/review/js-essentials:nope').send({ grade: 'good' }).expect(400);
  });

  it('«Пройти заново»: нове проходження з іншим варіантом, тема лишається пройденою, найкращий результат зберігається', async () => {
    const before = (await api().get('/api/topics/js-essentials').expect(200)).body;
    expect(before.replay).toMatchObject({ run: 1, completions: 1 });
    const best = before.progress.passed;
    const counterBefore = (await api().get('/api/topics/js-essentials/tasks/make-counter').expect(200)).body;
    expect(counterBefore.variant).toEqual({ index: 0, count: 3 });

    const restarted = (await api().post('/api/topics/js-essentials/restart').expect(200)).body;
    expect(restarted).toMatchObject({ run: 2, completions: 1, bestPassed: best });

    const topic = (await api().get('/api/topics/js-essentials').expect(200)).body;
    expect(topic.progress.passed).toBe(0);
    expect(topic.replay).toMatchObject({ run: 2, bestPassed: best, completions: 1 });
    expect(topic.replay.history.map((h: { run: number }) => h.run)).toEqual([1]);
    const roadmap = (await api().get('/api/roadmap').expect(200)).body;
    expect(roadmap.entries[0]).toMatchObject({ topicId: 'js-essentials', state: 'done' });

    // Код-завдання — у другому варіанті: інша назва функції, стартовий код з цього варіанта.
    const counter = (await api().get('/api/topics/js-essentials/tasks/make-counter').expect(200)).body;
    expect(counter.variant).toEqual({ index: 1, count: 3 });
    expect(counter.prompt).toContain('createTally');
    expect(counter.code).toContain('createTally');
    expect(counter.attempts).toBe(0);

    // Квіз: варіанти перемішано; відповідь у показаному порядку зараховується.
    const quizTask = tasks.get('js-essentials/const-let')!;
    if (quizTask.type !== 'quiz') throw new Error('quiz expected');
    const quiz = (await api().get('/api/topics/js-essentials/tasks/const-let').expect(200)).body;
    expect([...quiz.options].sort()).toEqual([...quizTask.options].sort());
    const shown = quizTask.answer.map((i) => quiz.options.indexOf(quizTask.options[i]!));
    const res = await api().post('/api/topics/js-essentials/tasks/const-let/attempts').send({ selected: shown }).expect(200);
    expect(res.body.passed).toBe(true);
    const afterQuiz = (await api().get('/api/topics/js-essentials/tasks/const-let').expect(200)).body;
    expect(JSON.parse(afterQuiz.lastAnswer)).toEqual(shown);

    const history = (await api().get('/api/topics/js-essentials').expect(200)).body.replay.history;
    expect(history.map((h: { run: number }) => h.run)).toEqual([1, 2]);
    await api().post('/api/topics/ghost/restart').expect(404);
  });

  it('зміна цілі зберігає пройдені теми і додає нові', async () => {
    const report = (await api()
      .post('/api/goal')
      .send({ answers: { ...ANSWERS, currentLevel: 'junior', targetLevel: 'junior', technologies: ['javascript', 'react', 'typescript'] } })
      .expect(201)).body;
    expect(report.keptDone).toEqual(['js-essentials']);
    expect(report.newTopics).toEqual(expect.arrayContaining(['ts-basics', 'react-hooks']));
    const roadmap = (await api().get('/api/roadmap').expect(200)).body;
    const entries = roadmap.entries as { topicId: string; optional: boolean; state: string }[];
    expect(entries[0]).toMatchObject({ topicId: 'js-essentials', optional: true, state: 'done' });
    expect(entries.find((e) => e.topicId === 'react-hooks')).toMatchObject({ optional: false });
  });

  it('експорт і імпорт переносять прогрес; некоректний файл відхиляється', async () => {
    const exported = (await api().get('/api/export').expect(200)).body;
    expect(exported.taskProgress.length).toBeGreaterThanOrEqual(1);
    expect(exported.topicProgress.find((t: { topicId: string }) => t.topicId === 'js-essentials')).toMatchObject({ run: 2, completions: 1 });
    await api().post('/api/import').send({ format: 'learn-export', version: 2 }).expect(400);

    await api().post('/api/reset').send({}).expect(400);
    await api().post('/api/reset').send({ confirm: true }).expect(204);
    expect((await api().get('/api/state').expect(200)).body.profile).toBeNull();

    const imported = (await api().post('/api/import').send(exported).expect(200)).body;
    expect(imported.imported).toBe(exported.taskProgress.length);
    const state = (await api().get('/api/state').expect(200)).body;
    expect(state.profile.targetLevel).toBe('junior');
    expect(state.roadmap.entries[0].state).toBe('done');
    expect((await api().get('/api/topics/js-essentials').expect(200)).body.replay.run).toBe(2);
  });
});
