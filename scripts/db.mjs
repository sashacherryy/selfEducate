#!/usr/bin/env node
/** Запускає лише Postgres (як у npm run dev) і тримає його, доки не натиснуто Ctrl+C. */
import { ensurePostgres } from './postgres.mjs';

const db = await ensurePostgres();
console.log(`DATABASE_URL=${db.url}\nCtrl+C — зупинити.`);
const stop = async () => {
  await db.stop().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
