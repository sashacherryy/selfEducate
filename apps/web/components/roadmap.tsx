'use client';

import Link from 'next/link';
import { Fragment } from 'react';
import { AREA_ORDER, AREA_SHORT, STATE_LABEL, type Area, type RoadmapEntry, type RoadmapView } from '@/lib/api';
import { hoursLabel, ProgressBar } from './ui';

const COL = 46;
const LANE = 46;
const LEFT = 112;
const TOP = 34;

const topicHref = (e: RoadmapEntry) => `/topics/${e.topicId}`;

/**
 * Карта навчання як схема метро: кожна область — своя лінія, теми — станції в порядку проходження.
 * Колір лінії повторюється на сторінці теми й у картках, тому область впізнається з першого погляду.
 */
export function MetroMap({ roadmap }: { roadmap: RoadmapView }) {
  const lanes = AREA_ORDER.filter((a) => roadmap.entries.some((e) => e.area === a));
  const laneY = (a: Area) => TOP + lanes.indexOf(a) * LANE + LANE / 2;
  const x = (e: RoadmapEntry) => LEFT + (e.position - 1) * COL + COL / 2;
  const width = LEFT + roadmap.entries.length * COL + 16;
  const height = TOP + lanes.length * LANE + 8;
  const nextId = roadmap.next?.topicId;

  const weekStarts = roadmap.entries.filter((e, i) => i === 0 || roadmap.entries[i - 1]!.week !== e.week);

  return (
    <div className="metro">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Карта навчання за областями">
        {weekStarts.map((e) => (
          <g key={`w${e.week}`}>
            <line x1={x(e) - COL / 2} x2={x(e) - COL / 2} y1={14} y2={height - 4} stroke="#d8dee8" strokeDasharray="3 4" />
            <text className="week-label" x={x(e) - COL / 2 + 4} y={22}>
              Тиждень {e.week}
            </text>
          </g>
        ))}
        {lanes.map((a) => {
          const stops = roadmap.entries.filter((e) => e.area === a);
          const y = laneY(a);
          return (
            <g key={a} className={`area-${a}`}>
              <text className="lane-label" x={8} y={y + 4}>
                {AREA_SHORT[a]}
              </text>
              <line x1={x(stops[0]!)} x2={x(stops[stops.length - 1]!)} y1={y} y2={y} stroke={`var(--line-${a})`} strokeWidth={6} strokeLinecap="round" opacity={0.85} />
            </g>
          );
        })}
        {/* Переходи між лініями: тонкі звʼязки сусідніх станцій різних областей. */}
        {roadmap.entries.slice(1).map((e, i) => {
          const prev = roadmap.entries[i]!;
          if (prev.area === e.area) return null;
          return <path key={`t${e.topicId}`} d={`M${x(prev)},${laneY(prev.area)} L${x(e)},${laneY(e.area)}`} stroke="#b7c0cf" strokeWidth={1.5} fill="none" />;
        })}
        {roadmap.entries.map((e) => {
          const done = e.state === 'done';
          const next = e.topicId === nextId;
          const cx = x(e);
          const cy = laneY(e.area);
          return (
            <Link key={e.topicId} href={topicHref(e)} aria-label={`${e.position}. ${e.title}, ${STATE_LABEL[e.state]}`}>
              <title>{`${e.position}. ${e.title} — ${STATE_LABEL[e.state]}, ${e.passed}/${e.total}`}</title>
              {next && <circle cx={cx} cy={cy} r={17} fill="none" stroke="var(--focus)" strokeWidth={2.5} />}
              <circle
                cx={cx}
                cy={cy}
                r={12}
                fill={done ? `var(--line-${e.area})` : '#fff'}
                stroke={`var(--line-${e.area})`}
                strokeWidth={4}
                strokeDasharray={e.optional ? '4 3' : undefined}
                opacity={e.state === 'locked' ? 0.55 : 1}
              />
              <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill={done ? '#fff' : 'var(--ink)'}>
                {e.position}
              </text>
            </Link>
          );
        })}
      </svg>
      <div className="metro-legend">
        <span>
          <i className="legend-swatch done" /> пройдено
        </span>
        <span>
          <i className="legend-swatch" /> попереду
        </span>
        <span>
          <i className="legend-swatch next" /> наступна станція
        </span>
        <span>
          <i className="legend-swatch" style={{ borderStyle: 'dashed' }} /> необовʼязкова (нижче вашого рівня)
        </span>
      </div>
    </div>
  );
}

/** Детальний маршрут: станції з тижнями, статусом, оцінкою годин і причиною потрапляння в план. */
export function RouteList({ roadmap }: { roadmap: RoadmapView }) {
  const nextId = roadmap.next?.topicId;
  return (
    <ol className="route" aria-label="Маршрут по темах">
      {roadmap.entries.map((e, i) => {
        const newWeek = i === 0 || roadmap.entries[i - 1]!.week !== e.week;
        const current = e.topicId === nextId;
        return (
          <Fragment key={e.topicId}>
            {newWeek && (
              <li className="week-divider" aria-hidden="true">
                Тиждень {e.week}
              </li>
            )}
            <li className={`area-${e.area} ${e.state === 'done' ? 'done' : ''} ${current ? 'current' : ''} ${e.state === 'locked' ? 'locked' : ''}`}>
              <span className="stop" aria-hidden="true" />
              <div>
                <Link href={topicHref(e)} className="title">
                  {e.position}. {e.title}
                </Link>
                <div className="meta small">
                  <span className="badge badge-line">{e.areaLabel}</span>
                  <span className="badge">{e.levelLabel}</span>
                  {e.fastTrack && <span className="badge badge-ok">швидке повторення</span>}
                  {e.optional && <span className="badge">необовʼязкова</span>}
                  <span className="muted">{hoursLabel(e.hours)}</span>
                </div>
                <details className="small" style={{ marginTop: 4 }}>
                  <summary>Чому ця тема тут</summary>
                  <p className="muted" style={{ margin: 0 }}>
                    {e.reason}
                  </p>
                </details>
                {e.state === 'locked' && e.blockedBy.length > 0 && <div className="small muted">Спершу: {e.blockedBy.join(', ')}</div>}
              </div>
              <div className="right">
                <span className={`badge ${e.state === 'done' ? 'badge-ok' : current ? 'badge-line' : ''}`}>{current && e.state !== 'done' ? 'Далі' : STATE_LABEL[e.state]}</span>
                <span className="small muted">
                  {e.passed}/{e.total}
                </span>
                <ProgressBar value={e.passed} total={e.total} label={`Прогрес теми ${e.title}`} />
              </div>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

/** Прогрес за областями: насичена смуга — пройдені теми, світла — зараховані завдання. */
export function AreaProgress({ roadmap }: { roadmap: RoadmapView }) {
  return (
    <div className="areas" role="list" aria-label="Прогрес за областями">
      {roadmap.areas.map((a) => {
        const topics = a.topics ? (a.done / a.topics) * 100 : 0;
        const tasks = a.tasksTotal ? (a.tasksPassed / a.tasksTotal) * 100 : 0;
        return (
          <div key={a.area} className={`area-row area-${a.area}`} role="listitem" aria-label={`${a.label}: тем ${a.done} з ${a.topics}, завдань ${a.tasksPassed} з ${a.tasksTotal}`}>
            <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="line-dot" aria-hidden="true" />
              {a.label}
            </span>
            <span className="bar" aria-hidden="true">
              <span className="tasks" style={{ width: `${tasks}%` }} />
              <span className="topics" style={{ width: `${topics}%` }} />
            </span>
            <span className="num">
              {a.done}/{a.topics}
            </span>
          </div>
        );
      })}
      <p className="small muted" style={{ margin: 0 }}>
        Темна частина смуги — пройдені теми, світла — зараховані завдання.
      </p>
    </div>
  );
}

/** Навантаження по тижнях: години кожної області складаються в стовпчик. */
export function WeekLoad({ roadmap }: { roadmap: RoadmapView }) {
  const weeks = new Map<number, Map<Area, number>>();
  for (const e of roadmap.entries) {
    const w = weeks.get(e.week) ?? new Map<Area, number>();
    w.set(e.area, (w.get(e.area) ?? 0) + e.hours);
    weeks.set(e.week, w);
  }
  const list = [...weeks.entries()].sort((a, b) => a[0] - b[0]);
  const max = Math.max(roadmap.weeklyHours, ...list.map(([, w]) => [...w.values()].reduce((s, h) => s + h, 0)));
  return (
    <div>
      <div className="week-chart" role="img" aria-label={`Навантаження: ${list.length} тижнів приблизно по ${roadmap.weeklyHours} годин`}>
        {list.map(([week, w]) => (
          <div className="col" key={week} title={`Тиждень ${week}: ${hoursLabel([...w.values()].reduce((s, h) => s + h, 0))}`}>
            {AREA_ORDER.filter((a) => w.has(a)).map((a) => (
              <div key={a} className={`seg area-${a}`} style={{ height: `${(w.get(a)! / max) * 82}px` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="week-chart-axis">
        <span>Тиждень 1</span>
        <span>Тиждень {list.length}</span>
      </div>
    </div>
  );
}
