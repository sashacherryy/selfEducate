'use client';

import { useState } from 'react';

/** Картка, що перевертається: спершу спробуйте згадати відповідь, потім перевірте себе. */
export function FlipCard({ q, a, meta, flipped, onFlip }: { q: string; a: string; meta?: React.ReactNode; flipped: boolean; onFlip: () => void }) {
  return (
    <div className="flash">
      <div
        className={`flash-card ${flipped ? 'flipped' : ''}`}
        role="button"
        tabIndex={0}
        aria-pressed={flipped}
        aria-label={flipped ? 'Показати запитання' : 'Показати відповідь'}
        onClick={onFlip}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onFlip();
          }
        }}
      >
        <div className="flash-face front" aria-hidden={flipped}>
          <div className="which">{meta}Запитання</div>
          <div className="text">{q}</div>
          <div className="small muted">Пробіл або клік, щоб перевернути</div>
        </div>
        <div className="flash-face back" aria-hidden={!flipped}>
          <div className="which">{meta}Відповідь</div>
          <div className="text">{a}</div>
        </div>
      </div>
    </div>
  );
}

/** Колода карток теми для самоперевірки після теорії (без оцінок; інтервали — на сторінці «Повторення»). */
export function TopicDeck({ cards }: { cards: { id: string; q: string; a: string }[] }) {
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[i];
  if (!card) return null;
  const go = (n: number) => {
    setFlipped(false);
    setI((n + cards.length) % cards.length);
  };
  return (
    <div className="stack">
      <FlipCard q={card.q} a={card.a} flipped={flipped} onFlip={() => setFlipped(!flipped)} />
      <div className="row" style={{ justifyContent: 'center' }}>
        <button type="button" className="btn btn-sm" onClick={() => go(i - 1)}>
          Попередня
        </button>
        <span className="small muted">
          {i + 1} з {cards.length}
        </span>
        <button type="button" className="btn btn-sm" onClick={() => go(i + 1)}>
          Наступна
        </button>
      </div>
    </div>
  );
}
