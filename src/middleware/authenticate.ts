import { Request, Response, NextFunction } from 'express'
import { verifyAccessToken }               from '@/lib/jwt'

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization
    const token =
      (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null) ??
      req.cookies?.bangme_access as string | undefined

    if (!token) {
      res.status(401).json({ success: false, message: 'Not authenticated' })
      return
    }

    const payload = await verifyAccessToken(token)
    req.user = payload
    next()
  } catch {
    res.status(401).json({ success: false, message: 'Invalid or expired token' })
  }
}
