import { BadRequestException, Injectable } from '@nestjs/common';
import { schedule, topicCards, type Grade } from '../core/cards.js';
import { StoreService } from '../database/store.js';
import { ContentService } from './content.service.js';

/** Скільки карток показувати за одну сесію повторення. */
export const SESSION_SIZE = 20;

/**
 * Інтервальне повторення: картки стають доступними, щойно тему почато (прочитано теорію
 * або зроблено спробу). Нові картки показуються після тих, що вже настав час повторити.
 */
@Injectable()
export class ReviewService {
  constructor(
    private readonly stores: StoreService,
    private readonly content: ContentService,
  ) {}

  private async available() {
    const store = this.stores.store;
    const started = (await store.allTopicProgress()).filter((t) => t.startedAt || t.theoryReadAt).map((t) => t.topicId);
    const states = await store.cardStates();
    const cards = started.flatMap((topicId) => {
      const topic = this.content.topic(topicId);
      return topic ? topicCards(topic).map((c) => ({ ...c, topicId: topic.id, topicTitle: topic.title, state: states.get(c.id) ?? null })) : [];
    });
    return cards;
  }

  async due() {
    const now = Date.now();
    const cards = await this.available();
    const dueCards = cards.filter((c) => c.state && new Date(c.state.dueAt).getTime() <= now);
    const fresh = cards.filter((c) => !c.state);
    const session = [...dueCards.sort((a, b) => a.state!.dueAt.localeCompare(b.state!.dueAt)), ...fresh].slice(0, SESSION_SIZE);
    const boxes = [0, 0, 0, 0, 0, 0, 0];
    for (const c of cards) boxes[c.state?.box ?? 0]!++;
    const nextDue = cards
      .filter((c) => c.state && new Date(c.state.dueAt).getTime() > now)
      .map((c) => c.state!.dueAt)
      .sort()[0];
    return {
      cards: session.map((c) => ({ id: c.id, q: c.q, a: c.a, topicId: c.topicId, topicTitle: c.topicTitle, box: c.state?.box ?? 0, isNew: !c.state })),
      counts: { due: dueCards.length, fresh: fresh.length, total: cards.length, learned: cards.filter((c) => (c.state?.box ?? 0) >= 4).length },
      boxes,
      nextDueAt: nextDue ?? null,
    };
  }

  async grade(cardId: string, grade: Grade) {
    const topicId = cardId.split(':')[0]!;
    const topic = this.content.topic(topicId);
    if (!topic || !topicCards(topic).some((c) => c.id === cardId)) throw new BadRequestException('Невідома картка');
    const store = this.stores.store;
    const prev = (await store.cardStates()).get(cardId) ?? null;
    const next = schedule(prev, grade);
    await store.saveCardReview(cardId, topicId, next, grade);
    return { cardId, box: next.box, dueAt: next.dueAt.toISOString() };
  }
}
