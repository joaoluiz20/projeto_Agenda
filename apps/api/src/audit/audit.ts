import { sql, type Transaction } from 'kysely';
import type { Database } from '../db/schema.js';

export type AuditEntry = {
  action: string;
  actorUserId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown>;
};

export async function recordAudit(
  trx: Transaction<Database>,
  entry: AuditEntry
): Promise<void> {
  const tenantResult = await sql<{ tenant_id: string | null }>`
    select app_current_tenant() as tenant_id
  `.execute(trx);

  const tenantId = tenantResult.rows[0]?.tenant_id ?? null;

  await trx
    .insertInto('audit_logs')
    .values({
      tenant_id: tenantId,
      actor_user_id: entry.actorUserId ?? null,
      action: entry.action,
      target_type: entry.targetType ?? null,
      target_id: entry.targetId ?? null,
      ip: entry.ip ?? null,
      metadata: entry.metadata ?? {}
    })
    .execute();
}
