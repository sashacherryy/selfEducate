/** Точка входу Web Worker: виконує завдання без DOM. Хост може «вбити» воркер при зависанні. */
import type { HostMessage, SandboxMessage } from './protocol.js';
import { evalSnippet, loadTypeScript, runJob } from './core/runtime.js';

const post = (msg: SandboxMessage) => (self as unknown as Worker).postMessage(msg);

self.addEventListener('message', async (event: MessageEvent<HostMessage>) => {
  const msg = event.data;
  if (msg.type === 'run') {
    const report = await runJob(msg.job, { onStarted: () => post({ type: 'started', id: msg.job.id }) });
    post({ type: 'result', id: msg.job.id, report });
  } else if (msg.type === 'eval') {
    const result = await evalSnippet(msg.language, msg.code);
    post({ type: 'eval-result', id: msg.id, ...result });
  }
});

post({ type: 'ready' });
// Прогріваємо компілятор, поки користувач читає умову.
void loadTypeScript().catch(() => {});
