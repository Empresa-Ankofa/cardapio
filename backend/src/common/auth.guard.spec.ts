import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AdminGuard } from './auth.guard.js';

function contextFor(request: Record<string, any>) {
  return { switchToHttp: () => ({ getRequest: () => request }) } as never;
}

describe('AdminGuard', () => {
  const guard = new AdminGuard();

  it('allows the main admin in every admin section', () => {
    expect(guard.canActivate(contextFor({ user: { role: 'ADMIN' }, baseUrl: '/api/admin', route: { path: 'requests' }, method: 'GET' }))).toBe(true);
  });

  it('allows platform staff only in sections assigned to them', () => {
    expect(guard.canActivate(contextFor({ user: { role: 'PLATFORM_STAFF', admin_permissions: ['requests'] }, baseUrl: '/api/admin', route: { path: 'requests' }, method: 'GET' }))).toBe(true);
    expect(() => guard.canActivate(contextFor({ user: { role: 'PLATFORM_STAFF', admin_permissions: ['requests'] }, baseUrl: '/api/admin', route: { path: 'plans' }, method: 'GET' }))).toThrow(ForbiddenException);
  });
});