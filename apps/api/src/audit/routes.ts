import type { FastifyInstance } from 'fastify';
import { requirePermission } from '../auth/authorize.js';
import { requireAuth } from '../auth/session.js';
import { withTenantContext } from '../db/tenant-context.js';
import { requireTenant } from '../tenancy/resolve-tenant.js';

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/audit-logs',
    { preHandler: [requireAuth, requirePermission('audit:read')] },
    async (request) => {
      const tenant = requireTenant(request);

      const rows = await withTenantContext(request.server.db, tenant.id, null, (trx) =>
        trx
          .selectFrom('audit_logs')
          .select(['id', 'action', 'actor_user_id', 'target_type', 'target_id', 'ip', 'created_at'])
          .orderBy('created_at', 'desc')
          .limit(50)
          .execute()
      );

      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorUserId: row.actor_user_id,
        targetType: row.target_type,
        targetId: row.target_id,
        ip: row.ip,
        createdAt: row.created_at
      }));
    }
  );
}
