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
  type CsrfToken,
  type TenantFixture,
  type TestContext
} from './helpers.js';

let context: TestContext;
let tenantA: TenantFixture;
let tenantB: TenantFixture;
let tenantLock: TenantFixture;
let adminId: string;
let adminEmail: string;
let professionalEmail: string;
let blockedEmail: string;
let lockEmail: string;
let csrfA: CsrfToken;

beforeAll(async () => {
  context = await createTestContext();

  tenantA = await createTenant(context.owner);
  tenantB = await createTenant(context.owner);
  tenantLock = await createTenant(context.owner);

  adminEmail = 'admin@a.local';
  professionalEmail = 'profissional@a.local';
  blockedEmail = 'bloqueado@a.local';
  lockEmail = 'lock@c.local';

  adminId = await createUser(context.runtime, tenantA.tenantId, {
    email: adminEmail,
    role: 'TENANT_ADMIN'
  });
  await createUser(context.runtime, tenantA.tenantId, {
    email: professionalEmail,
    role: 'PROFESSIONAL'
  });
  await createUser(context.runtime, tenantA.tenantId, {
    email: blockedEmail,
    role: 'MANAGER',
    status: 'blocked'
  });
  await createUser(context.runtime, tenantB.tenantId, {
    email: 'admin@b.local',
    role: 'TENANT_ADMIN'
  });
  await createUser(context.runtime, tenantLock.tenantId, {
    email: lockEmail,
    role: 'TENANT_ADMIN'
  });

  csrfA = await fetchCsrf(context.app, tenantA.host);
});

afterAll(async () => {
  await context.close();
});

describe('login e sessão', () => {
  it('autentica TENANT_ADMIN e devolve permissões em /me', async () => {
    const response = await login(context.app, tenantA.host, adminEmail, TEST_PASSWORD, csrfA);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ email: adminEmail, role: 'TENANT_ADMIN' });

    const setCookie = String(response.headers['set-cookie']);
    expect(setCookie).toContain('session=');
    expect(setCookie).toContain('HttpOnly');

    const cookie = sessionCookie(response);
    expect(cookie).not.toBeNull();

    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenantA.host, cookie: cookie ?? '' }
    });

    expect(me.statusCode).toBe(200);
    const body = me.json();
    expect(body.role).toBe('TENANT_ADMIN');
    expect(body.permissions).toContain('audit:read');
  });

  it('rejeita senha errada com mensagem genérica', async () => {
    const response = await login(context.app, tenantA.host, adminEmail, 'senha-errada-123', csrfA);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'E-mail ou senha inválidos.' });
  });

  it('rejeita e-mail inexistente com a mesma mensagem', async () => {
    const response = await login(
      context.app,
      tenantA.host,
      'ninguem@a.local',
      TEST_PASSWORD,
      csrfA
    );

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'E-mail ou senha inválidos.' });
  });

  it('rejeita usuário bloqueado com mensagem genérica', async () => {
    const response = await login(context.app, tenantA.host, blockedEmail, TEST_PASSWORD, csrfA);

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'E-mail ou senha inválidos.' });
  });

  it('bloqueia a chave após 5 falhas e libera após desbloqueio manual', async () => {
    const csrfLock = await fetchCsrf(context.app, tenantLock.host);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failure = await login(
        context.app,
        tenantLock.host,
        lockEmail,
        'senha-errada-123',
        csrfLock
      );
      expect(failure.statusCode).toBe(401);
    }

    const locked = await login(context.app, tenantLock.host, lockEmail, TEST_PASSWORD, csrfLock);
    expect(locked.statusCode).toBe(429);
    expect(locked.json()).toEqual({ error: 'Muitas tentativas. Tente novamente mais tarde.' });

    await context.owner
      .updateTable('login_attempts')
      .set({ locked_until: new Date(Date.now() - 60_000) })
      .where('tenant_id', '=', tenantLock.tenantId)
      .execute();

    const unlocked = await login(context.app, tenantLock.host, lockEmail, TEST_PASSWORD, csrfLock);
    expect(unlocked.statusCode).toBe(200);
  });
});

describe('proteção CSRF', () => {
  it('rejeita POST sem header x-csrf-token', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { host: tenantA.host, cookie: csrfA.cookie },
      payload: { email: adminEmail, password: TEST_PASSWORD }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'Requisição inválida.' });
  });

  it('rejeita POST com Origin de outro host', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        host: tenantA.host,
        cookie: csrfA.cookie,
        'x-csrf-token': csrfA.token,
        origin: 'https://outro.test.local'
      },
      payload: { email: adminEmail, password: TEST_PASSWORD }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'Requisição inválida.' });
  });

  it('aceita POST com Origin do próprio host', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        host: tenantA.host,
        cookie: csrfA.cookie,
        'x-csrf-token': csrfA.token,
        origin: `https://${tenantA.host}`
      },
      payload: { email: adminEmail, password: TEST_PASSWORD }
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('logout e isolamento de sessão', () => {
  it('revoga a sessão no logout', async () => {
    const loginResponse = await login(context.app, tenantA.host, adminEmail, TEST_PASSWORD, csrfA);
    expect(loginResponse.statusCode).toBe(200);

    const cookie = sessionCookie(loginResponse) ?? '';

    const logout = await context.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { host: tenantA.host, cookie: `${cookie}; ${csrfA.cookie}`, 'x-csrf-token': csrfA.token }
    });

    expect([200, 204]).toContain(logout.statusCode);

    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenantA.host, cookie }
    });

    expect(me.statusCode).toBe(401);
    expect(me.json()).toEqual({ error: 'Não autenticado.' });
  });

  it('não aceita sessão do tenant A no host do tenant B', async () => {
    const loginResponse = await login(context.app, tenantA.host, adminEmail, TEST_PASSWORD, csrfA);
    expect(loginResponse.statusCode).toBe(200);

    const cookie = sessionCookie(loginResponse) ?? '';

    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenantB.host, cookie }
    });

    expect(me.statusCode).toBe(401);
  });

  it('responde 401 sem cookie de sessão', async () => {
    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenantA.host }
    });

    expect(me.statusCode).toBe(401);
  });
});

describe('armazenamento de senha', () => {
  it('guarda apenas o hash argon2id', async () => {
    const row = await context.owner
      .selectFrom('users')
      .select(['password_hash'])
      .where('id', '=', adminId)
      .executeTakeFirstOrThrow();

    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(row.password_hash).not.toContain(TEST_PASSWORD);
  });

  it('não devolve o token de sessão em texto claro no banco', async () => {
    const loginResponse = await login(context.app, tenantA.host, adminEmail, TEST_PASSWORD, csrfA);
    const token = sessionToken(loginResponse);

    expect(token).not.toBeNull();

    const rows = await context.owner
      .selectFrom('sessions')
      .select(['token_hash'])
      .where('tenant_id', '=', tenantA.tenantId)
      .execute();

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.token_hash === token)).toBe(false);
  });
});
