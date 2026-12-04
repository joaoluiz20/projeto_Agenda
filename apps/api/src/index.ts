import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/pool.js';

const config = loadConfig();
const db = createDb(config.databaseUrl);
const app = await buildApp(config, { db });

try {
  await app.listen({ port: config.port, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  await db.destroy();
  process.exit(1);
}
