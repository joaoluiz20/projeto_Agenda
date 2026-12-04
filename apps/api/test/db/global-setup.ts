import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { bootstrapRuntime } from '../../src/db/bootstrap-runtime.js';
import { migrate } from '../../src/db/migrate.js';

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close(() => reject(new Error('Não foi possível reservar uma porta livre.')));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

export default async function setup(): Promise<() => Promise<void>> {
  const externalRuntimeUrl = process.env.TEST_DATABASE_URL;
  const externalOwnerUrl = process.env.TEST_DATABASE_OWNER_URL;

  if (externalRuntimeUrl && externalOwnerUrl) {
    await migrate(externalOwnerUrl);
    await bootstrapRuntime(externalOwnerUrl, randomBytes(18).toString('hex'));
    process.env.TEST_DATABASE_URL = externalRuntimeUrl;
    process.env.TEST_DATABASE_OWNER_URL = externalOwnerUrl;
    return async () => {};
  }

  const databaseDir = await mkdtemp(path.join(os.tmpdir(), 'agenda-pg-'));
  const port = await findFreePort();
  const ownerPassword = randomBytes(18).toString('hex');
  const runtimePassword = randomBytes(18).toString('hex');

  const postgres = new EmbeddedPostgres({
    databaseDir,
    port,
    user: 'postgres',
    password: ownerPassword,
    persistent: false,
    onLog: () => {},
    onError: () => {}
  });

  await postgres.initialise();
  await postgres.start();

  const ownerUrl = `postgresql://postgres:${ownerPassword}@127.0.0.1:${port}/postgres`;
  const runtimeUrl = `postgresql://app_runtime:${runtimePassword}@127.0.0.1:${port}/postgres`;

  try {
    await migrate(ownerUrl);
    await bootstrapRuntime(ownerUrl, runtimePassword);
  } catch (error) {
    await postgres.stop();
    await rm(databaseDir, { recursive: true, force: true });
    throw error;
  }

  process.env.TEST_DATABASE_URL = runtimeUrl;
  process.env.TEST_DATABASE_OWNER_URL = ownerUrl;

  return async () => {
    await postgres.stop();
    await rm(databaseDir, { recursive: true, force: true });
  };
}
