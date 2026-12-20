import { Router } from 'express';
import { getAbesLabControls, updateExamMode, upsertLabQuota } from '../domain/abes.js';
import { asyncHandler, requireAdmin, requireAuth } from '../middleware/auth.js';

export const abesRouter = Router();

abesRouter.get(
  '/abes/lab-controls',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await getAbesLabControls(req.auth!);
    res.status(200).json(result);
  }),
);

abesRouter.patch(
  '/admin/abes/exam-mode',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await updateExamMode({
      enabled: body.enabled,
      allowedTenant: body.allowedTenant ?? body.allowed_tenant,
    });
    res.status(200).json(result);
  }),
);

abesRouter.put(
  '/admin/abes/quotas/:tenantId',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await upsertLabQuota({
      tenantId: req.params.tenantId,
      label: body.label,
      maxVcpu: body.maxVcpu ?? body.max_vcpu,
      maxRamGb: body.maxRamGb ?? body.max_ram_gb,
    });
    res.status(200).json(result);
  }),
);
