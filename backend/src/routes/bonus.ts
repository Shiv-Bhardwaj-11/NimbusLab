import { Router } from 'express';
import { abesRouter } from './abes.js';
import { autoscaleRouter } from './autoscale.js';
import { consolidationRouter } from './consolidation.js';
import { sizerRouter } from './sizer.js';

export const bonusRouter = Router();

bonusRouter.use(consolidationRouter);
bonusRouter.use(autoscaleRouter);
bonusRouter.use(sizerRouter);
bonusRouter.use(abesRouter);

export default bonusRouter;
