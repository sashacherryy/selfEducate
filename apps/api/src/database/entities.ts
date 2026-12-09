import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Area } from '../core/domain/areas.js';
import type { Level } from '../core/domain/levels.js';
import type { RoadmapParams, SurveyAnswers, SurveyPurpose, TaskStatus } from '../core/domain/types.js';

/** Решта відповідей детального опитування (мета, самооцінка, темп, формати, діагностика). */
export type ProfileDetails = Pick<SurveyAnswers, 'goal' | 'areaLevels' | 'pace' | 'formats' | 'diagnostic'>;

/** Профіль єдиного локального користувача (id завжди 1). */
@Entity('profile')
export class ProfileEntity {
  @PrimaryColumn({ type: 'int' }) id: number;
  @Column({ name: 'pack_id', type: 'text' }) packId: string;
  @Column({ name: 'current_level', type: 'text' }) currentLevel: Level;
  @Column({ name: 'target_level', type: 'text' }) targetLevel: Level;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) technologies: string[];
  @Column({ name: 'weekly_hours', type: 'int', nullable: true }) weeklyHours: number | null;
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) details: Partial<ProfileDetails>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Чернетка опитування: зберігається після кожного кроку. */
@Entity('survey_draft')
export class SurveyDraftEntity {
  @PrimaryColumn({ type: 'int' }) id: number;
  @Column({ type: 'text' }) purpose: SurveyPurpose;
  @Column({ type: 'jsonb' }) answers: Partial<SurveyAnswers>;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('roadmap')
export class RoadmapEntity {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'pack_id', type: 'text' }) packId: string;
  @Column({ name: 'content_hash', type: 'text' }) contentHash: string;
  @Column({ type: 'jsonb' }) params: RoadmapParams;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('roadmap_item')
export class RoadmapItemEntity {
  @PrimaryColumn({ name: 'roadmap_id', type: 'int' }) roadmapId: number;
  @PrimaryColumn({ type: 'int' }) position: number;
  @Column({ name: 'topic_id', type: 'text' }) topicId: string;
  @Column({ type: 'text' }) level: Level;
  @Column({ type: 'boolean', default: false }) optional: boolean;
  @Column({ type: 'text' }) reason: string;
  @Column({ type: 'text' }) area: Area;
  @Column({ name: 'fast_track', type: 'boolean', default: false }) fastTrack: boolean;
  @Column({ type: 'real', default: 0 }) hours: number;
  @Column({ type: 'int', default: 1 }) week: number;
}

/** Прогрес привʼязаний до id теми, а не до роудмапи: так він переживає зміну цілі. */
@Entity('topic_progress')
export class TopicProgressEntity {
  @PrimaryColumn({ name: 'topic_id', type: 'text' }) topicId: string;
  @Column({ name: 'theory_read_at', type: 'timestamptz', nullable: true }) theoryReadAt: Date | null;
  @Column({ name: 'started_at', type: 'timestamptz', nullable: true }) startedAt: Date | null;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true }) completedAt: Date | null;
  @Column({ type: 'int', default: 1 }) run: number;
  @Column({ type: 'int', default: 0 }) seed: number;
  @Column({ name: 'best_passed', type: 'int', default: 0 }) bestPassed: number;
  @Column({ type: 'int', default: 0 }) completions: number;
}

@Entity('task_progress')
export class TaskProgressEntity {
  @PrimaryColumn({ name: 'topic_id', type: 'text' }) topicId: string;
  @PrimaryColumn({ name: 'task_id', type: 'text' }) taskId: string;
  @Column({ type: 'text' }) status: TaskStatus;
  @Column({ type: 'int', default: 0 }) attempts: number;
  @Column({ name: 'last_answer', type: 'text', nullable: true }) lastAnswer: string | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('attempt')
export class AttemptEntity {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'topic_id', type: 'text' }) topicId: string;
  @Column({ name: 'task_id', type: 'text' }) taskId: string;
  @Column({ type: 'boolean' }) passed: boolean;
  @Column({ type: 'text', nullable: true }) details: string | null;
  /** Номер проходження теми, у якому зроблено спробу: історія повторних проходжень. */
  @Column({ type: 'int', default: 1 }) run: number;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/** Останній збережений код із редактора — щоб перезавантаження сторінки нічого не губило. */
@Entity('code_draft')
export class CodeDraftEntity {
  @PrimaryColumn({ name: 'topic_id', type: 'text' }) topicId: string;
  @PrimaryColumn({ name: 'task_id', type: 'text' }) taskId: string;
  @Column({ type: 'text' }) code: string;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Закладка: де користувач зупинився (id завжди 1). */
@Entity('session')
export class SessionEntity {
  @PrimaryColumn({ type: 'int' }) id: number;
  @Column({ name: 'topic_id', type: 'text', nullable: true }) topicId: string | null;
  @Column({ name: 'task_id', type: 'text', nullable: true }) taskId: string | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Стан картки інтервального повторення. */
@Entity('card_review')
export class CardReviewEntity {
  @PrimaryColumn({ name: 'card_id', type: 'text' }) cardId: string;
  @Column({ name: 'topic_id', type: 'text' }) topicId: string;
  @Column({ type: 'int', default: 0 }) box: number;
  @Column({ name: 'due_at', type: 'timestamptz' }) dueAt: Date;
  @Column({ type: 'int', default: 0 }) reviews: number;
  @Column({ type: 'int', default: 0 }) lapses: number;
  @Column({ name: 'last_grade', type: 'text', nullable: true }) lastGrade: string | null;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

export const ENTITIES = [
  CardReviewEntity,
  ProfileEntity,
  SurveyDraftEntity,
  RoadmapEntity,
  RoadmapItemEntity,
  TopicProgressEntity,
  TaskProgressEntity,
  AttemptEntity,
  CodeDraftEntity,
  SessionEntity,
];
