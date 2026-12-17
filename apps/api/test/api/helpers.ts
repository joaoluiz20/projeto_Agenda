import { randomUUID } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Kysely } from 'kysely';
import type { TenantRole } from '@agenda/shared';
import { buildApp } from '../../src/app.js';
import { hashPassword } from '../../src/auth/passwords.js';
import { loadConfig, type AppConfig } from '../../src/config.js';
import { createDb } from '../../src/db/pool.js';
import type { Database } from '../../src/db/schema.js';
import { withTenantContext } from '../../src/db/tenant-context.js';
import type { Mailer } from '../../src/mail/mailer.js';

export const TEST_PASSWORD = 'senha-de-teste-123';

export class CapturingMailer implements Mailer {
  readonly messages: { to: string; link: string }[] = [];

  async sendPasswordReset(to: string, link: string): Promise<void> {
    this.messages.push({ to, link });
  }
}

export type TestContext = {
  app: FastifyInstance;
  owner: Kysely<Database>;
  runtime: Kysely<Database>;
  mailer: CapturingMailer;
  config: AppConfig;
  close: () => Promise<void>;
};

export function testConfig(): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    PUBLIC_BASE_DOMAIN: 'test.local',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
    ALLOW_PUBLIC_SIGNUP: 'true',
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'false'
  });
}

export async function createTestContext(): Promise<TestContext> {
  const runtimeUrl = process.env.TEST_DATABASE_URL;
  const ownerUrl = process.env.TEST_DATABASE_OWNER_URL;

  if (!runtimeUrl || !ownerUrl) {
    throw new Error('As URLs de teste do banco não foram definidas pelo global setup.');
  }

  const config = testConfig();
  const owner = createDb(ownerUrl);
  const runtime = createDb(runtimeUrl);
  const mailer = new CapturingMailer();
  const app = await buildApp(config, { db: runtime, mailer });

  return {
    app,
    owner,
    runtime,
    mailer,
    config,
    close: async () => {
      await app.close();
      await runtime.destroy();
      await owner.destroy();
    }
  };
}

export type TenantFixture = {
  tenantId: string;
  slug: string;
  host: string;
};

export async function createTenant(
  owner: Kysely<Database>,
  options: {
    status?: 'active' | 'suspended';
    domainStatus?: 'pending' | 'verified' | 'active' | 'disabled';
    host?: string;
  } = {}
): Promise<TenantFixture> {
  const slug = `t-${randomUUID().slice(0, 8)}`;
  const host = options.host ?? `${slug}.test.local`;

  const tenant = await owner
    .insertInto('tenants')
    .values({ slug, name: `Tenant ${slug}`, status: options.status ?? 'active' })
    .returning('id')
    .executeTakeFirstOrThrow();

  await owner
    .insertInto('tenant_domains')
    .values({
      tenant_id: tenant.id,
      host,
      status: options.domainStatus ?? 'active',
      verification_token: randomUUID()
    })
    .execute();

  return { tenantId: tenant.id, slug, host };
}

export async function createUser(
  runtime: Kysely<Database>,
  tenantId: string,
  options: {
    email: string;
    role: TenantRole;
    status?: 'active' | 'blocked';
    password?: string;
  }
): Promise<string> {
  const passwordHash = await hashPassword(options.password ?? TEST_PASSWORD);

  return withTenantContext(runtime, tenantId, null, async (trx) => {
    const row = await trx
      .insertInto('users')
      .values({
        tenant_id: tenantId,
        email: options.email,
        name: options.email,
        password_hash: passwordHash,
        role: options.role,
        status: options.status ?? 'active'
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    return row.id;
  });
}

export type CsrfToken = {
  token: string;
  cookie: string;
};

export async function fetchCsrf(app: FastifyInstance, host: string): Promise<CsrfToken> {
  const response = await app.inject({
    method: 'GET',
    url: '/api/auth/csrf',
    headers: { host }
  });

  const cookie = response.cookies.find((entry) => entry.name === 'csrf');

  if (!cookie) {
    throw new Error('Cookie CSRF não foi emitido.');
  }

  return { token: cookie.value, cookie: `csrf=${cookie.value}` };
}

export function sessionCookie(response: LightMyRequestResponse): string | null {
  const cookie = response.cookies.find((entry) => entry.name === 'session');
  return cookie ? `session=${cookie.value}` : null;
}

export function sessionToken(response: LightMyRequestResponse): string | null {
  const cookie = response.cookies.find((entry) => entry.name === 'session');
  return cookie ? cookie.value : null;
}

export async function login(
  app: FastifyInstance,
  host: string,
  email: string,
  password: string,
  csrf: CsrfToken
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: {
      host,
      cookie: csrf.cookie,
      'x-csrf-token': csrf.token
    },
    payload: { email, password }
  });
}
