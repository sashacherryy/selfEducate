'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Survey } from '@/components/survey';
import { ErrorBox, Loading } from '@/components/ui';
import { api, type GoalReport, type Profile } from '@/lib/api';

export default function GoalPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [report, setReport] = useState<GoalReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .state()
      .then((s) => (s.profile ? setProfile(s.profile) : router.replace('/onboarding')))
      .catch((e) => setError((e as Error).message));
  }, [router]);

  if (error) return <ErrorBox message={error} />;
  if (!profile) return <Loading />;

  if (report) {
    return (
      <div className="panel stack narrow">
        <h1>Ціль оновлено</h1>
        <p>План перебудовано. Пройдені теми й завдання збережено.</p>
        {report.keptDone.length > 0 && <p>Пройдені теми в новому плані: {report.keptDone.length}</p>}
        {report.outsideRoadmap.length > 0 && <p>Пройдені теми поза новим планом (прогрес збережено): {report.outsideRoadmap.join(', ')}</p>}
        {report.newTopics.length > 0 && <p>Нові теми: {report.newTopics.join(', ')}</p>}
        <Link className="btn btn-primary" href="/">
          До карти навчання
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="survey">
        <h1>Зміна цілі навчання</h1>
        <p className="muted">Пройдені теми й завдання збережуться: прогрес привʼязаний до тем, а не до плану.</p>
      </div>
      <Survey
        purpose="goal-change"
        defaults={profile}
        submitLabel="Застосувати нову ціль"
        onSubmit={async (answers) => setReport(await api.changeGoal(answers))}
      />
      <button
        className="btn btn-ghost"
        onClick={async () => {
          await api.clearDraft();
          router.push('/');
        }}
      >
        Скасувати
      </button>
    </>
  );
}
