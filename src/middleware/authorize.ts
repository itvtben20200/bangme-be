import { Request, Response, NextFunction } from 'express'
import type { Role }                        from '@prisma/client'

/**
 * Role-based access guard. Use after `authenticate`.
 *
 * @example
 * router.get('/stats', authenticate, authorize('admin'), handler)
 * router.post('/post', authenticate, authorize('creator', 'admin'), handler)
 */
export function authorize(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Not authenticated' })
      return
    }
    if (!roles.includes(req.user.role as Role)) {
      res.status(403).json({ success: false, message: 'Forbidden' })
      return
    }
    next()
  }
}
