import { Router } from 'express'
import bcrypt            from 'bcryptjs'
import { validate }      from '@/middleware/validate'
import { authenticate }  from '@/middleware/authenticate'
import { prisma }        from '@/lib/prisma'
import { AppError }      from '@/middleware/errorHandler'
import { z }             from 'zod'
import { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, verifyEmailSchema, resendVerificationSchema } from './auth.schema'
import * as ctrl from './auth.controller'

const router = Router()

// POST /api/auth/register
router.post('/register', validate(registerSchema), ctrl.register)

// POST /api/auth/login
router.post('/login', validate(loginSchema), ctrl.login)

// POST /api/auth/logout
router.post('/logout', ctrl.logout)

// POST /api/auth/refresh
router.post('/refresh', ctrl.refresh)

// GET  /api/auth/me
router.get('/me', authenticate, ctrl.me)

// POST /api/auth/forgot-password
router.post('/forgot-password', validate(forgotPasswordSchema), ctrl.forgotPassword)

// POST /api/auth/reset-password
router.post('/reset-password', validate(resetPasswordSchema), ctrl.resetPassword)

// POST /api/auth/verify-email
router.post('/verify-email', validate(verifyEmailSchema), ctrl.verifyEmail)

// POST /api/auth/resend-verification
router.post('/resend-verification', validate(resendVerificationSchema), ctrl.resendVerification)

// POST /api/auth/change-password — authenticated; requires current password
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword:     z.string().min(8, 'New password must be at least 8 characters'),
})
router.post('/change-password', authenticate, validate(changePasswordSchema), async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string }
    const user = await prisma.user.findUniqueOrThrow({
      where:  { id: req.user!.sub! },
      select: { passwordHash: true },
    })
    if (!user.passwordHash) throw new AppError(400, 'Account uses social login; password change not available')
    const valid = await bcrypt.compare(currentPassword, user.passwordHash)
    if (!valid) throw new AppError(400, 'Current password is incorrect')
    const newHash = await bcrypt.hash(newPassword, 12)
    await prisma.user.update({ where: { id: req.user!.sub! }, data: { passwordHash: newHash } })
    res.json({ success: true, message: 'Password updated successfully' })
  } catch (err) { next(err) }
})

export default router
