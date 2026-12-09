import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { loadConfig } from '../config.js';
import { findTopic, loadCatalog } from '../core/content/loader.js';
import { MIGRATIONS } from '../database/data-source.js';
import { StoreService } from '../database/store.js';
import { ContentService } from './content.service.js';
import { SurveyAnswersSchema } from './dto.js';

export type CheckStatus = 'ok' | 'warn' | 'fail';
export interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

export const ExportSchema = z.object({
  format: z.literal('learn-export'),
  version: z.literal(3),
  exportedAt: z.string(),
  profile: SurveyAnswersSchema.nullable(),
  topicProgress: z.array(
    z.object({
      topicId: z.string(),
      theoryReadAt: z.string().nullable(),
      startedAt: z.string().nullable(),
      completedAt: z.string().nullable(),
      run: z.number().int().min(1).default(1),
      seed: z.number().int().min(0).default(0),
      bestPassed: z.number().int().min(0).default(0),
      completions: z.number().int().min(0).optional(),
    }),
  ),
  taskProgress: z.array(
    z.object({
      topicId: z.string(),
      taskId: z.string(),
      status: z.enum(['pending', 'passed', 'failed']),
      attempts: z.number().int().min(0),
      lastAnswer: z.string().nullable(),
      updatedAt: z.string(),
    }),
  ),
});
export type ExportData = z.infer<typeof ExportSchema>;

@Injectable()
export class SystemService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stores: StoreService,
    private readonly content: ContentService,
  ) {}

  async health() {
    await this.dataSource.query('SELECT 1');
    return { ok: true };
  }

  /** Діагностика: БД, міграції, контент, узгодженість роудмапи і прогресу. Нічого не змінює. */
  async doctor(): Promise<Check[]> {
    const checks: Check[] = [];
    const add = (name: string, status: CheckStatus, detail: string) => checks.push({ name, status, detail });

    try {
      const [row] = await this.dataSource.query('SELECT version() AS v');
      add('PostgreSQL', 'ok', String(row.v).split(',')[0]!);
    } catch (error) {
      add('PostgreSQL', 'fail', `немає зʼєднання: ${(error as Error).message}`);
      return checks;
    }
    const pending = await this.dataSource.showMigrations();
    add('Міграції', pending ? 'warn' : 'ok', pending ? 'є незастосовані міграції — перезапустіть npm run dev' : `застосовано ${MIGRATIONS.length}`);

    const { issues } = loadCatalog(loadConfig().contentDir);
    const topics = this.content.catalog.packs.reduce((n, p) => n + p.topics.length, 0);
    if (issues.length) add('Контент', 'fail', `${issues.length} проблем(и) у файлах — перевірте npm run validate-content`);
    else add('Контент', 'ok', `${this.content.catalog.packs.length} напрям(и), ${topics} тем, по 10 завдань у кожній`);

    const store = this.stores.store;
    const profile = await store.getProfile();
    if (!profile) add('Профіль', 'warn', (await store.getDraft()) ? 'опитування розпочато, але не завершено' : 'ще не створено');
    else add('Профіль', 'ok', `${profile.packId}: ${profile.currentLevel} → ${profile.targetLevel}`);

    const roadmap = await store.getActiveRoadmap();
    if (roadmap) {
      const missing = roadmap.items.filter((i) => !this.content.topic(i.topicId)).map((i) => i.topicId);
      if (missing.length) add('Роудмапа', 'warn', `теми відсутні в контенті: ${missing.join(', ')} — буде перебудована`);
      else if (roadmap.contentHash !== this.content.catalog.hash) add('Роудмапа', 'warn', 'контент змінився — буде перебудована зі збереженням прогресу');
      else add('Роудмапа', 'ok', `${roadmap.items.length} тем`);
    }
    const orphans = (await store.allTaskProgress()).filter((p) => !findTopic(this.content.catalog, p.topicId)?.tasks.some((t) => t.id === p.taskId));
    if (orphans.length) add('Прогрес', 'warn', `${orphans.length} записів для завдань, яких немає в контенті (збережені)`);
    else add('Прогрес', 'ok', 'узгоджений з контентом');
    return checks;
  }

  async export(): Promise<ExportData> {
    const store = this.stores.store;
    const profile = await store.getProfile();
    return {
      format: 'learn-export',
      version: 3,
      exportedAt: new Date().toISOString(),
      profile: profile && {
        packId: profile.packId,
        goal: profile.goal,
        technologies: profile.technologies,
        areaLevels: profile.areaLevels,
        currentLevel: profile.currentLevel,
        targetLevel: profile.targetLevel,
        pace: profile.pace,
        weeklyHours: profile.weeklyHours,
        formats: profile.formats,
        diagnostic: profile.diagnostic,
      },
      topicProgress: await store.allTopicProgress(),
      taskProgress: await store.allTaskProgress(),
    };
  }

  /** Замінює всі дані імпортованими в одній транзакції; роудмапа будується заново з поточного контенту. */
  async import(raw: unknown) {
    const parsed = ExportSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Файл не є коректним експортом learn',
        details: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(корінь)'}: ${i.message}`),
      });
    }
    const data = parsed.data;
    if (data.profile && !this.content.pack(data.profile.packId)) {
      throw new BadRequestException(`Напрям «${data.profile.packId}» відсутній у поточному контенті`);
    }
    await this.stores.tx(async (store) => {
      await store.resetAll();
      if (data.profile) await store.saveProfile(data.profile);
      await store.importProgress(data.topicProgress, data.taskProgress);
    });
    const known = new Set(this.content.catalog.packs.flatMap((p) => p.topics.map((t) => t.id)));
    return {
      imported: data.taskProgress.length,
      unknownTopics: [...new Set(data.taskProgress.map((t) => t.topicId))].filter((id) => !known.has(id)),
    };
  }

  async reset() {
    await this.stores.tx((store) => store.resetAll());
  }
}
