import { Request, Response, NextFunction } from 'express';
import { healthService } from './service.js';

export const getHealthHandler = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const health = await healthService.getHealth();
    const httpStatus = health.status === 'ok' ? 200 : 503;
    res.status(httpStatus).json({
      data: health,
      meta: null,
    });
  } catch (error) {
    next(error);
  }
};

