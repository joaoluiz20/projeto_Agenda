import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTenant,
  createTestContext,
  type TenantFixture,
  type TestContext
} from './helpers.js';

let context: TestContext;
let activeTenant: TenantFixture;
let pendingTenant: TenantFixture;
let suspendedTenant: TenantFixture;
let localhostTenant: TenantFixture;

beforeAll(async () => {
  context = await createTestContext();

  activeTenant = await createTenant(context.owner);
  pendingTenant = await createTenant(context.owner, { domainStatus: 'pending' });
  suspendedTenant = await createTenant(context.owner, { status: 'suspended' });
  localhostTenant = await createTenant(context.owner, { host: 'localhost' });
});

afterAll(async () => {
  await context.close();
});

describe('resolução de tenant pelo host', () => {
  it('responde 404 para host desconhecido', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/public/tenant',
      headers: { host: 'desconhecido.test.local' }
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Estabelecimento não encontrado.' });
  });

  it('responde 404 para domínio com status pending', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/public/tenant',
      headers: { host: pendingTenant.host }
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Estabelecimento não encontrado.' });
  });

  it('responde 404 para tenant suspenso', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/public/tenant',
      headers: { host: suspendedTenant.host }
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Estabelecimento não encontrado.' });
  });

  it('resolve host com porta', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/public/tenant',
      headers: { host: 'localhost:3000' }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ slug: localhostTenant.slug, name: `Tenant ${localhostTenant.slug}` });
  });

  it('retorna slug e name do tenant do host sem cookie', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/public/tenant',
      headers: { host: activeTenant.host }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      slug: activeTenant.slug,
      name: `Tenant ${activeTenant.slug}`
    });
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('mantém /health acessível sem tenant', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: 'desconhecido.test.local' }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('responde com cabeçalhos do helmet', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: activeTenant.host }
    });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});
