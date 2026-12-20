import { Router } from 'express';
import { badRequest, forbidden } from '../domain/errors.js';
import {
  createVm,
  listVms,
  migrateVm,
  startVm,
  stopVm,
  terminateVm,
} from '../domain/lifecycle.js';
import { asyncHandler, requireAuth } from '../middleware/auth.js';

export const vmsRouter = Router();

vmsRouter.use(requireAuth);

vmsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const queryTenantId =
      typeof req.query.tenantId === 'string' && req.query.tenantId.trim().length > 0
        ? req.query.tenantId.trim()
        : undefined;
    const status =
      typeof req.query.status === 'string' && req.query.status.trim().length > 0
        ? req.query.status.trim().toUpperCase()
        : undefined;

    if (auth.role === 'tenant') {
      if (queryTenantId && queryTenantId !== auth.tenantId) {
        throw forbidden(
          'FORBIDDEN',
          'Tenant isolation violation',
          `Tenant "${auth.tenantId}" cannot list VMs for tenant "${queryTenantId}".`,
        );
      }
      const vms = await listVms({ tenantId: auth.tenantId, status });
      res.status(200).json({ vms });
      return;
    }

    const vms = await listVms({ tenantId: queryTenantId, status });
    res.status(200).json({ vms });
  }),
);

vmsRouter.post(
  '/',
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
          `Tenant "${auth.tenantId}" cannot provision VMs for tenant "${rawTenant.trim()}".`,
        );
      } else if (typeof rawTenant !== 'string') {
        throw badRequest(
          'INVALID_INPUT',
          'Invalid VM input',
          'Field "tenantId" must be a valid tenant identifier.',
        );
      }
    }

    const rawRam = body.ramGb ?? body.ram ?? body.ram_gb;
    const rawOsImage = body.osImageId ?? body.osImage ?? body.os_image_id;

    const result = await createVm({
      name: body.name,
      tenantId: resolvedTenantId,
      vcpu: body.vcpu,
      ramGb: rawRam,
      osImageId: rawOsImage,
      actor: auth.actor,
    });

    res.status(201).json(result);
  }),
);

vmsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const vmId = req.params.id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';

    if (action === 'stop') {
      const result = await stopVm({
        vmId,
        actor: auth.actor,
        requesterRole: auth.role,
        requesterTenantId: auth.tenantId,
      });
      res.status(200).json(result);
      return;
    }

    if (action === 'start') {
      const result = await startVm({
        vmId,
        actor: auth.actor,
        requesterRole: auth.role,
        requesterTenantId: auth.tenantId,
      });
      res.status(200).json(result);
      return;
    }

    if (action === 'terminate') {
      const reason = typeof body.reason === 'string' ? body.reason : undefined;
      const result = await terminateVm({
        vmId,
        actor: auth.actor,
        requesterRole: auth.role,
        requesterTenantId: auth.tenantId,
        reason,
      });
      res.status(200).json(result);
      return;
    }

    if (action === 'migrate') {
      const targetHostId = body.targetHostId ?? body.target_host_id;
      const reason = typeof body.reason === 'string' ? body.reason : undefined;
      const result = await migrateVm({
        vmId,
        targetHostId,
        actor: auth.actor,
        requesterRole: auth.role,
        reason,
      });
      res.status(200).json(result);
      return;
    }

    throw badRequest(
      'INVALID_ACTION',
      'Invalid VM lifecycle action',
      `Action "${String(body.action ?? '')}" is not supported. Expected one of: start, stop, terminate, migrate.`,
    );
  }),
);
