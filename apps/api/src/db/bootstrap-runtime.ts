import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export async function bootstrapRuntime(ownerUrl: string, runtimePassword: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();

  try {
    await client.query(`select set_config('app.runtime_password', $1, false)`, [runtimePassword]);

    await client.query(`
      do $$
      declare
        runtime_password text := current_setting('app.runtime_password');
      begin
        if not exists (select 1 from pg_roles where rolname = 'app_runtime') then
          create role app_runtime nologin nosuperuser nobypassrls nocreatedb nocreaterole;
        end if;
        execute format('alter role app_runtime with login password %L', runtime_password);
      end
      $$;
    `);
  } finally {
    await client.end();
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isMainModule()) {
  const ownerUrl = process.env.DATABASE_OWNER_URL ?? process.env.DATABASE_URL;
  const runtimePassword = process.env.APP_RUNTIME_PASSWORD;

  if (!ownerUrl) {
    console.error('DATABASE_OWNER_URL ou DATABASE_URL precisa estar definida para configurar o role de runtime.');
    process.exit(1);
  }

  if (!runtimePassword) {
    console.error('APP_RUNTIME_PASSWORD precisa estar definida para configurar o role de runtime.');
    process.exit(1);
  }

  await bootstrapRuntime(ownerUrl, runtimePassword);
  console.log('Role app_runtime configurado.');
}
