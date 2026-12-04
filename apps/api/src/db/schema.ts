import type { ColumnType, Generated } from 'kysely';

export type TimestampColumn = ColumnType<Date, Date | string | undefined, Date | string>;

export type NullableTimestampColumn = ColumnType<
  Date | null,
  Date | string | null | undefined,
  Date | string | null
>;

export interface TenantsTable {
  id: Generated<string>;
  slug: string;
  name: string;
  status: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface TenantDomainsTable {
  id: Generated<string>;
  tenant_id: string;
  host: string;
  status: Generated<string>;
  verification_token: string;
  verified_at: NullableTimestampColumn;
  created_at: Generated<Date>;
}

export interface UsersTable {
  id: Generated<string>;
  tenant_id: string;
  email: string;
  name: string;
  password_hash: string;
  role: string;
  status: Generated<string>;
  created_at: Generated<Date>;
  last_login_at: NullableTimestampColumn;
}

export interface SessionsTable {
  id: Generated<string>;
  tenant_id: string;
  user_id: string;
  token_hash: string;
  created_at: Generated<Date>;
  last_seen_at: Generated<Date>;
  expires_at: TimestampColumn;
  revoked_at: NullableTimestampColumn;
}

export interface PasswordResetTokensTable {
  id: Generated<string>;
  tenant_id: string;
  user_id: string;
  token_hash: string;
  expires_at: TimestampColumn;
  used_at: NullableTimestampColumn;
  created_at: Generated<Date>;
}

export interface LoginAttemptsTable {
  tenant_id: string;
  key: string;
  failures: Generated<number>;
  window_started_at: Generated<Date>;
  locked_until: NullableTimestampColumn;
}

export interface AuditLogsTable {
  id: Generated<string>;
  tenant_id: string | null;
  actor_user_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  ip: string | null;
  metadata: Generated<unknown>;
  created_at: Generated<Date>;
}

export interface PlatformAdminsTable {
  id: Generated<string>;
  email: string;
  password_hash: string;
  status: Generated<string>;
  created_at: Generated<Date>;
}

export interface Database {
  tenants: TenantsTable;
  tenant_domains: TenantDomainsTable;
  users: UsersTable;
  sessions: SessionsTable;
  password_reset_tokens: PasswordResetTokensTable;
  login_attempts: LoginAttemptsTable;
  audit_logs: AuditLogsTable;
  platform_admins: PlatformAdminsTable;
}
