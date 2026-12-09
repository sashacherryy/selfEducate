'use client';

import { hasPreview, solutionFileName, type Language } from '@learn/sandbox/protocol';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { api, LANGUAGE_LABEL, type AttemptResult, type CodeTaskDetail } from '@/lib/api';
import { loadEditorExtensions } from '@/lib/editor';
import type { Extension } from '@codemirror/state';
import { mountPreview, sandboxFor, type RunReport } from '@/lib/sandbox';
import { ErrorBox } from './ui';

// Редактор працює лише в браузері.
const CodeMirror = dynamic(() => import('@uiw/react-codemirror'), { ssr: false, loading: () => <p className="muted small" style={{ padding: 12 }}>Завантаження редактора…</p> });

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';
type Tab = 'result' | 'preview' | 'tests' | 'solution';

/**
 * Завдання з кодом. Тести виконуються у браузері (пісочниця: Web Worker або ізольований iframe),
 * нічого встановлювати не потрібно. На сервер іде код і звіт тестів — так зберігається прогрес.
 */
export function CodeTask({ task, onResult }: { task: CodeTaskDetail; onResult: (r: AttemptResult) => void }) {
  const [code, setCode] = useState(task.code);
  const [save, setSave] = useState<SaveState>('saved');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<RunReport | null>(null);
  const [tab, setTab] = useState<Tab>(hasPreview(task.language, task.code) ? 'preview' : 'tests');
  const [attempts, setAttempts] = useState(task.attempts);
  const [passed, setPassed] = useState(task.status === 'passed');
  const [solution, setSolution] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(code);
  const terminal = task.language === 'shell';
  const [extensions, setExtensions] = useState<Extension[]>([]);

  useEffect(() => {
    let alive = true;
    void loadEditorExtensions(task.language).then((ext) => alive && setExtensions(ext));
    return () => {
      alive = false;
    };
  }, [task.language]);
  const solutionOpen = passed || attempts >= task.solutionAfterAttempts || task.solutionAvailable;

  // Пісочниця прогрівається (компілятор, PGlite), поки користувач читає умову.
  useEffect(() => {
    sandboxFor(task.language).warmUp();
  }, [task.language]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function onChange(value: string) {
    setCode(value);
    latest.current = value;
    setSave('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSave('saving');
      try {
        await api.saveCode(task.topicId, task.id, value);
        if (latest.current === value) setSave('saved');
      } catch {
        setSave('error');
      }
    }, 800);
  }

  async function check() {
    if (timer.current) clearTimeout(timer.current);
    setBusy(true);
    setError(null);
    setTab('result');
    try {
      const r = await sandboxFor(task.language).run({
        language: task.language,
        solution: code,
        tests: task.tests,
        setup: task.setup ?? undefined,
        timeoutMs: task.timeoutMs,
      });
      setReport(r);
      const result = await api.attempt(task.topicId, task.id, { code, report: r });
      setAttempts(result.attempts);
      if (result.passed) setPassed(true);
      setSave('saved');
      onResult(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!confirm('Повернути стартовий код? Ваші зміни буде втрачено.')) return;
    const { code: starter } = await api.resetCode(task.topicId, task.id);
    setCode(starter);
    latest.current = starter;
    setSave('saved');
  }

  async function showSolution() {
    setTab('solution');
    if (solution !== null) return;
    try {
      setSolution((await api.solution(task.topicId, task.id)).solution);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'result', label: report ? `Результат ${report.tests.filter((t) => t.passed).length}/${report.tests.length}` : 'Результат' },
    ...(hasPreview(task.language, code) || tab === 'preview' ? [{ id: 'preview' as const, label: 'Превʼю' }] : []),
    { id: 'tests', label: 'Тести' },
    ...(solutionOpen ? [{ id: 'solution' as const, label: 'Еталон' }] : []),
  ];

  return (
    <div className="workbench">
      <div className="stack">
        <div className={`editor ${terminal ? 'terminal' : ''}`} data-testid="code-editor">
          <div className="editor-bar">
            <span className="file">{terminal ? '$ термінал' : solutionFileName(task.language)}</span>
            <span className="badge">{LANGUAGE_LABEL[task.language]}</span>
            <span className="small" aria-live="polite" style={{ opacity: 0.8 }}>
              {save === 'saved' ? 'збережено' : save === 'saving' ? 'зберігаю…' : save === 'dirty' ? 'змінено' : 'не вдалося зберегти'}
            </span>
            <span className="spacer" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
              Скинути
            </button>
          </div>
          <CodeMirror
            value={code}
            height="360px"
            theme={terminal ? 'dark' : 'light'}
            extensions={extensions}
            onChange={onChange}
            basicSetup={{ tabSize: 2, foldGutter: false }}
          />
        </div>
        {error && <ErrorBox message={error} />}
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={check} disabled={busy} data-testid="run-tests">
            {busy ? 'Запускаю тести…' : 'Перевірити рішення'}
          </button>
          <span className="small muted">Виконується у вашому браузері, ліміт {Math.round(task.timeoutMs / 1000)} с</span>
          <span className="spacer" />
          {!solutionOpen && (
            <span className="small muted">
              Еталон відкриється після {task.solutionAfterAttempts} спроб або зарахування
            </span>
          )}
          {solutionOpen && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={showSolution}>
              Показати еталон
            </button>
          )}
        </div>
      </div>

      <div>
        <div className="side-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => (t.id === 'solution' ? showSolution() : setTab(t.id))}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'result' && <ReportView report={report} busy={busy} />}
        {tab === 'preview' && <Preview code={code} language={task.language} setup={task.setup ?? undefined} />}
        {tab === 'tests' && (
          <>
            <p className="small muted">Тести імпортують ваш файл як <code>./solution</code>. Ось що перевіряється:</p>
            <pre style={{ maxHeight: 420, fontSize: 12.5 }}>{task.tests}</pre>
            {task.setup && (
              <details>
                <summary>{task.language === 'sql' ? 'Підготовка бази (виконується перед тестами)' : 'HTML-розмітка сторінки (монтується перед тестами)'}</summary>
                <pre style={{ fontSize: 12.5 }}>{task.setup}</pre>
              </details>
            )}
          </>
        )}
        {tab === 'solution' && (
          <>
            <p className="small muted">Порівняйте зі своїм рішенням: часто є кілька правильних варіантів.</p>
            <pre style={{ maxHeight: 420, fontSize: 12.5 }}>{solution ?? 'Завантаження…'}</pre>
          </>
        )}
      </div>
    </div>
  );
}

function ReportView({ report, busy }: { report: RunReport | null; busy: boolean }) {
  if (busy) return <p className="muted">Виконую тести в пісочниці… Перший запуск довший: завантажуються компілятор і бібліотеки.</p>;
  if (!report) return <p className="muted">Натисніть «Перевірити рішення» — тут зʼявляться результати кожного тесту і вивід console.log.</p>;
  return (
    <div className="stack" data-testid="test-report">
      {report.error && (
        <div className="notice notice-bad" style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)', fontSize: 13 }}>
          {report.error}
        </div>
      )}
      {report.tests.length > 0 && (
        <ul className="test-list">
          {report.tests.map((t, i) => (
            <li key={i} className={t.passed ? 'pass' : 'fail'}>
              <span className="mark" aria-label={t.passed ? 'пройдено' : 'не пройдено'}>
                {t.passed ? '✓' : '✗'}
              </span>
              <span>{t.name}</span>
              {t.error && <span className="err">{t.error}</span>}
            </li>
          ))}
        </ul>
      )}
      {report.logs.length > 0 && (
        <>
          <h3 className="small" style={{ margin: '8px 0 0' }}>Вивід</h3>
          <pre className="console">{report.logs.join('\n')}</pre>
        </>
      )}
      <p className="small muted">Час: {report.durationMs} мс</p>
    </div>
  );
}

/** Живе превʼю React-компонента або сторінки HTML/CSS: оновлюється через пів секунди після змін у коді. */
function Preview({ code, language, setup }: { code: string; language: Language; setup?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [debounced, setDebounced] = useState(code);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(code), 500);
    return () => clearTimeout(t);
  }, [code]);

  useEffect(() => {
    if (!box.current) return;
    setErr(null);
    return mountPreview(box.current, { language, solution: debounced, setup }, setErr);
  }, [debounced, language, setup]);

  return (
    <div className="stack">
      <div className="preview-box" ref={box} />
      {err && <pre className="console" style={{ color: '#ffb4a8' }}>{err}</pre>}
      <p className="small muted">
        {language === 'tsx' ? (
          <>Показується компонент <code>Preview</code> або експорт за замовчуванням.</>
        ) : language === 'css' ? (
          'Ваші стилі, застосовані до розмітки завдання. Ширину вікна перевіряють тести.'
        ) : (
          'Так браузер показує вашу сторінку.'
        )}
      </p>
    </div>
  );
}
