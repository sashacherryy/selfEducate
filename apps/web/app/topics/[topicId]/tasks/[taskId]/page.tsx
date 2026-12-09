'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Markdown } from '@/components/markdown';
import { OpenTask, OrderTask, QuizTask, ResultBox } from '@/components/task-forms';
import { Difficulty, ErrorBox, Loading } from '@/components/ui';
import { api, LANGUAGE_LABEL, TASK_TYPE_LABEL, type AttemptResult } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

// Редактор, пісочниця і підсвічування вантажаться лише для завдань з кодом.
const CodeTask = dynamic(() => import('@/components/code-task').then((m) => m.CodeTask), {
  ssr: false,
  loading: () => <Loading />,
});

export default function TaskPage() {
  const { topicId, taskId } = useParams<{ topicId: string; taskId: string }>();
  const { data: task, error, loading, reload } = useLoad(() => api.task(topicId, taskId), [topicId, taskId]);
  const [result, setResult] = useState<AttemptResult | null>(null);

  // Закладка: перезавантаження чи наступний вхід повернуть сюди.
  useEffect(() => {
    setResult(null);
    void api.bookmark(topicId, taskId).catch(() => {});
  }, [topicId, taskId]);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !task) return <Loading />;

  const passed = result?.passed || task.status === 'passed';
  const nextId = result?.nextTaskId ?? task.nextTaskId;
  const nextHref = nextId ? `/topics/${topicId}/tasks/${nextId}` : `/topics/${topicId}`;

  return (
    <>
      <nav className="crumbs" aria-label="Шлях">
        <Link href="/">Карта</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/topics/${topicId}`}>{task.topicTitle}</Link>
        <span aria-hidden="true">/</span>
        <span>
          Завдання {task.order} з {task.total}
        </span>
      </nav>

      <header className="task-head">
        <div className="meta">
          <span className="badge">{task.type === 'code' ? LANGUAGE_LABEL[task.language] : TASK_TYPE_LABEL[task.type]}</span>
          <Difficulty value={task.difficulty} />
          {task.required && <span className="badge badge-warn">обовʼязкове</span>}
          {passed && <span className="badge badge-ok">зараховано</span>}
          {task.run > 1 && <span className="badge">проходження {task.run}</span>}
          {task.variant.count > 1 && (
            <span className="badge badge-line" title="Під час повторного проходження задача змінюється: інші імена, таблиці або дані">
              варіант {task.variant.index + 1} з {task.variant.count}
            </span>
          )}
        </div>
        <h1>{task.title}</h1>
        <div className="prompt">
          <Markdown source={task.prompt} compact />
        </div>
        {task.hint && (
          <details style={{ marginTop: 10 }}>
            <summary>Підказка</summary>
            <p>{task.hint}</p>
          </details>
        )}
      </header>

      <section className={task.type === 'code' ? '' : 'panel'}>
        {task.type === 'quiz' && <QuizTask key={`${task.id}-${task.run}`} task={task} onResult={setResult} />}
        {task.type === 'order' && <OrderTask key={`${task.id}-${task.run}`} task={task} onResult={setResult} />}
        {task.type === 'open' && <OpenTask key={`${task.id}-${task.run}`} task={task} onResult={setResult} />}
        {task.type === 'code' && <CodeTask key={`${task.id}-${task.run}`} task={task} onResult={setResult} />}
      </section>

      {result && <ResultBox result={result} />}

      <div className="row" style={{ marginTop: 20 }}>
        {task.prevTaskId && (
          <Link className="btn" href={`/topics/${topicId}/tasks/${task.prevTaskId}`}>
            Попереднє
          </Link>
        )}
        <span className="spacer" />
        <Link className={`btn ${passed ? 'btn-primary' : ''}`} href={nextHref}>
          {nextId ? (passed ? 'Наступне завдання' : 'Пропустити') : 'До теми'}
        </Link>
      </div>
    </>
  );
}
