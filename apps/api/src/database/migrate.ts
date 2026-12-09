import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from './data-source.js';

/** Застосовує всі невиконані міграції і завершується. Використовується в `npm run dev`. */
const ds = new DataSource(dataSourceOptions());
await ds.initialize();
const applied = await ds.runMigrations({ transaction: 'each' });
console.log(applied.length ? `Застосовано міграцій: ${applied.map((m) => m.name).join(', ')}` : 'Схема БД актуальна.');
await ds.destroy();
