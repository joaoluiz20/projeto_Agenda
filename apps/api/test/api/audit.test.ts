import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TEST_PASSWORD,
  createTenant,
  createTestContext,
  createUser,
  fetchCsrf,
  login,
  sessionCookie,
  sessionToken,
  type TenantFixture,
  type TestContext
} from './helpers.js';

let context: TestContext;
let tenant: TenantFixture;
let adminEmail: string;
let professionalEmail: string;

beforeAll(async () => {
  context = await createTestContext();
  tenant = await createTenant(context.owner);

  adminEmail = 'admin@audit.local';
  professionalEmail = 'profissional@audit.local';

  await createUser(context.runtime, tenant.tenantId, {
    email: adminEmail,
    role: 'TENANT_ADMIN'
  });
  await createUser(context.runtime, tenant.tenantId, {
    email: professionalEmail,
    role: 'PROFESSIONAL'
  });
});

afterAll(async () => {
  await context.close();
});

describe('logs de auditoria', () => {
  it('nega acesso ao PROFESSIONAL', async () => {
    const csrf = await fetchCsrf(context.app, tenant.host);
    const loginResponse = await login(
      context.app,
      tenant.host,
      professionalEmail,
      TEST_PASSWORD,
      csrf
    );
    expect(loginResponse.statusCode).toBe(200);

    const response = await context.app.inject({
      method: 'GET',
      url: '/api/audit-logs',
      headers: { host: tenant.host, cookie: sessionCookie(loginResponse) ?? '' }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'Acesso negado.' });
  });

  it('lista os últimos registros do tenant para o TENANT_ADMIN', async () => {
    const csrf = await fetchCsrf(context.app, tenant.host);
    const loginResponse = await login(context.app, tenant.host, adminEmail, TEST_PASSWORD, csrf);
    expect(loginResponse.statusCode).toBe(200);

    const token = sessionToken(loginResponse);
    expect(token).not.toBeNull();

    const response = await context.app.inject({
      method: 'GET',
      url: '/api/audit-logs',
      headers: { host: tenant.host, cookie: sessionCookie(loginResponse) ?? '' }
    });

    expect(response.statusCode).toBe(200);

    const entries = response.json() as {
      id: string;
      action: string;
      actorUserId: string | null;
      targetType: string | null;
      targetId: string | null;
      ip: string | null;
      createdAt: string;
    }[];

    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((entry) => entry.action === 'auth.login.success')).toBe(true);

    const raw = response.body;
    expect(raw).not.toContain(token ?? '');
    expect(raw).not.toContain('$argon2');
    expect(raw).not.toContain(TEST_PASSWORD);
  });

  it('exige autenticação', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/audit-logs',
      headers: { host: tenant.host }
    });

    expect(response.statusCode).toBe(401);
  });
});
