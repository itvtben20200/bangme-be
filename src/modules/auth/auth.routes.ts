import { Router } from 'express'
import { validate }      from '@/middleware/validate'
import { authenticate }  from '@/middleware/authenticate'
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

export default router
