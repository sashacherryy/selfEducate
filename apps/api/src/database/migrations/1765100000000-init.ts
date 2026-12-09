import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Початкова схема. Міграції пишуться вручну SQL-ом — так схема прозора і не залежить від автогенерації. */
export class Init1765100000000 implements MigrationInterface {
  name = 'Init1765100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE profile (
        id            int PRIMARY KEY CHECK (id = 1),
        pack_id       text NOT NULL,
        current_level text NOT NULL CHECK (current_level IN ('intern', 'junior', 'middle', 'senior')),
        target_level  text NOT NULL CHECK (target_level IN ('intern', 'junior', 'middle', 'senior')),
        interests     jsonb NOT NULL DEFAULT '[]'::jsonb,
        weekly_hours  int CHECK (weekly_hours BETWEEN 1 AND 80),
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE survey_draft (
        id         int PRIMARY KEY CHECK (id = 1),
        purpose    text NOT NULL CHECK (purpose IN ('onboarding', 'goal-change')),
        answers    jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE roadmap (
        id           serial PRIMARY KEY,
        pack_id      text NOT NULL,
        content_hash text NOT NULL,
        params       jsonb NOT NULL,
        active       boolean NOT NULL DEFAULT true,
        created_at   timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX roadmap_single_active ON roadmap (active) WHERE active;
      CREATE TABLE roadmap_item (
        roadmap_id int NOT NULL REFERENCES roadmap(id) ON DELETE CASCADE,
        position   int NOT NULL,
        topic_id   text NOT NULL,
        level      text NOT NULL,
        optional   boolean NOT NULL DEFAULT false,
        reason     text NOT NULL,
        PRIMARY KEY (roadmap_id, position)
      );
      CREATE TABLE topic_progress (
        topic_id       text PRIMARY KEY,
        theory_read_at timestamptz,
        started_at     timestamptz,
        completed_at   timestamptz
      );
      CREATE TABLE task_progress (
        topic_id    text NOT NULL,
        task_id     text NOT NULL,
        status      text NOT NULL CHECK (status IN ('pending', 'passed', 'failed')),
        attempts    int NOT NULL DEFAULT 0,
        last_answer text,
        updated_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (topic_id, task_id)
      );
      CREATE TABLE attempt (
        id         serial PRIMARY KEY,
        topic_id   text NOT NULL,
        task_id    text NOT NULL,
        passed     boolean NOT NULL,
        details    text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX attempt_task ON attempt (topic_id, task_id);
      CREATE TABLE code_draft (
        topic_id   text NOT NULL,
        task_id    text NOT NULL,
        code       text NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (topic_id, task_id)
      );
      CREATE TABLE session (
        id         int PRIMARY KEY CHECK (id = 1),
        topic_id   text,
        task_id    text,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE IF EXISTS session, code_draft, attempt, task_progress, topic_progress, roadmap_item, roadmap, survey_draft, profile;
    `);
  }
}
