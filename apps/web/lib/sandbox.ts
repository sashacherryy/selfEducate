'use client';

/**
 * Клієнт пісочниці для сторінок: запускає завдання у Web Worker (без DOM) або в ізольованому
 * iframe (React/DOM). Жорсткий тайм-аут: воркер «вбивається», iframe перестворюється.
 */
import {
  DEFAULT_VIEWPORT,
  runtimeFor,
  type HostMessage,
  type Language,
  type PreviewJob,
  type RunJob,
  type RunReport,
  type Runtime,
  type SandboxMessage,
} from '@learn/sandbox/protocol';

export type { Language, RunReport, Runtime };

/** Скільки чекати завантаження бібліотек (TypeScript, PGlite) до старту виконання. */
const LOAD_TIMEOUT_MS = 90_000;
/** Через скільки хвилин бездіяльності пісочниця вивантажується: компілятор і бази звільняють памʼять. */
const IDLE_DISPOSE_MS = 3 * 60_000;
const GRACE_MS = 2_000;

interface Transport {
  post(msg: HostMessage): void;
  onMessage(cb: (msg: SandboxMessage) => void): () => void;
  ready: Promise<void>;
  destroy(): void;
}

function workerTransport(): Transport {
  const worker = new Worker('/sandbox/worker.js', { type: 'module', name: 'learn-sandbox' });
  const listeners = new Set<(msg: SandboxMessage) => void>();
  let resolveReady!: () => void;
  const ready = new Promise<void>((r) => (resolveReady = r));
  worker.addEventListener('message', (e: MessageEvent<SandboxMessage>) => {
    if (e.data.type === 'ready') resolveReady();
    for (const l of listeners) l(e.data);
  });
  return {
    post: (msg) => worker.postMessage(msg),
    onMessage: (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    ready,
    destroy: () => worker.terminate(),
  };
}

function frameSrcDoc(): string {
  const src = `${window.location.origin}/sandbox/frame.js`;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><style id="sandbox-base">
    :root{color-scheme:light}
    body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;margin:16px;color:#1f2430}
    button{font:inherit;padding:4px 12px;border-radius:8px;border:1px solid #c9cdd6;background:#fff;cursor:pointer}
    button:hover{background:#f2f4f8} input,select{font:inherit;padding:4px 8px;border-radius:8px;border:1px solid #c9cdd6}
    ul{padding-left:20px}
    .sandbox-error{color:#b42318;white-space:pre-wrap;font:13px/1.45 ui-monospace,Menlo,monospace}
  </style></head><body><script type="module" src="${src}"></script></body></html>`;
}

function frameTransport(container?: HTMLElement): Transport {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts allow-forms');
  iframe.setAttribute('title', container ? 'Превʼю компонента' : 'Пісочниця для тестів');
  iframe.srcdoc = frameSrcDoc();
  if (container) {
    iframe.className = 'preview-frame';
    container.appendChild(iframe);
  } else {
    // Невидимий, але в межах екрана: браузер не пригальмовує таймери й layout такого iframe,
    // тож зміна розміру для media queries (page.at) застосовується одразу.
    iframe.style.cssText = `position:fixed;width:${DEFAULT_VIEWPORT.width}px;height:${DEFAULT_VIEWPORT.height}px;left:0;top:0;border:0;opacity:0;pointer-events:none;z-index:-1`;
    iframe.tabIndex = -1;
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);
  }
  const listeners = new Set<(msg: SandboxMessage) => void>();
  let resolveReady!: () => void;
  const ready = new Promise<void>((r) => (resolveReady = r));
  const onWindowMessage = (e: MessageEvent<SandboxMessage>) => {
    if (e.source !== iframe.contentWindow) return;
    if (e.data?.type === 'ready') resolveReady();
    // Тести адаптивної верстки змінюють ширину прихованого iframe (page.at): так спрацьовують справжні media queries.
    if (e.data?.type === 'viewport' && !container) {
      const clamp = (n: number, max: number) => Math.max(200, Math.min(max, Math.round(Number(n) || 0)));
      iframe.style.width = `${clamp(e.data.width, 2000)}px`;
      iframe.style.height = `${clamp(e.data.height, 1500)}px`;
    }
    for (const l of listeners) l(e.data);
  };
  window.addEventListener('message', onWindowMessage);
  return {
    post: (msg) => iframe.contentWindow?.postMessage(msg, '*'),
    onMessage: (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    ready,
    destroy: () => {
      window.removeEventListener('message', onWindowMessage);
      iframe.remove();
    },
  };
}

let counter = 0;
const nextId = () => `job-${Date.now()}-${++counter}`;

export class Sandbox {
  private transport: Transport | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly runtime: Runtime) {}

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = 0;

  private ensure(): Transport {
    this.transport ??= this.runtime === 'dom' ? frameTransport() : workerTransport();
    this.touch();
    return this.transport;
  }

  /** Після кожної дії відкладає вивантаження; поки триває запуск, пісочниця не вивантажується. */
  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.busy === 0) this.reset();
      else this.touch();
    }, IDLE_DISPOSE_MS);
  }

  private async track<T>(work: () => Promise<T>): Promise<T> {
    this.busy++;
    try {
      return await work();
    } finally {
      this.busy--;
      this.touch();
    }
  }

  /** Прогріває пісочницю (завантажує рантайм і компілятор), поки користувач читає умову. */
  warmUp(): void {
    if (typeof window !== 'undefined') this.ensure();
  }

  private reset() {
    this.transport?.destroy();
    this.transport = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  run(job: Omit<RunJob, 'id'>): Promise<RunReport> {
    const task = this.queue.then(() => this.track(() => this.runNow(job)));
    this.queue = task.catch(() => {});
    return task;
  }

  private async runNow(job: Omit<RunJob, 'id'>): Promise<RunReport> {
    const id = nextId();
    const transport = this.ensure();
    const started = performance.now();
    return new Promise<RunReport>((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const done = (report: RunReport, kill = false) => {
        clearTimeout(timer);
        off();
        if (kill) this.reset();
        resolve(report);
      };
      const killed = (message: string): RunReport => ({
        passed: false,
        tests: [],
        logs: [],
        error: message,
        timedOut: true,
        durationMs: Math.round(performance.now() - started),
      });
      timer = setTimeout(() => done(killed('Пісочниця не завантажилась вчасно. Оновіть сторінку і спробуйте ще раз.'), true), LOAD_TIMEOUT_MS);
      const off = transport.onMessage((msg) => {
        if (msg.type === 'started' && msg.id === id) {
          clearTimeout(timer);
          timer = setTimeout(
            () => done(killed(`Перевищено ліміт часу (${job.timeoutMs} мс). Найімовірніше, нескінченний цикл або проміс, що ніколи не завершується.`), true),
            job.timeoutMs + GRACE_MS,
          );
        } else if (msg.type === 'result' && msg.id === id) {
          done(msg.report);
        }
      });
      void transport.ready.then(() => transport.post({ type: 'run', job: { ...job, id } }));
    });
  }

  /** Виконує фрагмент коду з теорії і повертає вивід. */
  evaluate(language: Language, code: string): Promise<{ logs: string[]; error?: string }> {
    return this.track(() => this.evaluateNow(language, code));
  }

  private async evaluateNow(language: Language, code: string): Promise<{ logs: string[]; error?: string }> {
    const id = nextId();
    const transport = this.ensure();
    await transport.ready;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        off();
        this.reset();
        resolve({ logs: [], error: 'Перевищено ліміт часу виконання прикладу' });
      }, 30_000);
      const off = transport.onMessage((msg) => {
        if (msg.type === 'eval-result' && msg.id === id) {
          clearTimeout(timer);
          off();
          resolve({ logs: msg.logs, error: msg.error });
        }
      });
      transport.post({ type: 'eval', id, language, code });
    });
  }

  dispose(): void {
    this.reset();
  }
}

const shared = new Map<Runtime, Sandbox>();

/** Один спільний екземпляр на тип рантайму: компілятор завантажується лише раз. */
export function sandboxFor(language: Language): Sandbox {
  const runtime = runtimeFor(language);
  let sb = shared.get(runtime);
  if (!sb) {
    sb = new Sandbox(runtime);
    shared.set(runtime, sb);
  }
  return sb;
}

/** Видиме превʼю компонента в ізольованому iframe. Повертає функцію, що прибирає превʼю. */
export function mountPreview(container: HTMLElement, job: PreviewJob, onError?: (error: string) => void): () => void {
  const transport = frameTransport(container);
  const off = transport.onMessage((msg) => {
    if (msg.type === 'preview-error') onError?.(msg.error);
  });
  void transport.ready.then(() => transport.post({ type: 'preview', job }));
  return () => {
    off();
    transport.destroy();
  };
}

export { runtimeFor };
