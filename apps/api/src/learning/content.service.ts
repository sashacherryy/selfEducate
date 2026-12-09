import { Injectable, NotFoundException } from '@nestjs/common';
import { loadConfig } from '../config.js';
import { findPack, findTopic, loadCatalogStrict } from '../core/content/loader.js';
import type { Catalog, Pack, Task, Topic } from '../core/content/schema.js';

/**
 * Каталог тем і завдань з YAML/Markdown. Завантажується й валідується один раз під час старту:
 * якщо контент некоректний (не 10 завдань, цикли пререквізитів тощо), API не стартує.
 */
@Injectable()
export class ContentService {
  readonly catalog: Catalog;

  constructor() {
    this.catalog = loadCatalogStrict(loadConfig().contentDir);
  }

  pack(packId: string): Pack | undefined {
    return findPack(this.catalog, packId);
  }

  topic(topicId: string): Topic | undefined {
    return findTopic(this.catalog, topicId);
  }

  requireTopic(topicId: string): Topic {
    const topic = this.topic(topicId);
    if (!topic) throw new NotFoundException(`Тему «${topicId}» не знайдено`);
    return topic;
  }

  requireTask(topicId: string, taskId: string): { topic: Topic; task: Task } {
    const topic = this.requireTopic(topicId);
    const task = topic.tasks.find((t) => t.id === taskId);
    if (!task) throw new NotFoundException(`Завдання «${taskId}» у темі «${topic.title}» не знайдено`);
    return { topic, task };
  }
}
