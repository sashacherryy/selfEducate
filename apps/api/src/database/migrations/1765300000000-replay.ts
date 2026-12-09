import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Повторне проходження тем: номер проходження, seed для перемішування, найкращий результат, історія спроб. */
export class Replay1765300000000 implements MigrationInterface {
  name = 'Replay1765300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE topic_progress
        ADD COLUMN run int NOT NULL DEFAULT 1 CHECK (run >= 1),
        ADD COLUMN seed int NOT NULL DEFAULT 0,
        ADD COLUMN best_passed int NOT NULL DEFAULT 0,
        ADD COLUMN completions int NOT NULL DEFAULT 0;
      UPDATE topic_progress tp SET
        completions = CASE WHEN completed_at IS NULL THEN 0 ELSE 1 END,
        best_passed = (SELECT count(*) FROM task_progress t WHERE t.topic_id = tp.topic_id AND t.status = 'passed');
      ALTER TABLE attempt ADD COLUMN run int NOT NULL DEFAULT 1;
      CREATE INDEX attempt_topic_run ON attempt (topic_id, run);
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX attempt_topic_run;
      ALTER TABLE attempt DROP COLUMN run;
      ALTER TABLE topic_progress DROP COLUMN run, DROP COLUMN seed, DROP COLUMN best_passed, DROP COLUMN completions;
    `);
  }
}
