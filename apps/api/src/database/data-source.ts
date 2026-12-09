import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { loadConfig } from '../config.js';
import { ENTITIES } from './entities.js';
import { Init1765100000000 } from './migrations/1765100000000-init.js';
import { Fullstack1765200000000 } from './migrations/1765200000000-fullstack.js';
import { Replay1765300000000 } from './migrations/1765300000000-replay.js';

export const MIGRATIONS = [Init1765100000000, Fullstack1765200000000, Replay1765300000000];

export function dataSourceOptions(databaseUrl = loadConfig().databaseUrl): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'migrations',
    synchronize: false,
    logging: ['error'],
  };
}

/** Для CLI TypeORM: npx typeorm migration:show -d dist/src/database/data-source.js */
export default new DataSource(dataSourceOptions());
