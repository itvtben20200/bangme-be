import { Request, Response, NextFunction } from 'express'
import { ZodError }                        from 'zod'
import pino                                from 'pino'

const logger = pino()

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message)
    this.name = 'AppError'
    Error.captureStackTrace(this, this.constructor)
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      code:    err.code,
    })
    return
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      success: false,
      message: 'Validation failed',
      errors:  err.flatten().fieldErrors,
    })
    return
  }

  logger.error(err, 'Unhandled error')
  res.status(500).json({
    success: false,
    message: 'Internal server error',
  })
}
