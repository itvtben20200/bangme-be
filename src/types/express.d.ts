import type { Request } from 'express'
import type { TokenPayload } from '@/lib/jwt'

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload
    }
  }
}
