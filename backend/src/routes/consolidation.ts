import { Router } from 'express';
import {
  applyConsolidationPlan,
  generateConsolidationPlan,
  getClusterHeatmap,
} from '../domain/consolidation.js';
import { badRequest } from '../domain/errors.js';
import { asyncHandler, requireAdmin, requireAuth } from '../middleware/auth.js';

export const consolidationRouter = Router();

consolidationRouter.get(
  '/hosts/heatmap',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const heatmap = await getClusterHeatmap({
      role: auth.role,
      tenantId: auth.tenantId,
    });
    res.status(200).json(heatmap);
  }),
);

consolidationRouter.post(
  '/admin/consolidation/plan',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const plan = await generateConsolidationPlan();
    res.status(200).json(plan);
  }),
);

consolidationRouter.post(
  '/admin/consolidation/apply',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;

    const rawFingerprint = body.planFingerprint ?? body.fingerprint;
    let planFingerprint: string | undefined;
    if (rawFingerprint !== undefined) {
      if (typeof rawFingerprint !== 'string' || rawFingerprint.trim().length === 0) {
        throw badRequest(
          'INVALID_INPUT',
          'Invalid consolidation plan fingerprint',
          'Field "planFingerprint" must be a non-empty string when provided.',
        );
      }
      planFingerprint = rawFingerprint.trim();
    }

    let requestedMigrations:
      | Array<{ vmId: string; fromHostId?: string; toHostId: string }>
      | undefined;
    if (body.migrations !== undefined) {
      if (!Array.isArray(body.migrations)) {
        throw badRequest(
          'INVALID_INPUT',
          'Invalid consolidation migrations list',
          'Field "migrations" must be an array of { vmId, fromHostId?, toHostId }.',
        );
      }
      requestedMigrations = body.migrations.map((item, idx) => {
        if (!item || typeof item !== 'object') {
          throw badRequest(
            'INVALID_INPUT',
            'Invalid migration entry',
            `Migration entry at index ${idx} must be an object.`,
          );
        }
        const entry = item as Record<string, unknown>;
        if (typeof entry.vmId !== 'string' || entry.vmId.trim().length === 0) {
          throw badRequest(
            'INVALID_INPUT',
            'Invalid migration entry',
            `Migration entry at index ${idx} is missing "vmId".`,
          );
        }
        if (typeof entry.toHostId !== 'string' || entry.toHostId.trim().length === 0) {
          throw badRequest(
            'INVALID_INPUT',
            'Invalid migration entry',
            `Migration entry at index ${idx} is missing "toHostId".`,
          );
        }
        const fromHostId =
          typeof entry.fromHostId === 'string' && entry.fromHostId.trim().length > 0
            ? entry.fromHostId.trim()
            : undefined;
        return {
          vmId: entry.vmId.trim(),
          fromHostId,
          toHostId: entry.toHostId.trim(),
        };
      });
    }

    const result = await applyConsolidationPlan({
      actor: auth.actor,
      planFingerprint,
      requestedMigrations,
    });
    res.status(200).json(result);
  }),
);
