/**
 * PGlite — справжній PostgreSQL, скомпільований у WebAssembly. Файли (wasm і дані) лежать
 * локально в /sandbox/ і передаються явно, бо збирач (esbuild) не розуміє new URL(..., import.meta.url).
 */
import { PGlite as RealPGlite, type PGliteOptions } from '@electric-sql/pglite';
import { assetUrl } from '../core/assets.js';

export * from '@electric-sql/pglite';

interface Assets {
  pgliteWasmModule: WebAssembly.Module;
  initdbWasmModule: WebAssembly.Module;
  fsBundle: Blob;
}

let assetsPromise: Promise<Assets> | null = null;

export function pgliteAssets(): Promise<Assets> {
  assetsPromise ??= (async () => {
    const [pgliteWasmModule, initdbWasmModule, fsBundle] = await Promise.all([
      WebAssembly.compileStreaming(fetch(assetUrl('pglite.wasm'))),
      WebAssembly.compileStreaming(fetch(assetUrl('initdb.wasm'))),
      fetch(assetUrl('pglite.data')).then((r) => r.blob()),
    ]);
    return { pgliteWasmModule, initdbWasmModule, fsBundle };
  })();
  return assetsPromise;
}

let preloaded: Assets | null = null;

/** Викликається пісочницею перед виконанням коду, щоб конструктор нижче працював синхронно. */
export async function ensurePgliteAssets(): Promise<void> {
  preloaded = await pgliteAssets();
}

/** Інстанси, створені під час поточного запуску тестів: після запуску їх повертаємо в пул або закриваємо. */
const createdThisRun = new Set<PGlite>();
/** Вільні бази для повторного використання: initdb у WebAssembly коштує ~1 с і ~150 МБ памʼяті на кожен інстанс. */
const idle: PGlite[] = [];
const MAX_IDLE = 2;
const pooled = new WeakSet<PGlite>();

/** Прибирає все, що створив попередній запуск: усі схеми користувача видаляються, public створюється заново. */
const RESET_SQL = `
DO $$ DECLARE s text; BEGIN
  FOR s IN SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', s);
  END LOOP;
END $$;
CREATE SCHEMA public;`;

/** PGlite з підставленими локальними файлами: `new PGlite()` і `PGlite.create()` працюють як у документації. */
export class PGlite extends RealPGlite {
  constructor(dataDirOrOptions?: string | PGliteOptions, options?: PGliteOptions) {
    if (!preloaded) throw new Error('PGlite ще не завантажений: зачекайте ініціалізацію пісочниці');
    if (typeof dataDirOrOptions === 'object' || dataDirOrOptions === undefined) {
      super({ ...preloaded, ...(dataDirOrOptions ?? {}) });
    } else {
      super(dataDirOrOptions, { ...preloaded, ...(options ?? {}) });
    }
    createdThisRun.add(this);
  }

  /**
   * Як у документації, але порожня база в памʼяті береться з пулу (очищена від попереднього запуску),
   * а не створюється з нуля: повторна перевірка задачі швидша і не роздуває памʼять.
   */
  static override async create(dataDirOrOptions?: string | PGliteOptions, options?: PGliteOptions): Promise<PGlite> {
    await ensurePgliteAssets();
    const plain = dataDirOrOptions === undefined && options === undefined;
    while (plain && idle.length) {
      const db = idle.pop()!;
      if (db.closed) continue;
      try {
        await db.exec(RESET_SQL);
        createdThisRun.add(db);
        return db;
      } catch {
        void db.close().catch(() => {});
      }
    }
    const db = new PGlite(dataDirOrOptions, options);
    await db.waitReady;
    if (plain) pooled.add(db);
    return db as PGlite;
  }
}

/** Викликається пісочницею після кожного запуску тестів. */
export async function releaseRunInstances(): Promise<void> {
  const list = [...createdThisRun];
  createdThisRun.clear();
  for (const db of list) {
    if (db.closed) continue;
    if (pooled.has(db) && idle.length < MAX_IDLE) idle.push(db);
    else await db.close().catch(() => {});
  }
}
