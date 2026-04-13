import { Request, Response, NextFunction } from 'express'
import { ZodSchema, ZodError }             from 'zod'

type Target = 'body' | 'params' | 'query'

/**
 * Zod validation middleware.
 *
 * @example router.post('/', validate(registerSchema), handler)
 * @example router.get('/:id', validate(idSchema, 'params'), handler)
 */
export function validate(schema: ZodSchema, target: Target = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[target])
    if (!result.success) {
      res.status(422).json({
        success: false,
        message: 'Validation failed',
        errors:  result.error.flatten().fieldErrors,
      })
      return
    }
    req[target] = result.data
    next()
  }
}
