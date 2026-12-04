import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS, hasPermission } from '../src/permissions.js';
import { TENANT_ROLES } from '../src/roles.js';

describe('permissões por papel', () => {
  it('TENANT_ADMIN possui todas as permissões', () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission('TENANT_ADMIN', permission)).toBe(true);
    }
    expect(ROLE_PERMISSIONS.TENANT_ADMIN).toHaveLength(PERMISSIONS.length);
  });

  it('PROFESSIONAL não possui users:manage nem services:manage', () => {
    expect(hasPermission('PROFESSIONAL', 'users:manage')).toBe(false);
    expect(hasPermission('PROFESSIONAL', 'services:manage')).toBe(false);
  });

  it('MANAGER não possui users:manage', () => {
    expect(hasPermission('MANAGER', 'users:manage')).toBe(false);
  });

  it('todo papel declarado possui entrada no mapa de permissões', () => {
    for (const role of TENANT_ROLES) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
    }
  });
});
