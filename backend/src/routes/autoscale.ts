import { Router } from 'express';
import {
  createAutoscaleGroup,
  evaluateAutoscaleGroup,
  listAutoscaleGroups,
} from '../domain/autoscale.js';
import { badRequest, forbidden } from '../domain/errors.js';
import { asyncHandler, requireAuth } from '../middleware/auth.js';

export const autoscaleRouter = Router();

autoscaleRouter.get(
  '/autoscale-groups',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const groups = await listAutoscaleGroups({
      role: auth.role,
      tenantId: auth.tenantId,
    });
    res.status(200).json({ groups });
  }),
);

autoscaleRouter.post(
  '/autoscale-groups',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;

    const rawTenant = body.tenantId ?? body.tenant ?? body.tenant_id;
    let resolvedTenantId: unknown = rawTenant;

    if (auth.role === 'tenant') {
      if (rawTenant === undefined || rawTenant === null || rawTenant === '') {
        resolvedTenantId = auth.tenantId;
      } else if (typeof rawTenant === 'string' && rawTenant.trim() !== auth.tenantId) {
        throw forbidden(
          'FORBIDDEN',
          'Tenant isolation violation',
          `Tenant "${auth.tenantId}" cannot create auto-scale groups for tenant "${rawTenant.trim()}".`,
        );
      } else if (typeof rawTenant !== 'string') {
        throw badRequest(
          'INVALID_INPUT',
          'Invalid auto-scale group input',
          'Field "tenantId" must be a valid tenant identifier.',
        );
      }
    }

    const result = await createAutoscaleGroup({
      name: body.name,
      tenantId: resolvedTenantId,
      osImageId: body.osImageId ?? body.osImage ?? body.os_image_id,
      vcpuPerReplica: body.vcpuPerReplica ?? body.vcpu ?? body.vcpu_per_replica,
      ramGbPerReplica: body.ramGbPerReplica ?? body.ramGb ?? body.ram ?? body.ram_gb_per_replica,
      minReplicas: body.minReplicas ?? body.min_replicas,
      maxReplicas: body.maxReplicas ?? body.max_replicas,
      targetCpuPct: body.targetCpuPct ?? body.target_cpu_pct,
      currentLoadPct: body.currentLoadPct ?? body.current_load_pct,
      actor: auth.actor,
    });

    res.status(201).json(result);
  }),
);

autoscaleRouter.post(
  '/autoscale-groups/:id/evaluate',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const simulatedLoadPct =
      body.simulatedLoadPct ?? body.simulated_load_pct ?? body.loadPct;

    const result = await evaluateAutoscaleGroup({
      groupId: req.params.id,
      simulatedLoadPct,
      auth,
    });

    res.status(200).json(result);
  }),
);
