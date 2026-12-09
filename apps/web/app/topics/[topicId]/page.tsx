'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TopicDeck } from '@/components/flashcards';
import { Markdown } from '@/components/markdown';
import { AreaBadge, Difficulty, ErrorBox, hoursLabel, Loading, ProgressBar } from '@/components/ui';
import { api, LANGUAGE_LABEL, STATE_LABEL, TASK_TYPE_LABEL, type TopicDetail } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

export default function TopicPage() {
  const { topicId } = useParams<{ topicId: string }>();
  const { data: topic, setData, error, loading, reload } = useLoad(() => api.topic(topicId), [topicId]);
  const [theoryOpen, setTheoryOpen] = useState<boolean | null>(null);

  useEffect(() => {
    void api.bookmark(topicId, null).catch(() => {});
  }, [topicId]);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !topic) return <Loading />;

  // Швидке повторення: теорія згорнута, на першому плані шпаргалка й обовʼязкові завдання.
  const showTheory = theoryOpen ?? (!topic.theoryReadAt && !topic.fastTrack);
  const nextHref = topic.nextTaskId ? `/topics/${topic.id}/tasks/${topic.nextTaskId}` : null;

  async function markRead() {
    await api.theoryRead(topic!.id);
    setData({ ...topic!, theoryReadAt: new Date().toISOString() });
    setTheoryOpen(false);
    window.scrollTo({ top: document.getElementById('practice')?.offsetTop ?? 0, behavior: 'smooth' });
  }

  return (
    <div className={`area-${topic.area}`}>
      <nav className="crumbs" aria-label="Шлях">
        <Link href="/">Карта</Link>
        <span aria-hidden="true">/</span>
        <span>{topic.areaLabel}</span>
      </nav>

      <header className="topic-head">
        <div className="meta">
          <AreaBadge area={topic.area} label={topic.areaLabel} />
          <span className="badge">{topic.levelLabel}</span>
          <span>{hoursLabel(topic.estimatedHours)}</span>
          {topic.fastTrack && <span className="badge badge-ok">швидке повторення</span>}
          {topic.progress.done && <span className="badge badge-ok">тему пройдено</span>}
        </div>
        <h1 style={{ marginTop: 8 }}>{topic.title}</h1>
        <p className="muted" style={{ margin: 0, maxWidth: '70ch' }}>
          {topic.summary}
        </p>
      </header>

      {topic.state === 'locked' && (
        <div className="notice notice-warn">
          Рекомендовано спершу пройти: {topic.blockedBy.join(', ')}. Тему можна відкрити, але в плані вона зарахується по черзі.
        </div>
      )}
      {topic.fastTrack && !topic.progress.done && (
        <div className="notice notice-info">
          Ви це вже знаєте, тож пропоную швидкий режим: перегляньте шпаргалку, пройдіть обовʼязкові завдання й картки. Теорія під рукою, якщо щось
          призабулось.
        </div>
      )}

      <div className="topic-layout">
        <div>
          <section className="panel">
            <div className="row">
              <h2 style={{ margin: 0 }}>Теорія</h2>
              {topic.theoryReadAt && <span className="badge badge-ok">прочитано</span>}
              <span className="spacer" />
              <button className="btn btn-ghost btn-sm" onClick={() => setTheoryOpen(!showTheory)} aria-expanded={showTheory}>
                {showTheory ? 'Згорнути' : 'Розгорнути'}
              </button>
            </div>
            {showTheory && (
              <div style={{ marginTop: 12 }}>
                <Markdown source={topic.theory} />
                {!topic.theoryReadAt && (
                  <button className="btn btn-primary" onClick={markRead} style={{ marginTop: 12 }}>
                    Прочитано, до завдань
                  </button>
                )}
              </div>
            )}
          </section>

          {topic.cards.length > 0 && (
            <section className="panel">
              <h2>Перевірте себе</h2>
              <p className="muted small">Спробуйте відповісти подумки, потім переверніть картку. Ці картки потім зʼявлятимуться в розділі «Повторення» з інтервалами.</p>
              <TopicDeck cards={topic.cards} />
            </section>
          )}

          <section className="panel" id="practice">
            <div className="row" style={{ marginBottom: 10 }}>
              <h2 style={{ margin: 0 }}>Практика</h2>
              <span className="spacer" />
              {nextHref && (
                <Link className="btn btn-primary" href={nextHref}>
                  {topic.progress.passed === 0 ? 'Почати завдання' : 'Наступне завдання'}
                </Link>
              )}
            </div>
            <ul className="tasks">
              {topic.tasks.map((t) => (
                <li key={t.id}>
                  <Link href={`/topics/${topic.id}/tasks/${t.id}`}>
                    <span
                      className={`status-dot status-${t.status}`}
                      aria-label={t.status === 'passed' ? 'зараховано' : t.status === 'failed' ? 'не зараховано' : 'не розпочато'}
                    >
                      {t.status === 'passed' ? '✓' : t.status === 'failed' ? '!' : t.order}
                    </span>
                    <span>
                      {t.title} {t.required && <span className="badge badge-warn">обовʼязкове</span>}
                    </span>
                    <span className="badge">{t.language ? LANGUAGE_LABEL[t.language] : TASK_TYPE_LABEL[t.type]}</span>
                    <Difficulty value={t.difficulty} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="topic-aside">
          <section className="cheatsheet" aria-label="Шпаргалка">
            <h2>Шпаргалка</h2>
            <ol>
              {topic.cheatsheet.map((c, i) => (
                <li key={i}>
                  <Markdown source={c} compact />
                </li>
              ))}
            </ol>
          </section>
          <section className="panel" style={{ marginBottom: 0 }}>
            <div className="row" style={{ marginBottom: 8 }}>
              <strong>Прогрес</strong>
              <span className="spacer" />
              <span className="small muted">{topic.progress.done ? 'пройдено' : STATE_LABEL[topic.state]}</span>
            </div>
            <ProgressBar value={topic.progress.passed} total={topic.progress.total} label="Прогрес теми" />
            <p className="small muted" style={{ margin: '8px 0 0' }}>
              {topic.replay.run > 1 && <>Проходження {topic.replay.run}. </>}
              Зараховано {topic.progress.passed} з {topic.progress.total}.
              {!topic.progress.done && (
                <>
                  {' '}
                  Щоб пройти тему, потрібно {topic.passThreshold}
                  {topic.progress.requiredMissing.length > 0 && `, зокрема обовʼязкові № ${topic.progress.requiredMissing.join(', ')}`}.
                </>
              )}
            </p>
          </section>
          <ReplayPanel topic={topic} onRestarted={reload} />
          {topic.prerequisites.length > 0 && (
            <section className="small muted">
              Спирається на:{' '}
              {topic.prerequisites.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ', '}
                  <Link href={`/topics/${p.id}`}>{p.title}</Link>
                </span>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Повторне проходження: нові варіанти завдань і перемішані відповіді; найкращий результат зберігається. */
function ReplayPanel({ topic, onRestarted }: { topic: TopicDetail; onRestarted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { replay, progress } = topic;
  const started = progress.passed > 0 || topic.tasks.some((t) => t.attempts > 0);
  if (!started && replay.run === 1) return null;

  async function restart() {
    const warn = progress.done
      ? 'Почати тему заново? Тема лишиться пройденою, найкращий результат збережеться.'
      : `Почати заново? Поточний результат (${progress.passed} з ${progress.total}) піде в історію, тема ще не пройдена.`;
    if (!confirm(warn)) return;
    setBusy(true);
    setError(null);
    try {
      await api.restart(topic.id);
      onRestarted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="panel replay" aria-label="Повторне проходження">
      <div className="row" style={{ marginBottom: 6 }}>
        <strong>Повторне проходження</strong>
        <span className="spacer" />
        <span className="small muted">проходження {replay.run}</span>
      </div>
      <dl className="replay-stats">
        <div>
          <dt>Найкращий результат</dt>
          <dd>
            {replay.bestPassed}/{progress.total}
          </dd>
        </div>
        <div>
          <dt>Пройдено разів</dt>
          <dd>{replay.completions}</dd>
        </div>
      </dl>
      {replay.history.length > 1 && (
        <ol className="replay-history small" aria-label="Історія проходжень">
          {replay.history.map((h) => (
            <li key={h.run}>
              <span>№ {h.run}</span>
              <ProgressBar value={h.passedTasks} total={progress.total} label={`Проходження ${h.run}`} />
              <span className="muted">
                {h.passedTasks}/{progress.total}, спроб {h.attempts}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="small muted" style={{ margin: '6px 0 10px' }}>
        {replay.variants > 1
          ? 'Нове проходження дає інші варіанти задач (імена, таблиці, дані) і перемішані відповіді.'
          : 'Нове проходження перемішує відповіді й кроки.'}
      </p>
      {error && <ErrorBox message={error} />}
      <button type="button" className="btn" onClick={restart} disabled={busy}>
        {busy ? 'Готую…' : 'Пройти заново'}
      </button>
    </section>
  );
}
