import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ROLE_PERMISSIONS, type TenantRole } from '@agenda/shared';
import { recordAudit } from '../audit/audit.js';
import { withTenantContext } from '../db/tenant-context.js';
import type { Transaction } from 'kysely';
import type { Database } from '../db/schema.js';
import { requireTenant } from '../tenancy/resolve-tenant.js';
import { clearSessionCookie, setSessionCookie } from './cookies.js';
import { issueCsrfToken } from './csrf.js';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  hashPassword,
  verifyAgainstDummyHash,
  verifyPassword
} from './passwords.js';
import { createSession, requireAuth, type AuthContext } from './session.js';
import { generateToken, hashToken } from './tokens.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const RESET_TOKEN_MS = 60 * 60 * 1000;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH)
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, {
      message: `A senha deve ter entre ${PASSWORD_MIN_LENGTH} e ${PASSWORD_MAX_LENGTH} caracteres.`
    })
    .max(PASSWORD_MAX_LENGTH, {
      message: `A senha deve ter entre ${PASSWORD_MIN_LENGTH} e ${PASSWORD_MAX_LENGTH} caracteres.`
    })
});

const passwordResetRequestSchema = z.object({
  email: emailSchema
});

const passwordResetConfirmSchema = z.object({
  token: z.string().min(1),
  password: z
    .string()
    .min(PASSWORD_MIN_LENGTH, {
      message: `A senha deve ter entre ${PASSWORD_MIN_LENGTH} e ${PASSWORD_MAX_LENGTH} caracteres.`
    })
    .max(PASSWORD_MAX_LENGTH, {
      message: `A senha deve ter entre ${PASSWORD_MIN_LENGTH} e ${PASSWORD_MAX_LENGTH} caracteres.`
    })
});

function authContext(request: FastifyRequest): AuthContext {
  if (!request.auth) {
    throw new Error('Autenticação não resolvida para a requisição.');
  }

  return request.auth;
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos.';
}

async function isLocked(
  trx: Transaction<Database>,
  keys: string[],
  now: Date
): Promise<boolean> {
  const rows = await trx
    .selectFrom('login_attempts')
    .select(['key', 'locked_until'])
    .where('key', 'in', keys)
    .execute();

  return rows.some(
    (row) => row.locked_until !== null && row.locked_until.getTime() > now.getTime()
  );
}

async function registerFailures(
  trx: Transaction<Database>,
  tenantId: string,
  keys: string[],
  now: Date
): Promise<void> {
  for (const key of keys) {
    const existing = await trx
      .selectFrom('login_attempts')
      .select(['failures', 'window_started_at'])
      .where('key', '=', key)
      .executeTakeFirst();

    let failures = 1;
    let windowStartedAt = now;

    if (existing && now.getTime() - existing.window_started_at.getTime() <= LOGIN_WINDOW_MS) {
      failures = existing.failures + 1;
      windowStartedAt = existing.window_started_at;
    }

    const lockedUntil =
      failures >= LOGIN_MAX_FAILURES ? new Date(now.getTime() + LOGIN_LOCK_MS) : null;

    await trx
      .insertInto('login_attempts')
      .values({
        tenant_id: tenantId,
        key,
        failures,
        window_started_at: windowStartedAt,
        locked_until: lockedUntil
      })
      .onConflict((oc) =>
        oc
          .columns(['tenant_id', 'key'])
          .doUpdateSet({ failures, window_started_at: windowStartedAt, locked_until: lockedUntil })
      )
      .execute();
  }
}

async function resetFailures(trx: Transaction<Database>, key: string): Promise<void> {
  await trx.deleteFrom('login_attempts').where('key', '=', key).execute();
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/csrf', issueCsrfToken);

  app.post('/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: firstIssue(parsed.error) });
    }

    const { email, password } = parsed.data;
    const tenant = requireTenant(request);
    const now = new Date();
    const keys = [`ip:${request.ip}`, `email:${email}`];
    const emailHash = hashToken(email);

    const outcome = await withTenantContext(request.server.db, tenant.id, null, async (trx) => {
      if (await isLocked(trx, keys, now)) {
        await recordAudit(trx, {
          action: 'auth.login.locked',
          ip: request.ip,
          metadata: { emailHash }
        });
        return { kind: 'locked' as const };
      }

      const user = await trx
        .selectFrom('users')
        .select(['id', 'name', 'email', 'role', 'status', 'password_hash'])
        .where('email', '=', email)
        .executeTakeFirst();

      if (!user) {
        await verifyAgainstDummyHash(password);
        await registerFailures(trx, tenant.id, keys, now);
        await recordAudit(trx, {
          action: 'auth.login.failure',
          ip: request.ip,
          metadata: { emailHash }
        });
        return { kind: 'invalid' as const };
      }

      const passwordMatches = await verifyPassword(user.password_hash, password);

      if (!passwordMatches || user.status !== 'active') {
        await registerFailures(trx, tenant.id, keys, now);
        await recordAudit(trx, {
          action: 'auth.login.failure',
          ip: request.ip,
          metadata: { emailHash }
        });
        return { kind: 'invalid' as const };
      }

      const session = await createSession(trx, tenant.id, user.id);

      await trx
        .updateTable('users')
        .set({ last_login_at: now })
        .where('id', '=', user.id)
        .execute();

      await resetFailures(trx, `email:${email}`);

      await recordAudit(trx, {
        action: 'auth.login.success',
        actorUserId: user.id,
        ip: request.ip,
        metadata: { emailHash }
      });

      return {
        kind: 'ok' as const,
        session,
        user: { id: user.id, name: user.name, email: user.email, role: user.role }
      };
    });

    if (outcome.kind === 'locked') {
      return reply.code(429).send({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
    }

    if (outcome.kind === 'invalid') {
      return reply.code(401).send({ error: 'E-mail ou senha inválidos.' });
    }

    setSessionCookie(reply, request.server.config, outcome.session.token, outcome.session.expiresAt);

    return reply.code(200).send({
      id: outcome.user.id,
      name: outcome.user.name,
      email: outcome.user.email,
      role: outcome.user.role,
      permissions: ROLE_PERMISSIONS[outcome.user.role as TenantRole]
    });
  });

  app.post('/register', async (request, reply) => {
    if (!request.server.config.allowPublicSignup) {
      return reply.code(404).send({ error: 'Não encontrado.' });
    }

    const parsed = registerSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: firstIssue(parsed.error) });
    }

    const { name, email, password } = parsed.data;
    const tenant = requireTenant(request);
    const passwordHash = await hashPassword(password);

    const outcome = await withTenantContext(request.server.db, tenant.id, null, async (trx) => {
      const existing = await trx
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirst();

      if (existing) {
        return { kind: 'exists' as const };
      }

      const user = await trx
        .insertInto('users')
        .values({
          tenant_id: tenant.id,
          email,
          name,
          password_hash: passwordHash,
          role: 'PROFESSIONAL'
        })
        .returning(['id', 'name', 'email', 'role'])
        .executeTakeFirstOrThrow();

      const session = await createSession(trx, tenant.id, user.id);

      await recordAudit(trx, {
        action: 'auth.register',
        actorUserId: user.id,
        targetType: 'user',
        targetId: user.id,
        ip: request.ip
      });

      return { kind: 'ok' as const, session, user };
    });

    if (outcome.kind === 'exists') {
      return reply.code(409).send({ error: 'Já existe uma conta com este e-mail.' });
    }

    setSessionCookie(reply, request.server.config, outcome.session.token, outcome.session.expiresAt);

    return reply.code(201).send({
      id: outcome.user.id,
      name: outcome.user.name,
      email: outcome.user.email,
      role: outcome.user.role,
      permissions: ROLE_PERMISSIONS[outcome.user.role as TenantRole]
    });
  });

  app.post('/logout', { preHandler: requireAuth }, async (request, reply) => {
    const auth = authContext(request);
    const tenant = requireTenant(request);

    await withTenantContext(request.server.db, tenant.id, auth.userId, async (trx) => {
      await trx
        .updateTable('sessions')
        .set({ revoked_at: new Date() })
        .where('id', '=', auth.sessionId)
        .execute();

      await recordAudit(trx, {
        action: 'auth.logout',
        actorUserId: auth.userId,
        ip: request.ip
      });
    });

    clearSessionCookie(reply, request.server.config);

    return reply.code(204).send();
  });

  app.get('/me', { preHandler: requireAuth }, async (request, reply) => {
    const auth = authContext(request);
    const tenant = requireTenant(request);

    const user = await withTenantContext(request.server.db, tenant.id, auth.userId, (trx) =>
      trx
        .selectFrom('users')
        .select(['id', 'name', 'email', 'role'])
        .where('id', '=', auth.userId)
        .executeTakeFirst()
    );

    if (!user) {
      return reply.code(401).send({ error: 'Não autenticado.' });
    }

    return reply.code(200).send({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: ROLE_PERMISSIONS[user.role as TenantRole]
    });
  });

  app.post('/password-reset/request', async (request, reply) => {
    const parsed = passwordResetRequestSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: firstIssue(parsed.error) });
    }

    const { email } = parsed.data;
    const tenant = requireTenant(request);

    const link = await withTenantContext(request.server.db, tenant.id, null, async (trx) => {
      const user = await trx
        .selectFrom('users')
        .select(['id', 'status'])
        .where('email', '=', email)
        .executeTakeFirst();

      if (!user || user.status !== 'active') {
        return null;
      }

      const token = generateToken();

      await trx
        .insertInto('password_reset_tokens')
        .values({
          tenant_id: tenant.id,
          user_id: user.id,
          token_hash: hashToken(token),
          expires_at: new Date(Date.now() + RESET_TOKEN_MS)
        })
        .execute();

      await recordAudit(trx, {
        action: 'auth.password_reset.requested',
        actorUserId: user.id,
        targetType: 'user',
        targetId: user.id,
        ip: request.ip
      });

      return `https://${tenant.host}/redefinir-senha?token=${token}`;
    });

    if (link) {
      await request.server.mailer.sendPasswordReset(email, link);
    }

    return reply
      .code(202)
      .send({ message: 'Se o e-mail estiver cadastrado, enviaremos as instruções.' });
  });

  app.post('/password-reset/confirm', async (request, reply) => {
    const parsed = passwordResetConfirmSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: firstIssue(parsed.error) });
    }

    const { token, password } = parsed.data;
    const tenant = requireTenant(request);
    const now = new Date();
    const tokenHash = hashToken(token);
    const passwordHash = await hashPassword(password);

    const completed = await withTenantContext(request.server.db, tenant.id, null, async (trx) => {
      const record = await trx
        .selectFrom('password_reset_tokens')
        .select(['id', 'user_id'])
        .where('token_hash', '=', tokenHash)
        .where('used_at', 'is', null)
        .where('expires_at', '>', now)
        .executeTakeFirst();

      if (!record) {
        return false;
      }

      await trx
        .updateTable('users')
        .set({ password_hash: passwordHash })
        .where('id', '=', record.user_id)
        .execute();

      await trx
        .updateTable('password_reset_tokens')
        .set({ used_at: now })
        .where('id', '=', record.id)
        .execute();

      await trx
        .updateTable('sessions')
        .set({ revoked_at: now })
        .where('user_id', '=', record.user_id)
        .where('revoked_at', 'is', null)
        .execute();

      await recordAudit(trx, {
        action: 'auth.password_reset.completed',
        actorUserId: record.user_id,
        targetType: 'user',
        targetId: record.user_id,
        ip: request.ip
      });

      return true;
    });

    if (!completed) {
      return reply.code(400).send({ error: 'Token inválido ou expirado.' });
    }

    return reply.code(200).send({ ok: true });
  });
}
