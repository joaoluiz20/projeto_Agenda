import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { createDb } from './pool.js';
import { withTenantContext } from './tenant-context.js';

export async function seedDev(
  databaseUrl: string,
  publicBaseDomain: string,
  seedPassword: string,
  seedEmail = 'admin@demo.local'
): Promise<void> {
  const db = createDb(databaseUrl);

  try {
    const tenant = await db
      .insertInto('tenants')
      .values({ slug: 'demo', name: 'Barbearia Demo' })
      .onConflict((oc) => oc.column('slug').doUpdateSet({ name: 'Barbearia Demo' }))
      .returning('id')
      .executeTakeFirstOrThrow();

    const hosts = ['localhost', `demo.${publicBaseDomain}`];

    for (const host of hosts) {
      await db
        .insertInto('tenant_domains')
        .values({
          tenant_id: tenant.id,
          host,
          status: 'active',
          verification_token: randomUUID()
        })
        .onConflict((oc) => oc.column('host').doUpdateSet({ tenant_id: tenant.id, status: 'active' }))
        .execute();
    }

    const passwordHash = await argon2.hash(seedPassword, { type: argon2.argon2id });

    await withTenantContext(db, tenant.id, null, async (trx) => {
      await trx
        .insertInto('users')
        .values({
          tenant_id: tenant.id,
          email: seedEmail,
          name: 'Administrador Demo',
          password_hash: passwordHash,
          role: 'TENANT_ADMIN'
        })
        .onConflict((oc) =>
          oc.columns(['tenant_id', 'email']).doUpdateSet({
            name: 'Administrador Demo',
            password_hash: passwordHash,
            role: 'TENANT_ADMIN',
            status: 'active'
          })
        )
        .execute();
    });
  } finally {
    await db.destroy();
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isMainModule()) {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const databaseUrl = process.env.DATABASE_URL;
  const publicBaseDomain = process.env.PUBLIC_BASE_DOMAIN;
  const seedPassword = process.env.DEV_SEED_PASSWORD;
  const seedEmail = process.env.DEV_SEED_EMAIL ?? 'admin@demo.local';

  if (nodeEnv === 'production') {
    console.error('O seed de desenvolvimento não pode ser executado com NODE_ENV=production.');
    process.exit(1);
  }

  if (!databaseUrl) {
    console.error('DATABASE_URL precisa estar definida para executar o seed de desenvolvimento.');
    process.exit(1);
  }

  if (!publicBaseDomain) {
    console.error('PUBLIC_BASE_DOMAIN precisa estar definida para executar o seed de desenvolvimento.');
    process.exit(1);
  }

  if (!seedPassword) {
    console.error('DEV_SEED_PASSWORD precisa estar definida para executar o seed de desenvolvimento.');
    process.exit(1);
  }

  await seedDev(databaseUrl, publicBaseDomain, seedPassword, seedEmail);
  console.log('Seed de desenvolvimento aplicado.');
}
