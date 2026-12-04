import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const migrationsDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export async function migrate(ownerUrl: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();

  try {
    await client.query(
      'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())'
    );

    const appliedResult = await client.query<{ name: string }>('select name from schema_migrations');
    const applied = new Set(appliedResult.rows.map((row) => row.name));

    const entries = await readdir(migrationsDirectory);
    const files = entries.filter((entry) => entry.endsWith('.sql')).sort();

    const executed: string[] = [];

    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }

      const statements = await readFile(path.join(migrationsDirectory, file), 'utf8');

      await client.query('begin');
      try {
        await client.query(statements);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
        executed.push(file);
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }

    return executed;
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

  if (!ownerUrl) {
    console.error('DATABASE_OWNER_URL ou DATABASE_URL precisa estar definida para executar as migrações.');
    process.exit(1);
  }

  const executed = await migrate(ownerUrl);
  console.log(
    executed.length === 0
      ? 'Nenhuma migração pendente.'
      : `Migrações aplicadas: ${executed.join(', ')}`
  );
}
