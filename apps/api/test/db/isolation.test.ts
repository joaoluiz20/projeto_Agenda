import { randomUUID } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../../src/db/pool.js';
import type { Database } from '../../src/db/schema.js';
import { withTenantContext } from '../../src/db/tenant-context.js';
import { migrate } from '../../src/db/migrate.js';

let owner: Kysely<Database>;
let runtime: Kysely<Database>;
let ownerUrl: string;
let tenantA: string;
let tenantB: string;
let userA: string;
let userB: string;

async function createTenant(db: Kysely<Database>, slug: string, name: string): Promise<string> {
  const row = await db
    .insertInto('tenants')
    .values({ slug, name })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

async function createUser(db: Kysely<Database>, tenantId: string, email: string): Promise<string> {
  return withTenantContext(db, tenantId, null, async (trx) => {
    const row = await trx
      .insertInto('users')
      .values({
        tenant_id: tenantId,
        email,
        name: email,
        password_hash: 'hash-de-teste',
        role: 'TENANT_ADMIN'
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  });
}

beforeAll(async () => {
  const runtimeUrl = process.env.TEST_DATABASE_URL;
  ownerUrl = process.env.TEST_DATABASE_OWNER_URL ?? '';

  if (!runtimeUrl || !ownerUrl) {
    throw new Error('As URLs de teste do banco não foram definidas pelo global setup.');
  }

  owner = createDb(ownerUrl);
  runtime = createDb(runtimeUrl);

  tenantA = await createTenant(owner, 'tenant-a', 'Tenant A');
  tenantB = await createTenant(owner, 'tenant-b', 'Tenant B');
  userA = await createUser(runtime, tenantA, 'admin@a.local');
  userB = await createUser(runtime, tenantB, 'admin@b.local');
});

afterAll(async () => {
  await runtime.destroy();
  await owner.destroy();
});

describe('isolamento por tenant', () => {
  it('lista somente os usuários do tenant do contexto', async () => {
    const rows = await withTenantContext(runtime, tenantA, null, (trx) =>
      trx.selectFrom('users').select(['id', 'tenant_id']).execute()
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]?.tenant_id).toBe(tenantA);
    expect(rows[0]?.id).toBe(userA);
  });

  it('bloqueia insert com tenant_id de outro tenant', async () => {
    await expect(
      withTenantContext(runtime, tenantA, null, (trx) =>
        trx
          .insertInto('users')
          .values({
            tenant_id: tenantB,
            email: 'intruso@b.local',
            name: 'Intruso',
            password_hash: 'hash-de-teste',
            role: 'MANAGER'
          })
          .execute()
      )
    ).rejects.toThrow(/row-level security/i);
  });

  it('update e delete em registros de outro tenant afetam zero linhas', async () => {
    const updated = await withTenantContext(runtime, tenantA, null, (trx) =>
      trx.updateTable('users').set({ name: 'Alterado' }).where('id', '=', userB).executeTakeFirst()
    );
    expect(updated.numUpdatedRows).toBe(0n);

    const deleted = await withTenantContext(runtime, tenantA, null, (trx) =>
      trx.deleteFrom('users').where('id', '=', userB).executeTakeFirst()
    );
    expect(deleted.numDeletedRows).toBe(0n);

    const stillThere = await withTenantContext(runtime, tenantB, null, (trx) =>
      trx.selectFrom('users').select('id').where('id', '=', userB).execute()
    );
    expect(stillThere).toHaveLength(1);
  });

  it('sem contexto de tenant a listagem retorna zero linhas', async () => {
    const rows = await withTenantContext(runtime, null, null, (trx) =>
      trx.selectFrom('users').select('id').execute()
    );
    expect(rows).toHaveLength(0);
  });

  it('sessions segue a mesma regra de isolamento', async () => {
    await withTenantContext(runtime, tenantA, null, (trx) =>
      trx
        .insertInto('sessions')
        .values({
          tenant_id: tenantA,
          user_id: userA,
          token_hash: randomUUID(),
          expires_at: new Date(Date.now() + 3600_000)
        })
        .execute()
    );

    const own = await withTenantContext(runtime, tenantA, null, (trx) =>
      trx.selectFrom('sessions').select('id').execute()
    );
    expect(own).toHaveLength(1);

    const other = await withTenantContext(runtime, tenantB, null, (trx) =>
      trx.selectFrom('sessions').select('id').execute()
    );
    expect(other).toHaveLength(0);

    const none = await withTenantContext(runtime, null, null, (trx) =>
      trx.selectFrom('sessions').select('id').execute()
    );
    expect(none).toHaveLength(0);
  });

  it('audit_logs isola por tenant e não permite update nem delete', async () => {
    await withTenantContext(runtime, tenantA, null, (trx) =>
      trx
        .insertInto('audit_logs')
        .values({ tenant_id: tenantA, action: 'teste.isolamento' })
        .execute()
    );

    const own = await withTenantContext(runtime, tenantA, null, (trx) =>
      trx.selectFrom('audit_logs').select('id').execute()
    );
    expect(own).toHaveLength(1);

    const other = await withTenantContext(runtime, tenantB, null, (trx) =>
      trx.selectFrom('audit_logs').select('id').execute()
    );
    expect(other).toHaveLength(0);

    await expect(
      withTenantContext(runtime, tenantA, null, (trx) =>
        trx.updateTable('audit_logs').set({ action: 'alterado' }).execute()
      )
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withTenantContext(runtime, tenantA, null, (trx) => trx.deleteFrom('audit_logs').execute())
    ).rejects.toThrow(/permission denied/i);
  });

  it('app_runtime não é superuser e não ignora RLS', async () => {
    const result = await sql<{ rolsuper: boolean; rolbypassrls: boolean }>`
      select rolsuper, rolbypassrls from pg_roles where rolname = current_user
    `.execute(runtime);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.rolsuper).toBe(false);
    expect(result.rows[0]?.rolbypassrls).toBe(false);
  });

  it('FK composta impede sessão de um tenant apontando para usuário de outro', async () => {
    await expect(
      withTenantContext(runtime, tenantA, null, (trx) =>
        trx
          .insertInto('sessions')
          .values({
            tenant_id: tenantA,
            user_id: userB,
            token_hash: randomUUID(),
            expires_at: new Date(Date.now() + 3600_000)
          })
          .execute()
      )
    ).rejects.toThrow(/foreign key/i);
  });

  it('unique(tenant_id, email) permite o mesmo email em tenants diferentes', async () => {
    const duplicatedA = await createUser(runtime, tenantA, 'repetido@demo.local');
    const duplicatedB = await createUser(runtime, tenantB, 'repetido@demo.local');

    expect(duplicatedA).not.toBe(duplicatedB);

    await expect(createUser(runtime, tenantA, 'repetido@demo.local')).rejects.toThrow(
      /duplicate key/i
    );
  });

  it('migrações são idempotentes', async () => {
    const executed = await migrate(ownerUrl);
    expect(executed).toEqual([]);
  });
});
