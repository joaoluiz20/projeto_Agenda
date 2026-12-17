import { buildApp } from '../../src/app.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTenant,
  createTestContext,
  fetchCsrf,
  sessionCookie,
  type CsrfToken,
  type TenantFixture,
  type TestContext
} from './helpers.js';

const NEW_PASSWORD = 'senha-nova-12345';

let context: TestContext;
let tenantA: TenantFixture;
let tenantB: TenantFixture;
let csrfA: CsrfToken;

function register(
  app: TestContext['app'],
  host: string,
  csrf: CsrfToken,
  payload: Record<string, unknown>
) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/register',
    headers: { host, cookie: csrf.cookie, 'x-csrf-token': csrf.token },
    payload
  });
}

beforeAll(async () => {
  context = await createTestContext();
  tenantA = await createTenant(context.owner);
  tenantB = await createTenant(context.owner);
  csrfA = await fetchCsrf(context.app, tenantA.host);
});

afterAll(async () => {
  await context.close();
});

describe('cadastro público', () => {
  it('cria o usuário, inicia a sessão e permite acessar /me', async () => {
    const email = 'novo.usuario@a.local';
    const response = await register(context.app, tenantA.host, csrfA, {
      name: 'Novo Usuário',
      email,
      password: NEW_PASSWORD
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ email, role: 'PROFESSIONAL' });

    const cookie = sessionCookie(response);
    expect(cookie).not.toBeNull();

    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenantA.host, cookie: cookie ?? '' }
    });

    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email, role: 'PROFESSIONAL' });
  });

  it('normaliza o e-mail para minúsculas e recusa duplicado no mesmo estabelecimento', async () => {
    const response = await register(context.app, tenantA.host, csrfA, {
      name: 'Outra Pessoa',
      email: 'NOVO.USUARIO@a.local',
      password: NEW_PASSWORD
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'Já existe uma conta com este e-mail.' });
  });

  it('permite o mesmo e-mail em outro estabelecimento (isolamento por tenant)', async () => {
    const csrfB = await fetchCsrf(context.app, tenantB.host);
    const response = await register(context.app, tenantB.host, csrfB, {
      name: 'Novo Usuário',
      email: 'novo.usuario@a.local',
      password: NEW_PASSWORD
    });

    expect(response.statusCode).toBe(201);
  });

  it('recusa senha curta e nome vazio', async () => {
    const shortPassword = await register(context.app, tenantA.host, csrfA, {
      name: 'Curta',
      email: 'curta@a.local',
      password: 'curta'
    });
    expect(shortPassword.statusCode).toBe(400);

    const emptyName = await register(context.app, tenantA.host, csrfA, {
      name: ' ',
      email: 'sem.nome@a.local',
      password: NEW_PASSWORD
    });
    expect(emptyName.statusCode).toBe(400);
  });

  it('responde 404 quando o cadastro público está desativado', async () => {
    const closedApp = await buildApp(
      { ...context.config, allowPublicSignup: false },
      { db: context.runtime, mailer: context.mailer }
    );

    try {
      const response = await register(closedApp, tenantA.host, csrfA, {
        name: 'Tentativa',
        email: 'tentativa@a.local',
        password: NEW_PASSWORD
      });

      expect(response.statusCode).toBe(404);
    } finally {
      await closedApp.close();
    }
  });
});
