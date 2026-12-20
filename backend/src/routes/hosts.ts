import { Router } from 'express';
import { query } from '../db/pool.js';
import { mapVmRow } from '../domain/lifecycle.js';
import { computeHostSnapshots, type HostRow, type VmRow } from '../domain/placement.js';
import { asyncHandler, parseOptionalAuth } from '../middleware/auth.js';

export const hostsRouter = Router();

hostsRouter.get(
  '/',
  parseOptionalAuth,
  asyncHandler(async (req, res) => {
    const [hostsRes, vmsRes] = await Promise.all([
      query<HostRow>('SELECT * FROM hosts ORDER BY sort_order ASC'),
      query<VmRow>(
        "SELECT * FROM vms WHERE status <> 'TERMINATED' ORDER BY created_at ASC, id ASC",
      ),
    ]);

    const snapshots = computeHostSnapshots(hostsRes.rows, vmsRes.rows);
    const auth = req.auth;

    const payload = snapshots.map((h) => {
      const hostVms = [...h.runningVms, ...h.stoppedVms];
      let scopedVms: ReturnType<typeof mapVmRow>[] = [];
      if (auth?.role === 'admin') {
        scopedVms = hostVms.map(mapVmRow);
      } else if (auth?.role === 'tenant' && auth.tenantId) {
        scopedVms = hostVms.filter((v) => v.tenant_id === auth.tenantId).map(mapVmRow);
      }

      return {
        id: h.hostId,
        hostId: h.hostId,
        name: h.name,
        sortOrder: h.sortOrder,
        physicalCores: h.physicalCores,
        physicalRamGb: h.physicalRamGb,
        virtualVcpu: h.virtualVcpu,
        virtualRamGb: h.virtualRamGb,
        usedVcpu: h.usedVcpu,
        freeVcpu: h.freeVcpu,
        usedRamGb: h.usedRamGb,
        freeRamGb: h.freeRamGb,
        runningVmCount: h.runningVmCount,
        stoppedVmCount: h.stoppedVmCount,
        cpuUtilizationPct: h.cpuUtilizationPct,
        ramUtilizationPct: h.ramUtilizationPct,
        vms: scopedVms,
      };
    });

    res.status(200).json(payload);
  }),
);
