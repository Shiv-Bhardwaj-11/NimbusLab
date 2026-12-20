import { Router } from 'express';
import { getConfig } from '../config.js';
import { query } from '../db/pool.js';
import { readClusterSettings } from '../domain/placement.js';
import { asyncHandler } from '../middleware/auth.js';

export const configRouter = Router();

configRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const cfg = getConfig();
    const settings = await readClusterSettings({ query });

    res.status(200).json({
      cluster: cfg.cluster,
      placement: cfg.placement,
      placementPolicy: settings.placementPolicy,
      examMode: {
        enabled: settings.examModeEnabled,
        allowedTenant: settings.examModeAllowedTenant,
      },
      billing: cfg.billing,
      osImages: cfg.osImages,
      energyModel: cfg.energyModel,
      abesLabPresets: cfg.abesLabPresets,
    });
  }),
);
