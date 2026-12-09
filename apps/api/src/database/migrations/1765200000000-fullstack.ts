import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Фулстек-версія: детальне опитування, роудмапа з областями й тижнями, інтервальне повторення.
 * Старий профіль (простий формат опитування) несумісний — користувач проходить нове опитування;
 * прогрес тем і завдань при цьому зберігається.
 */
export class Fullstack1765200000000 implements MigrationInterface {
  name = 'Fullstack1765200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE profile RENAME COLUMN interests TO technologies;
      ALTER TABLE profile ADD COLUMN details jsonb NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE roadmap_item
        ADD COLUMN area text NOT NULL DEFAULT 'fundamentals',
        ADD COLUMN fast_track boolean NOT NULL DEFAULT false,
        ADD COLUMN hours real NOT NULL DEFAULT 0,
        ADD COLUMN week int NOT NULL DEFAULT 1;
      CREATE TABLE card_review (
        card_id    text PRIMARY KEY,
        topic_id   text NOT NULL,
        box        int NOT NULL DEFAULT 0 CHECK (box BETWEEN 0 AND 6),
        due_at     timestamptz NOT NULL,
        reviews    int NOT NULL DEFAULT 0,
        lapses     int NOT NULL DEFAULT 0,
        last_grade text CHECK (last_grade IN ('again', 'hard', 'good', 'easy')),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX card_review_due ON card_review (due_at);
      DELETE FROM survey_draft;
      DELETE FROM profile;
      UPDATE roadmap SET active = false WHERE active;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE card_review;
      ALTER TABLE roadmap_item DROP COLUMN area, DROP COLUMN fast_track, DROP COLUMN hours, DROP COLUMN week;
      ALTER TABLE profile DROP COLUMN details;
      ALTER TABLE profile RENAME COLUMN technologies TO interests;
    `);
  }
}
