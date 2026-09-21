import { Request, Response, NextFunction } from 'express'
import * as authService                    from './auth.service'

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.registerUser(req.body)
    res.status(201).json({ success: true, data: result })
  } catch (err) { next(err) }
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { accessToken, refreshToken, user, refreshCookieOpts, accessCookieOpts } =
      await authService.loginUser(req.body)
    res.cookie('bangme_refresh', refreshToken, refreshCookieOpts)
    res.cookie('bangme_access',  accessToken,  accessCookieOpts)
    res.json({ success: true, data: { accessToken, user } })
  } catch (err: any) {
    if (err?.devVerifyUrl) {
      res.status(403).json({ success: false, message: err.message, devVerifyUrl: err.devVerifyUrl })
      return
    }
    next(err)
  }
}

export async function logout(_req: Request, res: Response) {
  const IS_PROD = process.env.NODE_ENV === 'production'
  const clearOpts = { path: '/', secure: IS_PROD, sameSite: (IS_PROD ? 'none' : 'strict') as 'none' | 'strict' }
  res.clearCookie('bangme_refresh', clearOpts)
  res.clearCookie('bangme_access',  clearOpts)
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

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.forgotPassword(req.body)
    // Always return 200 to avoid email enumeration
    res.json({ success: true, message: 'If that email is registered you will receive a reset link shortly.' })
  } catch (err) { next(err) }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.resetPassword(req.body)
    res.json({ success: true, message: 'Password updated. You can now log in.' })
  } catch (err) { next(err) }
}

export async function verifyEmail(req: Request, res: Response, next: NextFunction) {
  try {
    const { accessToken, refreshToken, user, refreshCookieOpts, accessCookieOpts } =
      await authService.verifyEmail(req.body.token)
    res.cookie('bangme_refresh', refreshToken, refreshCookieOpts)
    res.cookie('bangme_access',  accessToken,  accessCookieOpts)
    res.json({ success: true, data: { accessToken, user } })
  } catch (err) { next(err) }
}

export async function resendVerification(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.resendVerification(req.body.email)
    res.json({ success: true, message: 'If your email is registered and unverified, a new verification link has been sent.', ...result })
  } catch (err) { next(err) }
}
