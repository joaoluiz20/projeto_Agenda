import { z } from 'zod';

const booleanFlag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((value) => value === 'true');

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  PUBLIC_BASE_DOMAIN: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DATABASE_OWNER_URL: z.string().min(1).optional(),
  APP_RUNTIME_PASSWORD: z.string().min(1).optional(),
  DEV_SEED_PASSWORD: z.string().min(1).optional(),
  ALLOW_PUBLIC_SIGNUP: booleanFlag('false'),
  COOKIE_SECURE: booleanFlag('false'),
  TRUST_PROXY: booleanFlag('false')
});

export type AppConfig = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  publicBaseDomain: string;
  databaseUrl: string;
  databaseOwnerUrl: string | null;
  appRuntimePassword: string | null;
  devSeedPassword: string | null;
  allowPublicSignup: boolean;
  cookieSecure: boolean;
  trustProxy: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuração de ambiente inválida: ${details}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    publicBaseDomain: parsed.data.PUBLIC_BASE_DOMAIN,
    databaseUrl: parsed.data.DATABASE_URL,
    databaseOwnerUrl: parsed.data.DATABASE_OWNER_URL ?? null,
    appRuntimePassword: parsed.data.APP_RUNTIME_PASSWORD ?? null,
    devSeedPassword: parsed.data.DEV_SEED_PASSWORD ?? null,
    allowPublicSignup: parsed.data.ALLOW_PUBLIC_SIGNUP,
    cookieSecure: parsed.data.COOKIE_SECURE,
    trustProxy: parsed.data.TRUST_PROXY
  };
}
