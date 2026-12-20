import { Router } from 'express';
import { forbidden } from '../domain/errors.js';
import { listEvents } from '../domain/lifecycle.js';
import { asyncHandler, requireAuth } from '../middleware/auth.js';

export const eventsRouter = Router();

eventsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const queryTenantId =
      typeof req.query.tenantId === 'string' && req.query.tenantId.trim().length > 0
        ? req.query.tenantId.trim()
        : undefined;
    const vmId =
      typeof req.query.vmId === 'string' && req.query.vmId.trim().length > 0
        ? req.query.vmId.trim()
        : undefined;
    const limit =
      typeof req.query.limit === 'string' && req.query.limit.trim().length > 0
        ? Number(req.query.limit)
        : undefined;

    if (auth.role === 'tenant') {
      if (queryTenantId && queryTenantId !== auth.tenantId) {
        throw forbidden(
          'FORBIDDEN',
          'Tenant isolation violation',
          `Tenant "${auth.tenantId}" cannot view event logs for tenant "${queryTenantId}".`,
        );
      }
      const events = await listEvents({ tenantId: auth.tenantId, vmId, limit });
      res.status(200).json({ events });
      return;
    }

    const events = await listEvents({ tenantId: queryTenantId, vmId, limit });
    res.status(200).json({ events });
  }),
);
