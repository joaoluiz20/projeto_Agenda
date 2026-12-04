do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_runtime') then
    create role app_runtime nologin nosuperuser nobypassrls nocreatedb nocreaterole;
  end if;
end
$$;

create function app_current_tenant() returns uuid language sql stable as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table tenant_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  host text not null unique check (host = lower(host)),
  status text not null default 'pending' check (status in ('pending', 'verified', 'active', 'disabled')),
  verification_token text not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants (id) on delete cascade,
  email text not null check (email = lower(email)),
  name text not null,
  password_hash text not null,
  role text not null check (role in ('TENANT_ADMIN', 'MANAGER', 'PROFESSIONAL')),
  status text not null default 'active' check (status in ('active', 'blocked')),
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  unique (tenant_id, email),
  unique (tenant_id, id)
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);

create table password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, user_id) references users (tenant_id, id) on delete cascade
);

create table login_attempts (
  tenant_id uuid not null references tenants (id) on delete cascade,
  key text not null,
  failures int not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  primary key (tenant_id, key)
);

create table audit_logs (
  id bigserial primary key,
  tenant_id uuid references tenants (id) on delete set null,
  actor_user_id uuid,
  action text not null,
  target_type text,
  target_id text,
  ip text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table platform_admins (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'blocked')),
  created_at timestamptz not null default now()
);

alter table users enable row level security;
alter table users force row level security;
create policy tenant_isolation on users
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());

alter table sessions enable row level security;
alter table sessions force row level security;
create policy tenant_isolation on sessions
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());

alter table password_reset_tokens enable row level security;
alter table password_reset_tokens force row level security;
create policy tenant_isolation on password_reset_tokens
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());

alter table login_attempts enable row level security;
alter table login_attempts force row level security;
create policy tenant_isolation on login_attempts
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());

alter table audit_logs enable row level security;
alter table audit_logs force row level security;
create policy tenant_isolation on audit_logs
  using (tenant_id = app_current_tenant())
  with check (tenant_id = app_current_tenant());

grant usage on schema public to app_runtime;

grant select, insert, update on tenants to app_runtime;
grant select, insert, update on tenant_domains to app_runtime;
grant select, insert, update, delete on users to app_runtime;
grant select, insert, update, delete on sessions to app_runtime;
grant select, insert, update, delete on password_reset_tokens to app_runtime;
grant select, insert, update, delete on login_attempts to app_runtime;
grant select, insert on audit_logs to app_runtime;
grant usage, select on sequence audit_logs_id_seq to app_runtime;

create index users_tenant_id_role_idx on users (tenant_id, role);
create index sessions_tenant_id_user_id_idx on sessions (tenant_id, user_id);
create index sessions_expires_at_idx on sessions (expires_at);
