import { Request, Response, NextFunction } from 'express'
import * as authService                    from './auth.service'

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const { accessToken, refreshToken, user, refreshCookieOpts, accessCookieOpts } =
      await authService.registerUser(req.body)
    res.cookie('bangme_refresh', refreshToken, refreshCookieOpts)
    res.cookie('bangme_access',  accessToken,  accessCookieOpts)
    res.status(201).json({ success: true, data: { accessToken, user } })
  } catch (err) { next(err) }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { accessToken, refreshToken, user, refreshCookieOpts, accessCookieOpts } =
      await authService.loginUser(req.body)
    res.cookie('bangme_refresh', refreshToken, refreshCookieOpts)
    res.cookie('bangme_access',  accessToken,  accessCookieOpts)
    res.json({ success: true, data: { accessToken, user } })
  } catch (err) { next(err) }
}

export async function logout(_req: Request, res: Response) {
  res.clearCookie('bangme_refresh', { path: '/' })
  res.clearCookie('bangme_access',  { path: '/' })
  res.json({ success: true })
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.bangme_refresh as string | undefined
    if (!token) {
      res.status(401).json({ success: false, message: 'No refresh token' })
      return
    }
    const { accessToken, accessCookieOpts } = await authService.refreshAccessToken(token)
    res.cookie('bangme_access', accessToken, accessCookieOpts)
    res.json({ success: true, data: { accessToken } })
  } catch (err) { next(err) }
}

export async function me(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await authService.getMe(req.user!.sub!)
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
}
