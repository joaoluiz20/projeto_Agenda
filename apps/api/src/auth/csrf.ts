import type { FastifyReply, FastifyRequest } from 'fastify';
import { normalizeHost } from '../tenancy/resolve-tenant.js';
import { csrfCookieName, setCsrfCookie } from './cookies.js';
import { generateToken, safeEqual } from './tokens.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function csrfProtection(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!MUTATING_METHODS.has(request.method)) {
    return;
  }

  const config = request.server.config;
  const cookieToken = request.cookies[csrfCookieName(config)];
  const headerToken = request.headers['x-csrf-token'];
  const headerValue = Array.isArray(headerToken) ? headerToken[0] : headerToken;

  if (!cookieToken || !headerValue || !safeEqual(cookieToken, headerValue)) {
    reply.code(403).send({ error: 'Requisição inválida.' });
    return;
  }

  const origin = request.headers.origin;

  if (origin) {
    const host = normalizeHost(request.headers.host);
    const allowed = host ? [`https://${host}`, `http://${host}`] : [];

    if (!allowed.includes(origin)) {
      reply.code(403).send({ error: 'Requisição inválida.' });
      return;
    }
  }
}

export async function issueCsrfToken(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<{ csrfToken: string }> {
  const config = request.server.config;
  const existing = request.cookies[csrfCookieName(config)];
  const csrfToken = existing && existing.length > 0 ? existing : generateToken();

  if (csrfToken !== existing) {
    setCsrfCookie(reply, config, csrfToken);
  }

  return { csrfToken };
}
