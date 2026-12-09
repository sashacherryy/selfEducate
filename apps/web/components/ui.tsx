import type { Area } from '../lib/api';

export function ProgressBar({ value, total, label }: { value: number; total: number; label?: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={value} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Складність 1–5 як п'ять сходинок. */
export function Difficulty({ value }: { value: number }) {
  return (
    <span className="difficulty" role="img" aria-label={`Складність ${value} з 5`} title={`Складність ${value} з 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= value ? 'on' : undefined} />
      ))}
    </span>
  );
}

export function AreaBadge({ area, label }: { area: Area; label: string }) {
  return (
    <span className={`badge badge-line area-${area}`}>
      <span className="line-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

export function Loading() {
  return <p className="muted">Завантаження…</p>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-bad" role="alert">
      {message}
      {onRetry && (
        <>
          {' '}
          <button className="btn btn-ghost btn-sm" onClick={onRetry}>
            Спробувати ще раз
          </button>
        </>
      )}
    </div>
  );
}

export function hoursLabel(h: number): string {
  const v = Math.round(h * 10) / 10;
  return `${String(v).replace('.', ',')} год`;
}
