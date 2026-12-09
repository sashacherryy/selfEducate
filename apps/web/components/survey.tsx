'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  api,
  AREA_ORDER,
  type Area,
  type DiagnosticQuestion,
  type Format,
  type Goal,
  type Level,
  type Pace,
  type Purpose,
  type SelfLevel,
  type SurveyAnswers,
  type SurveyOptions,
} from '@/lib/api';
import { ErrorBox, Loading } from './ui';

type Step = keyof SurveyAnswers | 'review';
const ORDER: Step[] = ['packId', 'goal', 'technologies', 'areaLevels', 'currentLevel', 'targetLevel', 'pace', 'weeklyHours', 'formats', 'diagnostic', 'review'];

const GOALS: { id: Goal; label: string; description: string }[] = [
  { id: 'refresh', label: 'Освіжити й наздогнати', description: 'Швидко пройти все з основ, щоб згадати й підтягнути нове.' },
  { id: 'interview', label: 'Підготуватися до співбесіди', description: 'Більше теорії, порівнянь і запитань, які часто питають.' },
  { id: 'projects', label: 'Застосувати в проєктах', description: 'Акцент на практиці та розділі «Як застосувати в проєкті».' },
  { id: 'career', label: 'Вирости до наступного рівня', description: 'Послідовно закрити прогалини до цільового рівня.' },
];

const PACES: { id: Pace; label: string; description: string }[] = [
  { id: 'sprint', label: 'Спринт', description: 'Шпаргалка, обовʼязкові завдання, картки. Приблизно 60% часу.' },
  { id: 'steady', label: 'Рівномірно', description: 'Теорія, усі завдання, повторення. Базова оцінка часу.' },
  { id: 'deep', label: 'Глибоко', description: 'Усе, плюс експерименти з прикладами. Приблизно 150% часу.' },
];

const FORMATS: { id: Format; label: string; description: string }[] = [
  { id: 'practice', label: 'Задачі з кодом', description: 'Пишу код і одразу бачу тести.' },
  { id: 'visual', label: 'Схеми й діаграми', description: 'Потоки запитів, життєві цикли, схеми БД.' },
  { id: 'theory', label: 'Короткий текст', description: 'Стисла теорія з прикладами.' },
  { id: 'cards', label: 'Картки повторення', description: 'Інтервальне повторення ключових фактів.' },
];

const SELF_LEVELS: SelfLevel[] = ['none', 'intern', 'junior', 'middle', 'senior'];

interface Props {
  purpose: Purpose;
  /** Початкові значення (поточний профіль при зміні цілі). */
  defaults?: Partial<SurveyAnswers>;
  submitLabel: string;
  onSubmit: (answers: SurveyAnswers) => Promise<void>;
}

/** Ті самі правила, що й на сервері: питання для областей, де рівень від junior, по N на область. */
function diagnosticsFor(questions: DiagnosticQuestion[], levels: Partial<Record<Area, SelfLevel>>, perArea: number, order: Level[]) {
  const out: DiagnosticQuestion[] = [];
  for (const area of AREA_ORDER) {
    const l = levels[area];
    if (!l || l === 'none' || order.indexOf(l) < 1) continue;
    out.push(...questions.filter((q) => q.area === area).slice(0, perArea));
  }
  return out;
}

/**
 * Детальне покрокове опитування. Після кожного кроку відповіді зберігаються на сервері як чернетка,
 * тож після перезавантаження сторінки опитування продовжується з першого незаповненого кроку.
 */
export function Survey({ purpose, defaults, submitLabel, onSubmit }: Props) {
  const [options, setOptions] = useState<SurveyOptions | null>(null);
  const [answers, setAnswers] = useState<Partial<SurveyAnswers>>({});
  const [step, setStep] = useState<Step>('packId');
  const [hours, setHours] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resumed, setResumed] = useState(false);

  const steps = useMemo(() => (options && options.packs.length === 1 ? ORDER.filter((s) => s !== 'packId') : ORDER), [options]);

  useEffect(() => {
    (async () => {
      try {
        const [opts, state] = await Promise.all([api.survey(), api.state()]);
        setOptions(opts);
        const draft = state.draft?.purpose === purpose ? state.draft.answers : null;
        const initial: Partial<SurveyAnswers> = { ...(defaults ?? {}), ...(draft ?? {}) };
        if (opts.packs.length === 1) initial.packId = opts.packs[0]!.id;
        setAnswers(initial);
        setHours(initial.weeklyHours ? String(initial.weeklyHours) : '');
        if (draft && Object.keys(draft).length > 1) {
          setStep(ORDER.find((s) => s !== 'packId' && s !== 'review' && draft[s] === undefined) ?? 'review');
          setResumed(true);
        } else {
          setStep(opts.packs.length === 1 ? 'goal' : 'packId');
        }
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purpose]);

  if (error && !options) return <ErrorBox message={error} />;
  if (!options) return <Loading />;

  const index = steps.indexOf(step);
  const pack = options.packs.find((p) => p.id === answers.packId) ?? options.packs[0]!;
  const levelOrder = options.levels.map((l) => l.id);
  const levelIdx = (l?: Level) => (l ? levelOrder.indexOf(l) : -1);
  const levelLabel = (l?: SelfLevel) => (l === 'none' ? 'Не знайомий' : (options.levels.find((x) => x.id === l)?.label ?? '—'));
  const areaLabel = (a: Area) => options.areas.find((x) => x.id === a)?.label ?? a;
  const chosenTech = new Set(answers.technologies ?? []);
  const relevantAreas = AREA_ORDER.filter((a) => pack.technologies.some((t) => t.area === a && chosenTech.has(t.tag)));
  const diagnostics = diagnosticsFor(pack.diagnostics, answers.areaLevels ?? {}, options.diagnosticPerArea, levelOrder);

  const back = () => setStep(steps[Math.max(0, index - 1)]!);

  async function next(patch: Partial<SurveyAnswers>) {
    setError(null);
    const merged: Partial<SurveyAnswers> = { ...answers, ...patch };
    if (merged.targetLevel && merged.currentLevel && levelIdx(merged.targetLevel) < levelIdx(merged.currentLevel)) delete merged.targetLevel;
    setBusy(true);
    try {
      const saved = await api.saveDraft(purpose, merged);
      // Сервер повертає лише узгоджені відповіді; решту (вже введене, але ще не підтверджене) лишаємо локально.
      setAnswers({ ...merged, ...saved.answers });
      setStep(steps[Math.min(index + 1, steps.length - 1)]!);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const missing = steps.find((s) => s !== 'review' && answers[s as keyof SurveyAnswers] === undefined);
    if (missing) {
      setError('Не всі відповіді заповнені. Повертаю до пропущеного кроку.');
      setStep(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(answers as SurveyAnswers);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const radio = (name: string, id: string, label: string, checked: boolean, onChange: () => void, description?: string) => (
    <label key={id} className={`option ${checked ? 'checked' : ''}`}>
      <input type="radio" name={name} value={id} checked={checked} onChange={onChange} />
      <span>
        {label}
        {description && <div className="desc">{description}</div>}
      </span>
    </label>
  );
  const check = (id: string, label: string, checked: boolean, onChange: () => void, description?: ReactNode) => (
    <label key={id} className={`option ${checked ? 'checked' : ''}`}>
      <input type="checkbox" value={id} checked={checked} onChange={onChange} />
      <span>
        {label}
        {description && <div className="desc">{description}</div>}
      </span>
    </label>
  );

  return (
    <div className="panel survey" aria-live="polite">
      <div className="survey-progress" aria-hidden="true">
        {steps.map((s, i) => (
          <span key={s} className={i <= index ? 'on' : ''} />
        ))}
      </div>
      <p className="small muted">
        Крок {index + 1} з {steps.length}
        {resumed && step !== 'review' && '. Продовжуємо з місця, де ви зупинились.'}
      </p>
      {error && <ErrorBox message={error} />}

      {step === 'packId' && (
        <StepForm title="Що ви хочете вивчати?" canGo={Boolean(answers.packId)} busy={busy} onNext={() => next({ packId: answers.packId })}>
          <div className="options">
            {options.packs.map((p) => radio('pack', p.id, p.title, answers.packId === p.id, () => setAnswers({ ...answers, packId: p.id }), p.description))}
          </div>
        </StepForm>
      )}

      {step === 'goal' && (
        <StepForm
          title="Навіщо ви вчитеся зараз?"
          hint="Від цього залежить, на чому план робить акцент."
          canGo={Boolean(answers.goal)}
          busy={busy}
          onBack={index > 0 ? back : undefined}
          onNext={() => next({ goal: answers.goal })}
        >
          <div className="options cols">{GOALS.map((g) => radio('goal', g.id, g.label, answers.goal === g.id, () => setAnswers({ ...answers, goal: g.id }), g.description))}</div>
        </StepForm>
      )}

      {step === 'technologies' && (
        <StepForm
          title="Які технології входять у ваш стек?"
          hint="План збере теми для них, а також базові теми, на які вони спираються."
          canGo={(answers.technologies?.length ?? 0) > 0}
          busy={busy}
          onBack={back}
          onNext={() => next({ technologies: answers.technologies })}
          extra={
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setAnswers({ ...answers, technologies: chosenTech.size === pack.technologies.length ? [] : pack.technologies.map((t) => t.tag) })}
            >
              {chosenTech.size === pack.technologies.length ? 'Зняти все' : 'Обрати весь фулстек'}
            </button>
          }
        >
          {AREA_ORDER.filter((a) => pack.technologies.some((t) => t.area === a)).map((a) => (
            <div key={a} className={`tech-group area-${a}`}>
              <h3>
                <span className="line-dot" aria-hidden="true" />
                {areaLabel(a)}
              </h3>
              <div className="options cols">
                {pack.technologies
                  .filter((t) => t.area === a)
                  .map((t) => {
                    const on = chosenTech.has(t.tag);
                    const list = answers.technologies ?? [];
                    return check(
                      t.tag,
                      t.label,
                      on,
                      () => setAnswers({ ...answers, technologies: on ? list.filter((x) => x !== t.tag) : [...list, t.tag] }),
                      <>
                        {t.description && <>{t.description}. </>}
                        Тем: {t.topics}
                      </>,
                    );
                  })}
              </div>
            </div>
          ))}
        </StepForm>
      )}

      {step === 'areaLevels' && (
        <StepForm
          title="Як ви оцінюєте себе в кожній області?"
          hint="Чесна оцінка допомагає: знайомі теми підуть у режимі швидкого повторення, а для областей від Junior буде кілька перевірочних запитань."
          canGo={relevantAreas.every((a) => answers.areaLevels?.[a] !== undefined)}
          busy={busy}
          onBack={back}
          onNext={() => next({ areaLevels: Object.fromEntries(relevantAreas.map((a) => [a, answers.areaLevels![a]!])) })}
        >
          <div className="scale" role="table" aria-label="Самооцінка за областями">
            <span className="head-spacer" />
            {SELF_LEVELS.map((l) => (
              <span key={l} className="head">
                {levelLabel(l)}
              </span>
            ))}
            {relevantAreas.map((a) => (
              <div key={a} role="radiogroup" aria-label={areaLabel(a)} className={`area-${a}`} style={{ display: 'contents' }}>
                <span className="name">
                  <span className="line-dot" aria-hidden="true" />
                  {areaLabel(a)}
                </span>
                {SELF_LEVELS.map((l) => {
                  const on = answers.areaLevels?.[a] === l;
                  return (
                    <label key={l} className={on ? 'checked' : undefined} title={levelLabel(l)}>
                      <input
                        type="radio"
                        name={`area-${a}`}
                        aria-label={`${areaLabel(a)}: ${levelLabel(l)}`}
                        checked={on}
                        onChange={() => setAnswers({ ...answers, areaLevels: { ...(answers.areaLevels ?? {}), [a]: l } })}
                      />
                    </label>
                  );
                })}
              </div>
            ))}
          </div>
        </StepForm>
      )}

      {step === 'currentLevel' && (
        <StepForm
          title="З якого рівня почати план?"
          hint="Якщо оберете Intern, план почнеться з самих основ. Теми, які ви вже знаєте, підуть у режимі швидкого повторення: шпаргалка, обовʼязкові завдання, картки."
          canGo={Boolean(answers.currentLevel)}
          busy={busy}
          onBack={back}
          onNext={() => next({ currentLevel: answers.currentLevel })}
        >
          <div className="options">
            {options.levels.map((l) => radio('current', l.id, l.label, answers.currentLevel === l.id, () => setAnswers({ ...answers, currentLevel: l.id })))}
          </div>
        </StepForm>
      )}

      {step === 'targetLevel' && (
        <StepForm
          title="До якого рівня дійти?"
          hint="План охопить теми від стартового до цільового рівня."
          canGo={Boolean(answers.targetLevel)}
          busy={busy}
          onBack={back}
          onNext={() => next({ targetLevel: answers.targetLevel })}
        >
          <div className="options">
            {options.levels
              .filter((l) => levelIdx(l.id) >= levelIdx(answers.currentLevel))
              .map((l) => radio('target', l.id, l.label, answers.targetLevel === l.id, () => setAnswers({ ...answers, targetLevel: l.id })))}
          </div>
        </StepForm>
      )}

      {step === 'pace' && (
        <StepForm title="У якому темпі?" canGo={Boolean(answers.pace)} busy={busy} onBack={back} onNext={() => next({ pace: answers.pace })}>
          <div className="options cols">{PACES.map((p) => radio('pace', p.id, p.label, answers.pace === p.id, () => setAnswers({ ...answers, pace: p.id }), p.description))}</div>
        </StepForm>
      )}

      {step === 'weeklyHours' && (
        <StepForm
          title="Скільки годин на тиждень?"
          hint="За цим числом план розбивається на тижні. Можна лишити порожнім: тоді рахуємо 6 годин."
          canGo={hours.trim() === '' || /^\d+$/.test(hours.trim())}
          busy={busy}
          onBack={back}
          onNext={() => {
            const n = hours.trim() === '' ? null : Number(hours);
            if (n !== null && (n < 1 || n > 80)) {
              setError('Введіть число від 1 до 80 або залиште порожнім.');
              return;
            }
            void next({ weeklyHours: n });
          }}
        >
          <label className="row">
            <span>Годин на тиждень</span>
            <input type="number" min={1} max={80} value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Годин на тиждень" style={{ width: 120 }} />
          </label>
        </StepForm>
      )}

      {step === 'formats' && (
        <StepForm
          title="Як вам легше запамʼятовувати?"
          hint="Можна обрати кілька. Від вибору залежить, що теми показують першим."
          canGo
          busy={busy}
          onBack={back}
          onNext={() => next({ formats: answers.formats ?? [] })}
        >
          <div className="options cols">
            {FORMATS.map((f) => {
              const list = answers.formats ?? [];
              const on = list.includes(f.id);
              return check(f.id, f.label, on, () => setAnswers({ ...answers, formats: on ? list.filter((x) => x !== f.id) : [...list, f.id] }), f.description);
            })}
          </div>
        </StepForm>
      )}

      {step === 'diagnostic' && (
        <Diagnostic
          questions={diagnostics}
          areaLabel={areaLabel}
          initial={answers.diagnostic ?? {}}
          busy={busy}
          onBack={back}
          onSkip={() => next({ diagnostic: null })}
          onNext={(d) => next({ diagnostic: d })}
        />
      )}

      {step === 'review' && (
        <div className="stack">
          <h2>Перевірте відповіді</h2>
          <dl className="summary-list">
            {options.packs.length > 1 && (
              <>
                <dt>Напрям</dt>
                <dd>{pack.title}</dd>
              </>
            )}
            <dt>Мета</dt>
            <dd>{GOALS.find((g) => g.id === answers.goal)?.label ?? '—'}</dd>
            <dt>Технології</dt>
            <dd>{(answers.technologies ?? []).map((t) => pack.technologies.find((x) => x.tag === t)?.label ?? t).join(', ') || '—'}</dd>
            <dt>Самооцінка</dt>
            <dd>
              {relevantAreas.map((a) => `${areaLabel(a)}: ${levelLabel(answers.areaLevels?.[a])}`).join('; ') || '—'}
            </dd>
            <dt>Рівні</dt>
            <dd>
              {levelLabel(answers.currentLevel)} до {levelLabel(answers.targetLevel)}
            </dd>
            <dt>Темп</dt>
            <dd>
              {PACES.find((p) => p.id === answers.pace)?.label ?? '—'}, {answers.weeklyHours ?? 6} год на тиждень
            </dd>
            <dt>Формати</dt>
            <dd>{(answers.formats ?? []).map((f) => FORMATS.find((x) => x.id === f)?.label).join(', ') || 'без переваг'}</dd>
            <dt>Перевірка</dt>
            <dd>
              {answers.diagnostic === null
                ? 'пропущено'
                : diagnostics.length
                  ? `${diagnostics.filter((q) => answers.diagnostic?.[q.id] !== undefined).length} відповідей`
                  : 'не потрібна'}
            </dd>
          </dl>
          <div className="row">
            <button className="btn" onClick={back} disabled={busy}>
              Назад
            </button>
            <button className="btn btn-primary" onClick={submit} disabled={busy}>
              {busy ? 'Складаю план…' : submitLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Diagnostic(props: {
  questions: DiagnosticQuestion[];
  areaLabel: (a: Area) => string;
  initial: Record<string, number>;
  busy: boolean;
  onBack: () => void;
  onSkip: () => void;
  onNext: (d: Record<string, number>) => void;
}) {
  const [given, setGiven] = useState<Record<string, number>>(props.initial);
  if (props.questions.length === 0) {
    return (
      <StepForm
        title="Перевірка знань не потрібна"
        hint="Ви почнете з основ у всіх обраних областях, тож план і так пройде все по черзі."
        canGo
        busy={props.busy}
        onBack={props.onBack}
        onNext={() => props.onNext({})}
      >
        {null}
      </StepForm>
    );
  }
  const all = props.questions.every((q) => given[q.id] !== undefined);
  return (
    <StepForm
      title="Кілька перевірочних запитань"
      hint="Для областей, де ви оцінили себе від Junior. Помилка тут не страшна: просто ці теми підуть повноцінно, без швидкого режиму."
      canGo={all}
      busy={props.busy}
      onBack={props.onBack}
      onNext={() => props.onNext(given)}
      extra={
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onSkip} disabled={props.busy}>
          Пропустити перевірку
        </button>
      }
    >
      <div className="stack">
        {props.questions.map((q, n) => (
          <fieldset key={q.id} style={{ border: 0, padding: 0, margin: '0 0 12px' }} className={`area-${q.area}`}>
            <legend style={{ fontWeight: 600, marginBottom: 8 }}>
              <span className="badge badge-line" style={{ marginRight: 8 }}>
                {props.areaLabel(q.area)}
              </span>
              {n + 1}. {q.question}
            </legend>
            <div className="options">
              {q.options.map((o, i) => (
                <label key={i} className={`option ${given[q.id] === i ? 'checked' : ''}`}>
                  <input type="radio" name={q.id} checked={given[q.id] === i} onChange={() => setGiven({ ...given, [q.id]: i })} />
                  <span>{o}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </StepForm>
  );
}

function StepForm(props: {
  title: string;
  hint?: string;
  canGo: boolean;
  busy: boolean;
  onBack?: () => void;
  onNext: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (props.canGo && !props.busy) props.onNext();
      }}
    >
      <h2>{props.title}</h2>
      {props.hint && <p className="muted">{props.hint}</p>}
      {props.children}
      <div className="row" style={{ marginTop: 18 }}>
        {props.onBack && (
          <button type="button" className="btn" onClick={props.onBack} disabled={props.busy}>
            Назад
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={!props.canGo || props.busy}>
          Далі
        </button>
        <span className="spacer" />
        {props.extra}
      </div>
    </form>
  );
}
