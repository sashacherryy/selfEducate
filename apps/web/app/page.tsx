'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AreaProgress, MetroMap, RouteList, WeekLoad } from '@/components/roadmap';
import { ErrorBox, hoursLabel, Loading } from '@/components/ui';
import { api, type ReviewSession } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

export default function HomePage() {
  const router = useRouter();
  const { data: state, error, loading, reload } = useLoad(() => api.state(), []);
  const [review, setReview] = useState<ReviewSession | null>(null);

  // Без профілю — на опитування. Якщо профіль є, опитування більше не показується.
  useEffect(() => {
    if (state && !state.profile) router.replace('/onboarding');
    if (state?.profile) void api.review().then(setReview).catch(() => {});
  }, [state, router]);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !state?.profile || !state.roadmap) return <Loading />;

  const { roadmap, bookmark } = state;
  const next = roadmap.entries.find((e) => e.topicId === roadmap.next?.topicId) ?? null;
  const resumeHref = bookmark ? (bookmark.taskId ? `/topics/${bookmark.topicId}/tasks/${bookmark.taskId}` : `/topics/${bookmark.topicId}`) : null;
  const nextHref = roadmap.next ? (roadmap.next.taskId ? `/topics/${roadmap.next.topicId}/tasks/${roadmap.next.taskId}` : `/topics/${roadmap.next.topicId}`) : null;
  const tasksPassed = roadmap.areas.reduce((s, a) => s + a.tasksPassed, 0);
  const tasksTotal = roadmap.areas.reduce((s, a) => s + a.tasksTotal, 0);
  const dueCards = review ? review.counts.due : 0;

  return (
    <>
      {state.roadmapRebuilt && <div className="notice notice-info">Навчальний контент оновився, тому план перебудовано. Прогрес збережено.</div>}

      {roadmap.complete ? (
        <section className="next-stop">
          <span className="station" aria-hidden="true" />
          <div>
            <h1>Усі обовʼязкові теми пройдено</h1>
            <p className="muted" style={{ margin: 0 }}>
              Можна підняти цільовий рівень або додати технології, а знання тримати в тонусі карткам повторення.
            </p>
          </div>
          <Link className="btn btn-primary" href="/goal">
            Змінити ціль
          </Link>
        </section>
      ) : (
        next && (
          <section className={`next-stop area-${next.area}`} aria-label="Наступна станція">
            <span className="station" aria-hidden="true" />
            <div>
              <span className="small muted">
                Станція {next.position} з {roadmap.entries.length}, {next.areaLabel}
              </span>
              <h1>{next.title}</h1>
              <p className="muted" style={{ margin: 0 }}>
                {roadmap.next?.taskTitle ? `Наступне завдання: ${roadmap.next.taskTitle}` : next.summary}
              </p>
            </div>
            <div className="stack" style={{ display: 'grid', justifyItems: 'end' }}>
              {resumeHref && bookmark && nextHref && !resumeHref.startsWith(`/topics/${next.topicId}`) ? (
                <>
                  <Link className="btn btn-primary" href={resumeHref}>
                    Продовжити: {bookmark.topicTitle}
                  </Link>
                  <Link className="btn btn-ghost btn-sm" href={nextHref}>
                    Перейти до наступної станції
                  </Link>
                </>
              ) : (
                <Link className="btn btn-primary" href={resumeHref && resumeHref.startsWith(`/topics/${next.topicId}`) ? resumeHref : (nextHref ?? `/topics/${next.topicId}`)}>
                  {next.state === 'available' ? 'Почати тему' : 'Продовжити'}
                </Link>
              )}
            </div>
          </section>
        )
      )}

      <div className="stats">
        <div className="stat">
          <b>
            {roadmap.requiredDone}/{roadmap.requiredCount}
          </b>
          <span>обовʼязкових тем пройдено</span>
        </div>
        <div className="stat">
          <b>
            {tasksPassed}/{tasksTotal}
          </b>
          <span>завдань зараховано</span>
        </div>
        <div className="stat">
          <b>{hoursLabel(roadmap.totalHours)}</b>
          <span>
            орієнтовно, це {roadmap.totalWeeks} тиж. по {roadmap.weeklyHours} год
          </span>
        </div>
        <Link className="stat" href="/review" style={{ textDecoration: 'none', color: 'inherit' }}>
          <b>{dueCards}</b>
          <span>{dueCards ? 'карток чекають повторення' : 'карток до повторення немає'}</span>
        </Link>
      </div>

      <section className="panel">
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Карта навчання</h2>
          <span className="spacer" />
          <span className="small muted">{roadmap.packTitle}</span>
        </div>
        <MetroMap roadmap={roadmap} />
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>Прогрес за областями</h2>
          <AreaProgress roadmap={roadmap} />
        </section>
        <section className="panel">
          <h2>Навантаження по тижнях</h2>
          <WeekLoad roadmap={roadmap} />
          <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
            Розрахунок за вашим темпом і {roadmap.weeklyHours} год на тиждень. Знайомі теми йдуть у режимі швидкого повторення і займають удвічі менше часу.
          </p>
        </section>
      </div>

      <section className="panel">
        <h2>Маршрут</h2>
        <RouteList roadmap={roadmap} />
      </section>
    </>
  );
}
