'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ErrorBox } from '@/components/ui';
import { api, type VerificationTask } from '@/lib/api';
import { sandboxFor, type RunReport } from '@/lib/sandbox';

interface Row {
  task: VerificationTask;
  starter?: RunReport;
  solution?: RunReport;
  ok?: boolean;
}

const brief = (r?: RunReport) => {
  if (!r) return '';
  if (r.error) return r.error;
  const failed = r.tests.filter((t) => !t.passed);
  return failed.map((t) => `${t.name}: ${t.error ?? ''}`).join('\n');
};

/**
 * Перевірка контенту (лише з LEARN_DEV_TOOLS=1): для кожного завдання з кодом у браузерній пісочниці
 * еталонне рішення має пройти всі тести, а стартовий код — не пройти. Запускається з Playwright (npm run verify:content).
 */
function Verify() {
  const params = useSearchParams();
  const filter = params.get('topic');
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<'loading' | 'running' | 'done' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const tasks = (await api.verificationTasks()).filter((t) => !filter || t.topicId === filter);
        const list: Row[] = tasks.map((task) => ({ task }));
        setRows([...list]);
        setStatus('running');
        for (const row of list) {
          const { task } = row;
          const job = { language: task.language, tests: task.tests, setup: task.setup ?? undefined, timeoutMs: task.timeoutMs };
          const sb = sandboxFor(task.language);
          row.solution = await sb.run({ ...job, solution: task.solution });
          row.starter = await sb.run({ ...job, solution: task.starter });
          row.ok = row.solution.passed && !row.starter.passed;
          setRows([...list]);
        }
        setStatus('done');
      } catch (e) {
        setError((e as Error).message);
        setStatus('error');
      }
    })();
  }, [filter]);

  const failed = rows.filter((r) => r.ok === false);
  const checked = rows.filter((r) => r.ok !== undefined).length;

  return (
    <>
      <h1>Перевірка завдань з кодом</h1>
      <p className="muted" data-testid="verify-status" data-status={status} data-failed={failed.length} data-total={rows.length}>
        {status === 'loading' && 'Завантажую список завдань…'}
        {status === 'running' && `Перевірено ${checked} з ${rows.length}…`}
        {status === 'done' && (failed.length ? `Проблем: ${failed.length} з ${rows.length}` : `Усі ${rows.length} перевірок коректні (завдання разом з усіма варіантами): еталон проходить, заготовка ні.`)}
      </p>
      {error && <ErrorBox message={error} />}
      <table className="verify-table">
        <thead>
          <tr>
            <th>Завдання</th>
            <th>Мова</th>
            <th>Еталон</th>
            <th>Заготовка</th>
            <th>Деталі</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.task.topicId}/${r.task.taskId}/${r.task.variant}`} data-ok={r.ok === undefined ? '' : String(r.ok)}>
              <td>
                {r.task.topicId}/{r.task.taskId}
                {r.task.variant > 0 && <span className="badge" style={{ marginLeft: 6 }}>варіант {r.task.variant + 1}</span>}
                <div className="muted small">{r.task.title}</div>
              </td>
              <td>{r.task.language}</td>
              <td>{r.solution ? (r.solution.passed ? '✓ проходить' : '✗ падає') : '…'}</td>
              <td>{r.starter ? (r.starter.passed ? '✗ проходить' : '✓ падає') : '…'}</td>
              <td className="err">
                {r.solution && !r.solution.passed && brief(r.solution)}
                {r.starter?.passed && 'Заготовка вже проходить усі тести: тести нічого не перевіряють.'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function VerifyPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
