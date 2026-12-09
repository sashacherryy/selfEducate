'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Survey } from '@/components/survey';
import { Loading } from '@/components/ui';
import { api } from '@/lib/api';

export default function OnboardingPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api
      .state()
      .then((s) => (s.profile ? router.replace('/') : setReady(true)))
      .catch(() => setReady(true));
  }, [router]);

  if (!ready) return <Loading />;
  return (
    <>
      <div className="survey">
        <h1>Складімо ваш план навчання</h1>
        <p className="muted">
          Десять коротких кроків: мета, стек, самооцінка, темп і кілька перевірочних запитань. Кожна відповідь зберігається одразу, тож можна
          закрити вкладку й продовжити пізніше.
        </p>
      </div>
      <Survey
        purpose="onboarding"
        submitLabel="Скласти план"
        onSubmit={async (answers) => {
          await api.completeSurvey(answers);
          router.replace('/');
        }}
      />
    </>
  );
}
