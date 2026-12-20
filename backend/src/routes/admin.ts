import { Router } from 'express';
import { getConfig, type PlacementPolicy } from '../config.js';
import { query } from '../db/pool.js';
import { badRequest } from '../domain/errors.js';
import { asyncHandler, requireAdmin, requireAuth } from '../middleware/auth.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

adminRouter.patch(
  '/policy',
  asyncHandler(async (req, res) => {
    const cfg = getConfig();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawPolicy = typeof body.policy === 'string' ? body.policy.trim().toLowerCase() : '';

    if (!(cfg.placement.allowedPolicies as string[]).includes(rawPolicy)) {
      throw badRequest(
        'INVALID_POLICY',
        'Invalid placement policy',
        `Policy "${String(body.policy ?? '')}" is not valid. Allowed policies: ${cfg.placement.allowedPolicies.join(', ')}.`,
        { allowedPolicies: cfg.placement.allowedPolicies },
      );
    }

    const policy = rawPolicy as PlacementPolicy;
    await query(
      `
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('placement_policy', $1, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
      `,
      [policy],
    );

    res.status(200).json({ placementPolicy: policy });
  }),
);
