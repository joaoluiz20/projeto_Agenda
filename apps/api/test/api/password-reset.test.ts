import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TEST_PASSWORD,
  createTenant,
  createTestContext,
  createUser,
  fetchCsrf,
  login,
  sessionCookie,
  type CsrfToken,
  type TenantFixture,
  type TestContext
} from './helpers.js';

const NEW_PASSWORD = 'nova-senha-de-teste-456';
const GENERIC_MESSAGE = 'Se o e-mail estiver cadastrado, enviaremos as instruções.';

let context: TestContext;
let tenant: TenantFixture;
let csrf: CsrfToken;
let email: string;

async function requestReset(targetEmail: string) {
  return context.app.inject({
    method: 'POST',
    url: '/api/auth/password-reset/request',
    headers: { host: tenant.host, cookie: csrf.cookie, 'x-csrf-token': csrf.token },
    payload: { email: targetEmail }
  });
}

async function confirmReset(token: string, password: string) {
  return context.app.inject({
    method: 'POST',
    url: '/api/auth/password-reset/confirm',
    headers: { host: tenant.host, cookie: csrf.cookie, 'x-csrf-token': csrf.token },
    payload: { token, password }
  });
}

function tokenFromLink(link: string): string {
  const token = new URL(link).searchParams.get('token');

  if (!token) {
    throw new Error('Link de recuperação sem token.');
  }

  return token;
}

beforeAll(async () => {
  context = await createTestContext();
  tenant = await createTenant(context.owner);
  email = 'reset@a.local';

  await createUser(context.runtime, tenant.tenantId, { email, role: 'TENANT_ADMIN' });
  csrf = await fetchCsrf(context.app, tenant.host);
});

afterAll(async () => {
  await context.close();
});

describe('recuperação de senha', () => {
  it('responde 202 genérico para e-mail inexistente', async () => {
    const response = await requestReset('inexistente@a.local');

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({ message: GENERIC_MESSAGE });
    expect(context.mailer.messages).toHaveLength(0);
  });

  it('envia o link, troca a senha e revoga sessões antigas', async () => {
    const loginResponse = await login(context.app, tenant.host, email, TEST_PASSWORD, csrf);
    expect(loginResponse.statusCode).toBe(200);
    const oldCookie = sessionCookie(loginResponse) ?? '';

    const request = await requestReset(email);
    expect(request.statusCode).toBe(202);
    expect(request.json()).toEqual({ message: GENERIC_MESSAGE });

    expect(context.mailer.messages).toHaveLength(1);
    const message = context.mailer.messages[0];
    expect(message?.to).toBe(email);
    expect(message?.link.startsWith(`https://${tenant.host}/redefinir-senha?token=`)).toBe(true);

    const token = tokenFromLink(message?.link ?? '');

    const confirm = await confirmReset(token, NEW_PASSWORD);
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json()).toEqual({ ok: true });

    const me = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { host: tenant.host, cookie: oldCookie }
    });
    expect(me.statusCode).toBe(401);

    const newLogin = await login(context.app, tenant.host, email, NEW_PASSWORD, csrf);
    expect(newLogin.statusCode).toBe(200);

    const reuse = await confirmReset(token, NEW_PASSWORD);
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json()).toEqual({ error: 'Token inválido ou expirado.' });
  });

  it('rejeita token expirado', async () => {
    const request = await requestReset(email);
    expect(request.statusCode).toBe(202);

    const token = tokenFromLink(context.mailer.messages.at(-1)?.link ?? '');

    await context.owner
      .updateTable('password_reset_tokens')
      .set({ expires_at: new Date(Date.now() - 60_000) })
      .where('tenant_id', '=', tenant.tenantId)
      .execute();

    const confirm = await confirmReset(token, NEW_PASSWORD);
    expect(confirm.statusCode).toBe(400);
    expect(confirm.json()).toEqual({ error: 'Token inválido ou expirado.' });
  });

  it('rejeita senha com menos de 12 caracteres', async () => {
    const confirm = await confirmReset('token-qualquer', 'curta');

    expect(confirm.statusCode).toBe(400);
    expect(confirm.json()).toEqual({
      error: 'A senha deve ter entre 12 e 128 caracteres.'
    });
  });
});
