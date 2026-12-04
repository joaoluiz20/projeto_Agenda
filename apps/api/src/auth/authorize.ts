import type { FastifyReply, FastifyRequest } from 'fastify';
import { hasPermission, type Permission } from '@agenda/shared';

export function requirePermission(permission: Permission) {
  return async function permissionGuard(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const auth = request.auth;

    if (!auth) {
      reply.code(401).send({ error: 'Não autenticado.' });
      return;
    }

    if (!hasPermission(auth.role, permission)) {
      reply.code(403).send({ error: 'Acesso negado.' });
    }
  };
}
