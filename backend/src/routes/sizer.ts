import { Router } from 'express';
import { recommendVmSize } from '../domain/sizer.js';
import { asyncHandler } from '../middleware/auth.js';

export const sizerRouter = Router();

sizerRouter.post(
  '/sizer/recommend',
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawPrompt = body.prompt ?? body.description;
    const recommendation = recommendVmSize(rawPrompt);
    res.status(200).json(recommendation);
  }),
);
