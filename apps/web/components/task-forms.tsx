'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, type AttemptResult, type TaskDetail } from '@/lib/api';
import { ErrorBox } from './ui';

type Props<T extends TaskDetail['type']> = { task: Extract<TaskDetail, { type: T }>; onResult: (r: AttemptResult) => void };

function useSubmit(onResult: (r: AttemptResult) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(send: () => Promise<AttemptResult>) {
    setBusy(true);
    setError(null);
    try {
      onResult(await send());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

function parseNumbers(raw: string | null): number[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

export function QuizTask({ task, onResult }: Props<'quiz'>) {
  const [selected, setSelected] = useState<number[]>([]);
  const { busy, error, submit } = useSubmit(onResult);
  const toggle = (i: number) =>
    setSelected(task.multiple ? (selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i]) : [i]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => api.attempt(task.topicId, task.id, { selected }));
      }}
    >
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="muted" style={{ marginBottom: 10 }}>
          {task.multiple ? 'Оберіть усі правильні варіанти' : 'Оберіть одну відповідь'}
        </legend>
        <div className="options">
          {task.options.map((o, i) => (
            <label key={i} className={`option ${selected.includes(i) ? 'checked' : ''}`}>
              <input type={task.multiple ? 'checkbox' : 'radio'} name="answer" checked={selected.includes(i)} onChange={() => toggle(i)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <ErrorBox message={error} />}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn btn-primary" disabled={busy || selected.length === 0}>
          {busy ? 'Перевіряю…' : 'Перевірити'}
        </button>
        {task.status === 'passed' && <span className="small muted">Уже зараховано (спроб: {task.attempts})</span>}
      </div>
    </form>
  );
}

/** Розставити кроки в правильному порядку: перетягуванням або кнопками вгору/вниз (з клавіатури теж). */
export function OrderTask({ task, onResult }: Props<'order'>) {
  const [items, setItems] = useState(task.items);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const { busy, error, submit } = useSubmit(onResult);

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    setItems(next);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => api.attempt(task.topicId, task.id, { order: items.map((i) => i.id) }));
      }}
    >
      <p className="muted">Перетягніть кроки або скористайтеся стрілками, щоб вибудувати правильний порядок.</p>
      <ol className="order-list" data-testid="order-list">
        {items.map((item, i) => (
          <li
            key={item.id}
            draggable
            className={`${dragging === i ? 'dragging' : ''} ${over === i && dragging !== i ? 'over' : ''}`}
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(i);
            }}
            onDragLeave={() => setOver((o) => (o === i ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging !== null) move(dragging, i);
              setDragging(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
          >
            <span className="pos">{i + 1}</span>
            <span>{item.text}</span>
            <span className="moves">
              <button type="button" className="btn btn-ghost btn-sm" aria-label={`Вгору: ${item.text}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                ↑
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Вниз: ${item.text}`}
                disabled={i === items.length - 1}
                onClick={() => move(i, i + 1)}
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
      {error && <ErrorBox message={error} />}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Перевіряю…' : 'Перевірити порядок'}
        </button>
        {task.status === 'passed' && <span className="small muted">Уже зараховано</span>}
      </div>
    </form>
  );
}

export function OpenTask({ task, onResult }: Props<'open'>) {
  const [confirmed, setConfirmed] = useState<number[]>(() => parseNumbers(task.lastAnswer));
  const { busy, error, submit } = useSubmit(onResult);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => api.attempt(task.topicId, task.id, { confirmed }));
      }}
    >
      <p className="muted">Застосуйте це у своєму проєкті й позначте виконані пункти. Зарахування — коли виконано всі.</p>
      <div className="options">
        {task.checklist.map((item, i) => {
          const on = confirmed.includes(i);
          return (
            <label key={i} className={`option ${on ? 'checked' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => setConfirmed(on ? confirmed.filter((x) => x !== i) : [...confirmed, i])} />
              <span>{item}</span>
            </label>
          );
        })}
      </div>
      {error && <ErrorBox message={error} />}
      <button className="btn btn-primary" style={{ marginTop: 14 }} disabled={busy}>
        {busy ? 'Зберігаю…' : 'Зберегти звіт'}
      </button>
    </form>
  );
}

export function ResultBox({ result }: { result: AttemptResult }) {
  return (
    <div className={`result-banner ${result.passed ? 'ok' : 'bad'}`} role="status" data-testid="attempt-result" style={{ flexWrap: 'wrap' }}>
      <span aria-hidden="true">{result.passed ? '✓' : '✗'}</span>
      <div className="grow">
        <div>{result.feedback.message}</div>
        {result.feedback.explanation && <p style={{ margin: '6px 0 0', fontWeight: 400 }}>{result.feedback.explanation}</p>}
        {result.feedback.hint && <p style={{ margin: '6px 0 0', fontWeight: 400 }}>Підказка: {result.feedback.hint}</p>}
        {result.feedback.missing && result.feedback.missing.length > 0 && (
          <ul style={{ margin: '6px 0 0', fontWeight: 400 }}>
            {result.feedback.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        {result.topicJustCompleted && (
          <p style={{ margin: '6px 0 0' }}>
            Тему пройдено.
            {result.nextTopic && (
              <>
                {' '}
                Далі: <Link href={`/topics/${result.nextTopic.topicId}`}>{result.nextTopic.title}</Link>
              </>
            )}
          </p>
        )}
      </div>
      <span className="small" style={{ fontWeight: 500 }}>
        Тема: {result.topic.passed} з {result.topic.total}
      </span>
    </div>
  );
}
