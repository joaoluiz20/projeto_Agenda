import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from './schema.js';

export async function withTenantContext<T>(
  db: Kysely<Database>,
  tenantId: string | null,
  userId: string | null,
  fn: (trx: Transaction<Database>) => Promise<T>
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`select set_config('app.tenant_id', ${tenantId ?? ''}, true)`.execute(trx);
    await sql`select set_config('app.user_id', ${userId ?? ''}, true)`.execute(trx);
    return fn(trx);
  });
}
