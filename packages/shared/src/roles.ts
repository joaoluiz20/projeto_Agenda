export const TENANT_ROLES = ['TENANT_ADMIN', 'MANAGER', 'PROFESSIONAL'] as const;

export type TenantRole = (typeof TENANT_ROLES)[number];
