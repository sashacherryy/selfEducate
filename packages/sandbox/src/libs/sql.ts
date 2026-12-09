/**
 * 'learn:sql' — помічники для SQL-завдань. База — справжній PostgreSQL (PGlite) у браузері.
 * Один екземпляр на пісочницю; перед кожною перевіркою схема скидається і виконується setup.
 */
import { PGlite } from './pglite.js';

let shared: PGlite | null = null;
let state = { setup: '', solution: '' };

export function configureSql(next: { setup?: string; solution: string }): void {
  state = { setup: next.setup ?? '', solution: next.solution };
}

export async function freshDb(setup: string = state.setup): Promise<PGlite> {
  shared ??= await PGlite.create();
  const schemas = await shared.query<{ nspname: string }>(
    `SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'`,
  );
  const drops = schemas.rows.map((s) => `DROP SCHEMA IF EXISTS "${s.nspname}" CASCADE;`).join('\n');
  await shared.exec(`${drops}\nCREATE SCHEMA public;\nSET search_path TO public;`);
  if (setup.trim()) await shared.exec(setup);
  return shared;
}

export function getDb(): PGlite {
  if (!shared) throw new Error('База ще не створена: викличте freshDb()');
  return shared;
}

/** Текст рішення користувача (SQL). */
export function source(): string {
  return state.solution;
}

export class SqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlError';
  }
}

function wrap(error: unknown): never {
  const e = error as { message?: string; detail?: string; hint?: string; position?: string };
  const parts = [`Помилка PostgreSQL: ${e.message ?? String(error)}`];
  if (e.detail) parts.push(`Деталі: ${e.detail}`);
  if (e.hint) parts.push(`Підказка: ${e.hint}`);
  throw new SqlError(parts.join('\n'));
}

/** Виконує SQL (за замовчуванням — рішення користувача) і повертає рядки останнього запиту. */
export async function run<T = Record<string, unknown>>(sql: string = state.solution): Promise<T[]> {
  if (!sql.trim()) throw new SqlError('Рішення порожнє: напишіть SQL-запит');
  try {
    const results = await getDb().exec(sql);
    const last = [...results].reverse().find((r) => r.fields.length > 0) ?? results.at(-1);
    return (last?.rows ?? []) as T[];
  } catch (error) {
    wrap(error);
  }
}

/** Виконує всі інструкції; повертає результати кожної. */
export async function exec(sql: string = state.solution) {
  try {
    return await getDb().exec(sql);
  } catch (error) {
    wrap(error);
  }
}

/** Параметризований запит (для перевірок стану бази в тестах). */
export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    return (await getDb().query<T>(sql, params)).rows;
  } catch (error) {
    wrap(error);
  }
}

/** План виконання запиту (EXPLAIN) одним рядком тексту. */
export async function explain(sql: string = state.solution, analyze = false): Promise<string> {
  const rows = await query<{ 'QUERY PLAN': string }>(`EXPLAIN ${analyze ? '(ANALYZE, COSTS OFF, TIMING OFF) ' : '(COSTS OFF) '}${sql.trim().replace(/;\s*$/, '')}`);
  return rows.map((r) => r['QUERY PLAN']).join('\n');
}

/** Назви колонок результату останнього запиту рішення. */
export async function columns(sql: string = state.solution): Promise<string[]> {
  const results = await exec(sql);
  const last = [...results].reverse().find((r) => r.fields.length > 0);
  return last ? last.fields.map((f) => f.name) : [];
}
