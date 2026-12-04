import type { FastifyInstance } from 'fastify';
import { requireTenant } from '../tenancy/resolve-tenant.js';

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  app.get('/tenant', async (request) => {
    const tenant = requireTenant(request);
    return { slug: tenant.slug, name: tenant.name };
  });
}
