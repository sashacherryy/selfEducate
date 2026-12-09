'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FlipCard } from '@/components/flashcards';
import { ErrorBox, Loading } from '@/components/ui';
import { api, type Grade } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

const GRADES: { id: Grade; label: string; hint: string; key: string }[] = [
  { id: 'again', label: 'Не згадав', hint: 'через 10 хв', key: '1' },
  { id: 'hard', label: 'Важко', hint: 'коротший інтервал', key: '2' },
  { id: 'good', label: 'Згадав', hint: 'інтервал довшає', key: '3' },
  { id: 'easy', label: 'Легко', hint: 'перескок через коробку', key: '4' },
];

const BOX_LABELS = ['нові', '1 д', '2 д', '4 д', '8 д', '16 д', '32 д'];

/**
 * Інтервальне повторення (система Лейтнера): кожна правильна відповідь переносить картку
 * в коробку з довшим інтервалом, помилка повертає на початок. Так факти переходять у довгу памʼять.
 */
export default function ReviewPage() {
  const { data, error, loading, reload } = useLoad(() => api.review(), []);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Record<Grade, number>>({ again: 0, hard: 0, good: 0, easy: 0 });
  const [gradeError, setGradeError] = useState<string | null>(null);

  const card = data?.cards[i];

  async function grade(g: Grade) {
    if (!card || busy) return;
    setBusy(true);
    setGradeError(null);
    try {
      await api.grade(card.id, g);
      setDone((d) => ({ ...d, [g]: d[g] + 1 }));
      setFlipped(false);
      setI((n) => n + 1);
    } catch (e) {
      setGradeError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, button')) return;
      if (e.key === ' ' && card) {
        e.preventDefault();
        setFlipped((f) => !f);
      }
      const g = GRADES.find((x) => x.key === e.key);
      if (g && flipped) void grade(g.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;

  const maxBox = Math.max(...data.boxes, 1);
  const reviewed = Object.values(done).reduce((s, n) => s + n, 0);

  return (
    <div className="narrow" style={{ margin: '0 auto' }}>
      <h1>Повторення</h1>
      <p className="muted">
        Картки з тем, які ви вже почали. Спершу згадайте відповідь, потім переверніть картку й чесно оцініть себе: від оцінки залежить, коли картка
        повернеться.
      </p>

      {card ? (
        <section aria-label="Поточна картка">
          <p className="small muted" style={{ textAlign: 'center' }}>
            Картка {i + 1} з {data.cards.length}
          </p>
          <FlipCard
            q={card.q}
            a={card.a}
            flipped={flipped}
            onFlip={() => setFlipped(!flipped)}
            meta={
              <>
                <Link href={`/topics/${card.topicId}`} onClick={(e) => e.stopPropagation()}>
                  {card.topicTitle}
                </Link>
                {card.isNew && <span className="badge">нова</span>}
                <span className="spacer" />
              </>
            }
          />
          {gradeError && <ErrorBox message={gradeError} />}
          {flipped ? (
            <div className="grades" role="group" aria-label="Наскільки легко згадали">
              {GRADES.map((g) => (
                <button key={g.id} type="button" className={`btn ${g.id === 'good' ? 'btn-primary' : ''}`} disabled={busy} onClick={() => grade(g.id)}>
                  {g.label}
                  <small style={g.id === 'good' ? { color: '#cdd6ee' } : undefined}>
                    {g.hint}, клавіша {g.key}
                  </small>
                </button>
              ))}
            </div>
          ) : (
            <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
              <button type="button" className="btn btn-primary" onClick={() => setFlipped(true)}>
                Показати відповідь
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="panel">
          <h2>{reviewed ? 'На сьогодні все' : 'Карток до повторення немає'}</h2>
          <p className="muted">
            {reviewed
              ? `Повторено ${reviewed}: згадали ${done.good + done.easy}, важко ${done.hard}, не згадали ${done.again}.`
              : data.counts.total
                ? 'Усі картки вже повторено вчасно. Нові зʼявляться, коли почнете наступні теми.'
                : 'Картки зʼявляться, щойно ви почнете першу тему.'}
            {data.nextDueAt && ` Наступне повторення: ${new Date(data.nextDueAt).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' })}.`}
          </p>
          <div className="row">
            <Link className="btn btn-primary" href="/">
              До карти навчання
            </Link>
            {reviewed > 0 && (
              <button
                className="btn"
                onClick={() => {
                  setI(0);
                  setDone({ again: 0, hard: 0, good: 0, easy: 0 });
                  void reload();
                }}
              >
                Перевірити, чи є ще
              </button>
            )}
          </div>
        </section>
      )}

      <section className="panel" style={{ marginTop: 24 }}>
        <h2>Як розподілені картки</h2>
        <p className="small muted">
          Коробки за інтервалом повторення. Чим правіше, тим міцніше факт закріпився. Вивчено (коробка 4 і далі): {data.counts.learned} з {data.counts.total}.
        </p>
        <div className="boxes" role="img" aria-label={`Картки по коробках: ${data.boxes.join(', ')}`}>
          {data.boxes.map((n, k) => (
            <div key={k} style={{ height: `${(n / maxBox) * 100}%` }} title={`${BOX_LABELS[k]}: ${n}`} />
          ))}
        </div>
        <div className="boxes-axis">
          {data.boxes.map((n, k) => (
            <span key={k}>
              {BOX_LABELS[k]}
              <br />
              {n}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}
