import { loadConfig } from './config.js';
import { formatIssues, loadCatalog } from './core/content/loader.js';

const dir = process.argv[2] ?? loadConfig().contentDir;
const { catalog, issues } = loadCatalog(dir);
if (issues.length) {
  console.error(formatIssues(issues));
  console.error(`✗ Знайдено проблем: ${issues.length}`);
  process.exit(1);
}
const topics = catalog.packs.reduce((n, p) => n + p.topics.length, 0);
console.log(`✓ Контент коректний: ${catalog.packs.length} напрям(и), ${topics} тем, у кожній рівно 10 завдань.`);
