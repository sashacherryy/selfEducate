import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { levelIndex } from '../domain/levels.js';
import { applyVariant, replaceAll } from '../variants.js';
import { MIN_CARDS_PER_TOPIC, PROJECT_SECTION, TASKS_PER_TOPIC, type Pack, type Topic } from './schema.js';

export interface ContentIssue {
  /** Де саме проблема: pack/topic/task. */
  where: string;
  message: string;
}

/** Перевірки однієї теми, які не виражаються схемою: рівно 10 завдань, порядок, складність, файли. */
export function validateTopic(topic: Topic): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const where = `${topic.packId}/${topic.id}`;
  const add = (message: string, task?: string) =>
    issues.push({ where: task ? `${where}#${task}` : where, message });

  if (topic.tasks.length !== TASKS_PER_TOPIC) {
    add(`має бути рівно ${TASKS_PER_TOPIC} завдань, знайдено ${topic.tasks.length}`);
  }

  const orders = topic.tasks.map((t) => t.order).sort((a, b) => a - b);
  const expected = Array.from({ length: topic.tasks.length }, (_, i) => i + 1);
  if (orders.join(',') !== expected.join(',')) {
    add(`поле order має утворювати послідовність 1..${topic.tasks.length} без пропусків і повторів (зараз: ${orders.join(', ')})`);
  }

  const seen = new Set<string>();
  for (const task of topic.tasks) {
    if (seen.has(task.id)) add(`повторюється id завдання "${task.id}"`, task.id);
    seen.add(task.id);
  }

  const sorted = [...topic.tasks].sort((a, b) => a.order - b.order);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.difficulty < prev.difficulty) {
      add(`складність не може спадати: завдання ${cur.order} (${cur.difficulty}) легше за ${prev.order} (${prev.difficulty})`, cur.id);
    }
  }
  const distinct = new Set(topic.tasks.map((t) => t.difficulty));
  if (topic.tasks.length === TASKS_PER_TOPIC && distinct.size < 3) {
    add('завдання мають бути різної складності: потрібно щонайменше 3 різні рівні difficulty');
  }

  const theoryPath = join(topic.dir, topic.theory);
  if (!isFile(theoryPath)) add(`файл теорії не знайдено: ${topic.theory}`);
  else if (!readFileSync(theoryPath, 'utf8').includes(PROJECT_SECTION)) {
    add(`у теорії немає розділу «${PROJECT_SECTION.replace('## ', '')}» — він обовʼязковий у кожній темі`);
  }
  if (topic.cards.length < MIN_CARDS_PER_TOPIC) add(`потрібно щонайменше ${MIN_CARDS_PER_TOPIC} карток для повторення, знайдено ${topic.cards.length}`);
  const questions = new Set<string>();
  for (const card of topic.cards) {
    if (questions.has(card.q)) add(`картка повторюється: «${card.q}»`);
    questions.add(card.q);
  }

  // Завдання теми мають бути різними: без повторів назв і умов.
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const titles = new Map<string, string>();
  const prompts = new Map<string, string>();
  for (const task of topic.tasks) {
    const t = norm(task.title);
    const p = norm(task.prompt);
    if (titles.has(t)) add(`назва повторює завдання "${titles.get(t)}"`, task.id);
    if (prompts.has(p)) add(`умова повторює завдання "${prompts.get(p)}"`, task.id);
    titles.set(t, task.id);
    prompts.set(p, task.id);
  }

  for (const task of topic.tasks) {
    const { variants, ...rest } = task;
    const text = JSON.stringify(rest);
    for (const [i, map] of (variants ?? []).entries()) {
      const unused = Object.keys(map).filter((k) => replaceAll(text, { [k]: map[k]! }) === text);
      if (unused.length) add(`варіант ${i + 1}: заміни не знайдено в тексті завдання: ${unused.join(', ')}`, task.id);
      if (Object.entries(map).some(([k, v]) => k === v)) add(`варіант ${i + 1}: заміна на те саме значення`, task.id);
      const v = applyVariant(task, i + 1);
      if (v.type === 'code' && v.starter.trim() === v.solution.trim()) add(`варіант ${i + 1}: стартовий код збігається з еталоном`, task.id);
    }
    if (task.type === 'quiz') {
      const bad = task.answer.filter((i) => i >= task.options.length);
      if (bad.length) add(`індекси відповіді поза межами варіантів: ${bad.join(', ')}`, task.id);
      if (new Set(task.answer).size !== task.answer.length) add('індекси відповіді повторюються', task.id);
    }
    if (task.type === 'order' && new Set(task.items).size !== task.items.length) add('елементи для впорядкування повторюються', task.id);
    if (task.type === 'code') {
      if (task.starter.trim() === task.solution.trim()) add('стартовий код збігається з еталоном', task.id);
      if (!/\b(test|it)(\.\w+)?\s*\(/.test(task.tests)) add('у тестах немає жодного test(...)', task.id);
      if (task.language === 'sql' && task.setup === undefined && !/CREATE\s/i.test(task.tests)) {
        add('SQL-завдання без setup: додайте схему і дані', task.id);
      }
      if (task.language === 'css' && !task.setup?.trim()) add('CSS-завдання без setup: додайте HTML-розмітку, до якої застосовуються стилі', task.id);
      if (task.setup !== undefined && !['sql', 'css', 'dom'].includes(task.language)) add(`setup не використовується для мови ${task.language}`, task.id);
    }
  }
  return issues;
}

/** Перевірки на рівні пакета: унікальність тем, пререквізити, цикли. */
export function validatePack(pack: Pack): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const byId = new Map<string, Topic>();
  for (const topic of pack.topics) {
    if (byId.has(topic.id)) issues.push({ where: `${pack.id}/${topic.id}`, message: 'тема з таким id уже існує' });
    byId.set(topic.id, topic);
  }

  for (const topic of pack.topics) {
    for (const pre of topic.prerequisites) {
      const dep = byId.get(pre);
      if (!dep) {
        issues.push({ where: `${pack.id}/${topic.id}`, message: `невідомий пререквізит "${pre}"` });
      } else if (levelIndex(dep.level) > levelIndex(topic.level)) {
        issues.push({
          where: `${pack.id}/${topic.id}`,
          message: `пререквізит "${pre}" (${dep.level}) складніший за саму тему (${topic.level})`,
        });
      }
    }
    issues.push(...validateTopic(topic));
  }

  const tags = new Set(pack.technologies.map((t) => t.tag));
  for (const topic of pack.topics) {
    for (const tag of topic.tags) {
      if (!tags.has(tag)) issues.push({ where: `${pack.id}/${topic.id}`, message: `тег "${tag}" не оголошено в technologies пакета` });
    }
  }
  for (const d of pack.diagnostics) {
    if (d.answer >= d.options.length) issues.push({ where: `${pack.id}#${d.id}`, message: 'індекс відповіді діагностичного питання поза межами' });
  }

  const cycle = findCycle(pack.topics);
  if (cycle) issues.push({ where: pack.id, message: `циклічні пререквізити: ${cycle.join(' → ')}` });
  return issues;
}

function findCycle(topics: Topic[]): string[] | null {
  const graph = new Map(topics.map((t) => [t.id, t.prerequisites]));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (node: string): string[] | null => {
    if (state.get(node) === 'done') return null;
    if (state.get(node) === 'visiting') return [...stack.slice(stack.indexOf(node)), node];
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (!graph.has(next)) continue;
      const found = visit(next);
      if (found) return found;
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };

  for (const id of graph.keys()) {
    const found = visit(id);
    if (found) return found;
  }
  return null;
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

