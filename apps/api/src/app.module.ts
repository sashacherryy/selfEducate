import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { loadConfig } from './config.js';
import { dataSourceOptions } from './database/data-source.js';
import { StoreService } from './database/store.js';
import { ContentService } from './learning/content.service.js';
import { DevController, LearnerController, ReviewController, StudyController, SystemController } from './learning/controllers.js';
import { LearnerService } from './learning/learner.service.js';
import { ReviewService } from './learning/review.service.js';
import { StudyService } from './learning/study.service.js';
import { SystemService } from './learning/system.service.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        ...dataSourceOptions(loadConfig().databaseUrl),
        // Міграції застосовуються під час старту: одна команда піднімає робочий стан.
        migrationsRun: true,
        migrationsTransactionMode: 'each',
        retryAttempts: 5,
        retryDelay: 1000,
      }),
    }),
  ],
  controllers: [LearnerController, StudyController, ReviewController, DevController, SystemController],
  providers: [StoreService, ContentService, LearnerService, StudyService, ReviewService, SystemService],
})
export class AppModule {}
