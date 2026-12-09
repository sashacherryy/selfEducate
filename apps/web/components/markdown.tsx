'use client';

import type { Element, ElementContent } from 'hast';
import { useEffect, useId, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Language } from '@learn/sandbox/protocol';
import { sandboxFor } from '@/lib/sandbox';

/**
 * Markdown теорії з розширеннями для кращого запам'ятовування:
 *  - ```mermaid — діаграма (потоки запитів, життєві цикли, схеми БД, архітектура);
 *  - ```chart — горизонтальний стовпчиковий графік («Назва: число» по рядку, `# Заголовок`, `unit: мс`);
 *  - ```steps — покроковий програвач (кроки розділені рядком `---`, перший рядок кроку `### Назва`);
 *  - > [!KEY] / [!TIP] / [!WARN] / [!PROJECT] — виноски «головна ідея», «порада», «пастка», «у проєкті»;
 *  - ```ts run / ```sql run — приклад, який можна виконати просто в браузері;
 *  - ```html run — розмітка (можна з <style>), яку показано поруч із кодом як готову сторінку.
 * Заголовки зсуваються на два рівні (# → h3), бо на сторінці вже є h1/h2.
 */
export function Markdown({ source, compact = false }: { source: string; compact?: boolean }) {
  const prepared = compact ? source : preprocessCallouts(source);
  const components: Components = {
    h1: ({ node: _n, ...props }) => <h3 {...props} />,
    h2: ({ node: _n, ...props }) => <h4 {...props} />,
    h3: ({ node: _n, ...props }) => <h5 {...props} />,
    pre: ({ node }) => <CodeBlock node={node} />,
  };
  return (
    <div className={compact ? undefined : 'theory'}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {prepared}
      </ReactMarkdown>
    </div>
  );
}

const CALLOUTS: Record<string, string> = { KEY: 'Головна ідея', TIP: 'Порада', WARN: 'Пастка', PROJECT: 'Як це в проєкті' };

/** `> [!KEY] Заголовок` + рядки `> …` → блок ~~~~callout-key, який рендериться окремим компонентом. */
export function preprocessCallouts(source: string): string {
  const lines = source.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^>\s*\[!(KEY|TIP|WARN|PROJECT)\]\s*(.*)$/.exec(lines[i]!);
    if (!m) {
      out.push(lines[i]!);
      continue;
    }
    const body: string[] = [];
    while (i + 1 < lines.length && /^>/.test(lines[i + 1]!)) body.push(lines[++i]!.replace(/^>\s?/, ''));
    out.push(`~~~~callout-${m[1]!.toLowerCase()} ${m[2] ?? ''}`.trimEnd(), ...body, '~~~~');
  }
  return out.join('\n');
}

function textOf(node: ElementContent | Element): string {
  if (node.type === 'text') return node.value;
  if (node.type === 'element') return node.children.map(textOf).join('');
  return '';
}

function CodeBlock({ node }: { node?: Element }) {
  const code = node?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
  if (!code) return null;
  const text = textOf(code).replace(/\n$/, '');
  const cls = ((code.properties?.className as string[] | undefined) ?? []).find((c) => c.startsWith('language-'));
  const lang = cls?.slice('language-'.length) ?? '';
  const meta = ((code.data as { meta?: string } | undefined)?.meta ?? '').trim();

  if (lang === 'mermaid') return <Diagram source={text} caption={meta} />;
  if (lang === 'chart') return <BarChart source={text} />;
  if (lang === 'steps') return <StepsPlayer source={text} />;
  if (lang.startsWith('callout-')) return <Callout kind={lang.slice('callout-'.length)} title={meta} body={text} />;
  if (/\brun\b/.test(meta) && lang === 'html') return <HtmlDemo code={text} />;
  if (/\brun\b/.test(meta) && RUNNABLE[lang]) return <Runnable language={RUNNABLE[lang]!} code={text} />;
  return (
    <pre>
      <code>{text}</code>
    </pre>
  );
}

const RUNNABLE: Record<string, Language> = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', sql: 'sql' };

function Callout({ kind, title, body }: { kind: string; title: string; body: string }) {
  return (
    <aside className={`callout callout-${kind}`}>
      <div className="callout-title">{title || CALLOUTS[kind.toUpperCase()] || 'Примітка'}</div>
      <Markdown source={body} compact />
    </aside>
  );
}

// ---------- діаграми ----------

let mermaidReady: Promise<typeof import('mermaid').default> | null = null;

function loadMermaid() {
  mermaidReady ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      themeVariables: {
        primaryColor: '#eef2fb',
        primaryBorderColor: '#1c2f63',
        primaryTextColor: '#172036',
        secondaryColor: '#e2f3ea',
        tertiaryColor: '#fdf3dc',
        lineColor: '#5d6779',
        noteBkgColor: '#fdf3dc',
        noteBorderColor: '#c9a24a',
        fontSize: '15px',
      },
    });
    return mermaid;
  });
  return mermaidReady;
}

function Diagram({ source, caption }: { source: string; caption: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = `d${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [error, setError] = useState<string | null>(null);

  const [visible, setVisible] = useState(false);

  // Mermaid (~1,5 МБ) вантажиться лише тоді, коли діаграма наближається до екрана.
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === 'undefined') return setVisible(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    loadMermaid()
      .then((m) => m.render(id, source))
      .then(({ svg }) => {
        if (!cancelled && ref.current) ref.current.innerHTML = svg;
      })
      .catch((e: unknown) => !cancelled && setError(String((e as Error).message ?? e)));
    return () => {
      cancelled = true;
    };
  }, [id, source, visible]);

  return (
    <figure className="diagram" style={{ margin: '1.2em 0' }}>
      {error ? (
        <pre style={{ textAlign: 'left' }}>{source}</pre>
      ) : (
        <div ref={ref} role="img" aria-label={caption || 'Діаграма'} style={visible ? undefined : { minHeight: 160 }} />
      )}
      {caption && <figcaption className="diagram-caption">{caption}</figcaption>}
    </figure>
  );
}

// ---------- графік ----------

export function parseChart(source: string) {
  let title = '';
  let unit = '';
  const rows: { label: string; value: number }[] = [];
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) title = line.replace(/^#+\s*/, '');
    else if (/^unit:/i.test(line)) unit = line.slice(5).trim();
    else {
      const m = /^(.*?):\s*(-?[\d.,]+)\s*$/.exec(line);
      if (m) rows.push({ label: m[1]!.trim(), value: Number(m[2]!.replace(',', '.')) });
    }
  }
  return { title, unit, rows };
}

function BarChart({ source }: { source: string }) {
  const { title, unit, rows } = parseChart(source);
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <figure className="chart" style={{ margin: '1.2em 0' }}>
      {title && <h5>{title}</h5>}
      <div className="bars">
        {rows.map((r) => (
          <div className="bar-row" key={r.label}>
            <span>{r.label}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ display: 'block', width: `${(r.value / max) * 100}%` }} />
            </span>
            <span className="bar-value">
              {String(r.value).replace('.', ',')}
              {unit && ` ${unit}`}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

// ---------- покроковий програвач ----------

export function parseSteps(source: string) {
  return source
    .split(/\n-{3,}\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [first, ...rest] = chunk.split('\n');
      const heading = /^#{1,6}\s+(.*)$/.exec(first ?? '');
      return heading ? { title: heading[1]!, body: rest.join('\n') } : { title: '', body: chunk };
    });
}

function StepsPlayer({ source }: { source: string }) {
  const steps = parseSteps(source);
  const [i, setI] = useState(0);
  const step = steps[i];
  if (!step) return null;
  return (
    <section className="steps-player" aria-label="Покрокове пояснення">
      <div className="track">
        {steps.map((s, k) => (
          <button key={k} type="button" className={k <= i ? 'on' : undefined} aria-label={`Крок ${k + 1}${s.title ? `: ${s.title}` : ''}`} onClick={() => setI(k)} />
        ))}
      </div>
      <div className="body step-enter" key={i} aria-live="polite">
        {step.title && <h5>{step.title}</h5>}
        <Markdown source={step.body} compact />
      </div>
      <div className="controls">
        <button type="button" className="btn btn-sm" disabled={i === 0} onClick={() => setI(i - 1)}>
          Назад
        </button>
        <span className="muted">
          Крок {i + 1} з {steps.length}
        </span>
        <span className="spacer" />
        {i < steps.length - 1 ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setI(i + 1)}>
            Далі
          </button>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setI(0)}>
            З початку
          </button>
        )}
      </div>
    </section>
  );
}

// ---------- виконуваний приклад ----------

/** Живий результат HTML/CSS-прикладу: ізольований iframe без скриптів. */
function HtmlDemo({ code }: { code: string }) {
  const [shown, setShown] = useState(true);
  const doc = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><style>body{font:15px/1.5 system-ui,sans-serif;margin:12px;color:#1f2430}</style></head><body>${code}</body></html>`;
  return (
    <div className="runnable">
      <div className="bar">
        <span>HTML і CSS</span>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setShown((v) => !v)}>
          {shown ? 'Сховати результат' : 'Показати результат'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
      {shown && <iframe className="html-demo" title="Результат прикладу" sandbox="" srcDoc={doc} />}
    </div>
  );
}

function Runnable({ language, code }: { language: Language; code: string }) {
  const [out, setOut] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const r = await sandboxFor(language).evaluate(language, code);
      const text = [...r.logs, ...(r.error ? [r.error] : [])].join('\n') || '(немає виводу)';
      setOut({ text, error: Boolean(r.error) });
    } catch (e) {
      setOut({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="runnable">
      <div className="bar">
        <span>{language === 'sql' ? 'SQL, PostgreSQL у браузері' : language === 'ts' ? 'TypeScript' : 'JavaScript'}</span>
        <span className="spacer" />
        <button type="button" className="btn" onClick={run} disabled={busy}>
          {busy ? 'Виконую…' : 'Виконати'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
      {out && <pre className={`out ${out.error ? 'err' : ''}`}>{out.text}</pre>}
    </div>
  );
}
