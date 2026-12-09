import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { ZodError } from 'zod';
import { PackSchema, TopicSchema, type Catalog, type Pack, type Topic } from './schema.js';
import { validatePack, type ContentIssue } from './validator.js';

export interface LoadResult {
  catalog: Catalog;
  issues: ContentIssue[];
}

export class ContentError extends Error {
  readonly issues: ContentIssue[];
  constructor(issues: ContentIssue[]) {
    super(`Навчальний контент містить помилки (${issues.length}):\n${formatIssues(issues)}`);
    this.name = 'ContentError';
    this.issues = issues;
  }
}

export function formatIssues(issues: ContentIssue[]): string {
  return issues.map((i) => `  • ${i.where}: ${i.message}`).join('\n');
}

/**
 * Читає всі пакети з `root` (кожна тека з pack.yaml) і їхні теми з `topics/<id>/topic.yaml`.
 * Не кидає винятків на помилки контенту — повертає їх списком, щоб `doctor` і `validate-content`
 * могли показати все одразу.
 */
export function loadCatalog(root: string): LoadResult {
  const issues: ContentIssue[] = [];
  const packs: Pack[] = [];

  if (!existsSync(root)) {
    return { catalog: { packs, hash: '' }, issues: [{ where: root, message: 'тека з контентом не існує' }] };
  }

  for (const entry of readdirSync(root).sort()) {
    const packDir = join(root, entry);
    const packFile = join(packDir, 'pack.yaml');
    if (!statSync(packDir).isDirectory() || !existsSync(packFile)) continue;

    const packRaw = readYaml(packFile, entry, issues);
    if (packRaw === undefined) continue;
    const parsedPack = PackSchema.safeParse(packRaw);
    if (!parsedPack.success) {
      issues.push(...zodIssues(entry, parsedPack.error));
      continue;
    }

    const pack: Pack = { ...parsedPack.data, dir: packDir, topics: [] };
    const topicsDir = join(packDir, 'topics');
    if (existsSync(topicsDir)) {
      for (const topicEntry of readdirSync(topicsDir).sort()) {
        const topicDir = join(topicsDir, topicEntry);
        const topicFile = join(topicDir, 'topic.yaml');
        if (!statSync(topicDir).isDirectory() || !existsSync(topicFile)) continue;
        const where = `${pack.id}/${topicEntry}`;
        const raw = readYaml(topicFile, where, issues);
        if (raw === undefined) continue;
        const parsed = TopicSchema.safeParse(raw);
        if (!parsed.success) {
          issues.push(...zodIssues(where, parsed.error));
          continue;
        }
        if (parsed.data.id !== topicEntry) {
          issues.push({ where, message: `id теми "${parsed.data.id}" не збігається з назвою теки` });
        }
        const topic: Topic = { ...parsed.data, dir: topicDir, packId: pack.id };
        pack.topics.push(topic);
      }
    }
    issues.push(...validatePack(pack));
    packs.push(pack);
  }

  if (packs.length === 0) issues.push({ where: root, message: 'не знайдено жодного пакета (pack.yaml)' });
  return { catalog: { packs, hash: hashDir(root) }, issues };
}

/** Те саме, що loadCatalog, але кидає ContentError, якщо є хоч одна проблема. */
export function loadCatalogStrict(root: string): Catalog {
  const { catalog, issues } = loadCatalog(root);
  if (issues.length) throw new ContentError(issues);
  return catalog;
}

/** Індекс тем за id для кожного каталогу: пошук за O(1) замість перебору всіх пакетів. */
const topicIndex = new WeakMap<Catalog, Map<string, Topic>>();

export function findTopic(catalog: Catalog, topicId: string): Topic | undefined {
  let index = topicIndex.get(catalog);
  if (!index) {
    index = new Map(catalog.packs.flatMap((p) => p.topics.map((t) => [t.id, t] as const)));
    topicIndex.set(catalog, index);
  }
  return index.get(topicId);
}

export function findPack(catalog: Catalog, packId: string): Pack | undefined {
  return catalog.packs.find((p) => p.id === packId);
}

/** Теорія читається з диска один раз і далі віддається з памʼяті (контент змінюється лише між перезапусками). */
const theoryCache = new WeakMap<Topic, string>();

export function readTheory(topic: Topic): string {
  let text = theoryCache.get(topic);
  if (text === undefined) {
    text = readFileSync(join(topic.dir, topic.theory), 'utf8');
    theoryCache.set(topic, text);
  }
  return text;
}

function readYaml(file: string, where: string, issues: ContentIssue[]): unknown {
  try {
    return parseYaml(readFileSync(file, 'utf8'));
  } catch (error) {
    issues.push({ where, message: `некоректний YAML: ${(error as Error).message.split('\n')[0]}` });
    return undefined;
  }
}

function zodIssues(where: string, error: ZodError): ContentIssue[] {
  return error.issues.map((issue) => ({
    where: issue.path.length ? `${where} [${issue.path.join('.')}]` : where,
    message: issue.message,
  }));
}

function hashDir(root: string): string {
  const hash = createHash('sha256');
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        hash.update(relative(root, full));
        hash.update(readFileSync(full));
      }
    }
  };
  walk(root);
  return hash.digest('hex').slice(0, 16);
}
