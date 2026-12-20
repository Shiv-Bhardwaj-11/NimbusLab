import { Router } from 'express';
import { getTenantBill } from '../domain/billing.js';
import { assertTenantAccess, asyncHandler, requireAuth } from '../middleware/auth.js';

export const billingRouter = Router();

billingRouter.get(
  '/tenants/:id/bill',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const tenantId = req.params.id;
    assertTenantAccess(auth, tenantId);

    const rawAsOf =
      typeof req.query.as_of === 'string' ? req.query.as_of : undefined;
    const bill = await getTenantBill(tenantId, rawAsOf);

    res.status(200).json(bill);
  }),
);
