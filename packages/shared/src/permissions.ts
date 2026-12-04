import type { TenantRole } from './roles.js';

export const PERMISSIONS = [
  'services:manage',
  'professionals:manage',
  'customers:manage',
  'appointments:manage',
  'appointments:own:read',
  'appointments:own:manage',
  'schedule:manage',
  'schedule:own:manage',
  'settings:read',
  'settings:manage',
  'users:manage',
  'audit:read'
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<TenantRole, readonly Permission[]> = {
  TENANT_ADMIN: PERMISSIONS,
  MANAGER: [
    'services:manage',
    'professionals:manage',
    'customers:manage',
    'appointments:manage',
    'schedule:manage',
    'settings:read'
  ],
  PROFESSIONAL: ['appointments:own:read', 'appointments:own:manage', 'schedule:own:manage']
};

export function hasPermission(role: TenantRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
