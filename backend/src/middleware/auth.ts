import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { forbidden, unauthorized } from '../domain/errors.js';
import type { CallerRole } from '../domain/lifecycle.js';

export interface AuthContext {
  role: CallerRole;
  tenantId?: string;
  actor: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext | null;
    }
  }
}

function readSingleHeader(req: Request, name: string): string | undefined {
  const raw = req.header(name);
  if (raw === undefined) {
    return undefined;
  }
  return raw.trim();
}

export function extractAuthContext(req: Request): AuthContext | null {
  const rawRole = readSingleHeader(req, 'x-role');
  const rawTenantId = readSingleHeader(req, 'x-tenant-id');

  if (rawRole === undefined && rawTenantId === undefined) {
    return null;
  }

  let role: CallerRole;
  if (rawRole === undefined || rawRole === '') {
    if (rawRole === '') {
      throw unauthorized(
        'INVALID_ROLE',
        'Invalid role header',
        'Header "X-Role" cannot be empty; expected "admin" or "tenant".',
      );
    }
    // X-Tenant-Id provided without X-Role -> defaults to "tenant"
    role = 'tenant';
  } else {
    const normalized = rawRole.toLowerCase();
    if (normalized !== 'admin' && normalized !== 'tenant') {
      throw unauthorized(
        'INVALID_ROLE',
        'Invalid role header',
        `Header "X-Role" must be "admin" or "tenant" (received "${rawRole}").`,
      );
    }
    role = normalized;
  }

  if (role === 'tenant') {
    if (!rawTenantId || rawTenantId.length === 0) {
      throw unauthorized(
        'MISSING_TENANT_ID',
        'Missing tenant identifier',
        'Header "X-Tenant-Id" is required when "X-Role" is "tenant".',
      );
    }
    return {
      role: 'tenant',
      tenantId: rawTenantId,
      actor: `tenant:${rawTenantId}`,
    };
  }

  return {
    role: 'admin',
    actor: 'admin',
  };
}

export function parseOptionalAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    req.auth = extractAuthContext(req);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    const ctx = extractAuthContext(req);
    if (!ctx) {
      throw unauthorized(
        'AUTH_REQUIRED',
        'Authentication headers required',
        'Provide "X-Role: admin" or "X-Role: tenant" with "X-Tenant-Id".',
      );
    }
    req.auth = ctx;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  try {
    const ctx = req.auth ?? extractAuthContext(req);
    if (!ctx) {
      throw unauthorized(
        'AUTH_REQUIRED',
        'Authentication headers required',
        'Provide "X-Role: admin" to access administrator endpoints.',
      );
    }
    req.auth = ctx;
    if (ctx.role !== 'admin') {
      throw forbidden(
        'FORBIDDEN',
        'Admin role required',
        `Role "${ctx.role}" is not authorized to perform this administrator action.`,
      );
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function assertTenantAccess(auth: AuthContext, targetTenantId: string): void {
  if (auth.role === 'admin') {
    return;
  }
  if (auth.tenantId !== targetTenantId) {
    throw forbidden(
      'FORBIDDEN',
      'Tenant isolation violation',
      `Tenant "${auth.tenantId}" cannot access resources belonging to tenant "${targetTenantId}".`,
    );
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
