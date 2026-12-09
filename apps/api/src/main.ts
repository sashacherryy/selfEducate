import { createApp } from './bootstrap.js';
import { loadConfig } from './config.js';
import { ContentError } from './core/content/loader.js';

try {
  const app = await createApp();
  const { port } = loadConfig();
  await app.listen(port, '127.0.0.1');
  console.log(`API: http://127.0.0.1:${port}/api`);
} catch (error) {
  if (error instanceof ContentError) console.error(error.message);
  else console.error('Не вдалося запустити API:', error);
  process.exit(1);
}
