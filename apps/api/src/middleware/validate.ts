import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { ApiError, ErrorDetail } from '../lib/errors.js';

export interface RequestValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

const mapZodErrors = (error: ZodError, source: string): ErrorDetail[] => {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : source,
    issue: issue.message,
  }));
};

export const validateRequest = (schemas: RequestValidationSchemas) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: ErrorDetail[] = [];

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        details.push(...mapZodErrors(result.error, 'params'));
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        details.push(...mapZodErrors(result.error, 'query'));
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body ?? {});
      if (!result.success) {
        details.push(...mapZodErrors(result.error, 'body'));
      } else {
        // Assign stripped/validated payload so unknown fields are ignored
        req.body = result.data;
      }
    }

    if (details.length > 0) {
      next(new ApiError('INVALID_REQUEST', 400, 'Validation failed.', details));
      return;
    }

    next();
  };
};
