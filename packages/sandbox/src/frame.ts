/**
 * Точка входу ізольованого iframe (sandbox="allow-scripts", окреме походження):
 * React-компоненти, сторінки HTML/CSS, браузерний JS, Testing Library і живе превʼю.
 * Від нескінченних циклів захищає __lp().
 */
import type { HostMessage, SandboxMessage } from './protocol.js';
import { WEB_LANGUAGES } from './protocol.js';
import { compilePreview, evalSnippet, loaded, runJob } from './core/runtime.js';
import { cleanupViewports, installFocusShim, mountPage, resetFocus, resetStorages, setBaseStyles } from './libs/web.js';

const post = (msg: SandboxMessage) => window.parent.postMessage(msg, '*');

function resetBody() {
  resetFocus();
  document.body.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'root';
  document.body.appendChild(root);
  return root;
}

let previewRoot: { unmount(): void } | null = null;

// Тести часто підміняють fetch (globalThis.fetch = vi.fn()); iframe живе між запусками, тож повертаємо справжній.
const nativeFetch = globalThis.fetch;

async function preview(job: Extract<HostMessage, { type: 'preview' }>['job']) {
  previewRoot?.unmount();
  previewRoot = null;
  const container = resetBody();
  if (job.language === 'html' || job.language === 'css') {
    // Живе превʼю сторінки: та сама розмітка й стилі, що бачать тести.
    mountPage(job, container);
    return;
  }
  setBaseStyles(true);
  try {
    const { exports, logs } = await compilePreview(job);
    const React = loaded('react') as typeof import('react');
    const { createRoot } = loaded('react-dom/client') as typeof import('react-dom/client');
    const Component = (exports.Preview ?? exports.default) as React.ComponentType | undefined;
    if (typeof Component !== 'function') {
      throw new Error('Для превʼю експортуйте компонент: export default function App() { … } (або export function Preview)');
    }
    class Boundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
      override state = { error: null as Error | null };
      static getDerivedStateFromError(error: Error) {
        return { error };
      }
      override render() {
        if (this.state.error) return React.createElement('pre', { className: 'sandbox-error' }, `Помилка рендеру: ${this.state.error.message}`);
        return this.props.children;
      }
    }
    const root = createRoot(container);
    root.render(React.createElement(Boundary, null, React.createElement(Component)));
    previewRoot = root;
    if (logs.length) console.log(...logs);
  } catch (error) {
    container.innerHTML = '';
    const pre = document.createElement('pre');
    pre.className = 'sandbox-error';
    pre.textContent = error instanceof Error ? error.message : String(error);
    container.appendChild(pre);
    post({ type: 'preview-error', error: pre.textContent });
  }
}

window.addEventListener('message', async (event: MessageEvent<HostMessage>) => {
  if (event.source !== window.parent) return;
  const msg = event.data;
  if (msg.type === 'run') {
    previewRoot?.unmount();
    previewRoot = null;
    await cleanupViewports();
    globalThis.fetch = nativeFetch;
    if (!WEB_LANGUAGES.includes(msg.job.language)) setBaseStyles(true);
    const report = await runJob(msg.job, {
      onStarted: () => post({ type: 'started', id: msg.job.id }),
      beforeTests: async (harness) => {
        resetBody();
        harness.afterEachGlobal.push(async () => {
          const rtl = loaded('@testing-library/react') as { cleanup?: () => void } | undefined;
          rtl?.cleanup?.();
          const pw = loaded('learn:playwright') as { closePages?: () => Promise<void> } | undefined;
          await pw?.closePages?.();
        });
      },
    });
    post({ type: 'result', id: msg.job.id, report });
  } else if (msg.type === 'preview') {
    await preview(msg.job);
  } else if (msg.type === 'eval') {
    const result = await evalSnippet(msg.language, msg.code);
    post({ type: 'eval-result', id: msg.id, ...result });
  }
});

// Надсилання форм і переходи за посиланнями не мають перезавантажувати пісочницю: обробники
// користувача спрацьовують як звичайно, а навігацію браузера скасовуємо після них.
document.addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('click', (e) => {
  const link = (e.target as Element | null)?.closest?.('a[href]');
  if (link && !link.getAttribute('href')!.startsWith('#')) e.preventDefault();
});

installFocusShim();
resetBody();
// У пісочниці з окремим походженням localStorage недоступний: ставимо сховище в памʼяті.
resetStorages();
post({ type: 'ready' });
