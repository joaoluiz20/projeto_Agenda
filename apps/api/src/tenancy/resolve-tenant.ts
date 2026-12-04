import type { FastifyReply, FastifyRequest } from 'fastify';

export type TenantContext = {
  id: string;
  slug: string;
  name: string;
  host: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    tenant: TenantContext | null;
  }
}

const HOST_WITH_PORT = /^(\[[^\]]+\]|[^:]+)(?::\d+)?$/;

export function normalizeHost(hostHeader: string | undefined): string | null {
  if (!hostHeader) {
    return null;
  }

  const trimmed = hostHeader.trim().toLowerCase();
  const match = HOST_WITH_PORT.exec(trimmed);
  const host = match?.[1] ?? trimmed;

  return host.length > 0 ? host : null;
}

export function requireTenant(request: FastifyRequest): TenantContext {
  if (!request.tenant) {
    throw new Error('Tenant não resolvido para a requisição.');
  }

  return request.tenant;
}

export async function resolveTenant(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  request.tenant = null;

  const host = normalizeHost(request.headers.host);

  if (!host) {
    reply.code(404).send({ error: 'Estabelecimento não encontrado.' });
    return;
  }

  const row = await request.server.db
    .selectFrom('tenant_domains')
    .innerJoin('tenants', 'tenants.id', 'tenant_domains.tenant_id')
    .select([
      'tenants.id as id',
      'tenants.slug as slug',
      'tenants.name as name',
      'tenant_domains.host as host'
    ])
    .where('tenant_domains.host', '=', host)
    .where('tenant_domains.status', 'in', ['verified', 'active'])
    .where('tenants.status', '=', 'active')
    .executeTakeFirst();

  if (!row) {
    reply.code(404).send({ error: 'Estabelecimento não encontrado.' });
    return;
  }

  request.tenant = { id: row.id, slug: row.slug, name: row.name, host: row.host };
}
