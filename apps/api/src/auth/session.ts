import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Transaction } from 'kysely';
import type { TenantRole } from '@agenda/shared';
import type { Database } from '../db/schema.js';
import { withTenantContext } from '../db/tenant-context.js';
import { sessionCookieName } from './cookies.js';
import { generateToken, hashToken } from './tokens.js';

export const SESSION_ABSOLUTE_DAYS = 30;
export const SESSION_IDLE_HOURS = 8;
export const SESSION_TOUCH_MINUTES = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export type AuthContext = {
  userId: string;
  tenantId: string;
  role: TenantRole;
  sessionId: string;
};

export type CreatedSession = {
  token: string;
  expiresAt: Date;
};

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export async function createSession(
  trx: Transaction<Database>,
  tenantId: string,
  userId: string
): Promise<CreatedSession> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_ABSOLUTE_DAYS * DAY_MS);

  await trx
    .insertInto('sessions')
    .values({
      tenant_id: tenantId,
      user_id: userId,
      token_hash: hashToken(token),
      expires_at: expiresAt
    })
    .execute();

  return { token, expiresAt };
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  request.auth = null;

  const tenant = request.tenant;

  if (!tenant) {
    reply.code(404).send({ error: 'Estabelecimento não encontrado.' });
    return;
  }

  const token = request.cookies[sessionCookieName(request.server.config)];

  if (!token) {
    reply.code(401).send({ error: 'Não autenticado.' });
    return;
  }

  const tokenHash = hashToken(token);
  const now = new Date();
  const idleCutoff = new Date(now.getTime() - SESSION_IDLE_HOURS * HOUR_MS);
  const touchCutoff = new Date(now.getTime() - SESSION_TOUCH_MINUTES * MINUTE_MS);

  const auth = await withTenantContext(request.server.db, tenant.id, null, async (trx) => {
    const session = await trx
      .selectFrom('sessions')
      .select(['id', 'user_id', 'tenant_id', 'last_seen_at'])
      .where('token_hash', '=', tokenHash)
      .where('tenant_id', '=', tenant.id)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', now)
      .where('last_seen_at', '>', idleCutoff)
      .executeTakeFirst();

    if (!session) {
      return null;
    }

    const user = await trx
      .selectFrom('users')
      .select(['id', 'role', 'status'])
      .where('id', '=', session.user_id)
      .where('tenant_id', '=', tenant.id)
      .executeTakeFirst();

    if (!user || user.status !== 'active') {
      return null;
    }

    if (session.last_seen_at.getTime() < touchCutoff.getTime()) {
      await trx
        .updateTable('sessions')
        .set({ last_seen_at: now })
        .where('id', '=', session.id)
        .execute();
    }

    return {
      userId: user.id,
      tenantId: session.tenant_id,
      role: user.role as TenantRole,
      sessionId: session.id
    } satisfies AuthContext;
  });

  if (!auth) {
    reply.code(401).send({ error: 'Não autenticado.' });
    return;
  }

  request.auth = auth;
}
