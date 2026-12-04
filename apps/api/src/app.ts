import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { auditRoutes } from './audit/routes.js';
import { authRoutes } from './auth/routes.js';
import { csrfProtection } from './auth/csrf.js';
import type { AppConfig } from './config.js';
import { createDb } from './db/pool.js';
import type { Database } from './db/schema.js';
import { LogMailer, type Mailer } from './mail/mailer.js';
import { publicRoutes } from './public/routes.js';
import { resolveTenant } from './tenancy/resolve-tenant.js';

export type BuildAppOptions = {
  db?: Kysely<Database>;
  mailer?: Mailer;
  rateLimitMax?: number;
};

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig;
    db: Kysely<Database>;
    mailer: Mailer;
  }
}

export async function buildApp(
  config: AppConfig,
  options: BuildAppOptions = {}
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.nodeEnv !== 'test',
    trustProxy: config.trustProxy
  });

  const ownsDb = options.db === undefined;
  const db = options.db ?? createDb(config.databaseUrl);

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorate('mailer', options.mailer ?? new LogMailer(config.nodeEnv));

  if (ownsDb) {
    app.addHook('onClose', async () => {
      await db.destroy();
    });
  }

  await app.register(helmet);
  await app.register(cookie);
  await app.register(rateLimit, {
    max: options.rateLimitMax ?? 300,
    timeWindow: '1 minute'
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;

    if (statusCode >= 500) {
      request.log.error(error);
      reply.code(500).send({ error: 'Erro interno do servidor.' });
      return;
    }

    if (statusCode === 429) {
      reply.code(429).send({ error: 'Muitas tentativas. Tente novamente mais tarde.' });
      return;
    }

    if (statusCode === 400) {
      reply.code(400).send({ error: 'Requisição inválida.' });
      return;
    }

    reply.code(statusCode).send({ error: error.message });
  });

  app.get('/health', async () => ({ status: 'ok' }));

  await app.register(
    async (api) => {
      api.addHook('onRequest', resolveTenant);
      api.addHook('onRequest', csrfProtection);

      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(publicRoutes, { prefix: '/public' });
      await api.register(auditRoutes);
    },
    { prefix: '/api' }
  );

  return app;
}
